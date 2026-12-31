import { createHash, randomUUID } from "node:crypto";

import {
  type CapabilityQueryResponse,
  type CreateDynamicSourceRequest,
  type LocalizedText,
  type SaveSourceMapRequest,
  type SecretOutcome,
  type SourceAuthType,
  type SourceCheckResponse,
  type SourceCredentialsInput,
  type SourceManifest,
  type SourceManifestData,
  type SourceStatus,
  type SourceSummary,
  type UpdateSourceRequest,
} from "@buildup/shared";
import {
  BadRequestException,
  Injectable,
  InternalServerErrorException,
  NotFoundException,
} from "@nestjs/common";
import { and, asc, eq, inArray, or } from "drizzle-orm";

import { ArtifactsService } from "../artifacts/artifacts.service.js";
import { SessionManagerService } from "../browser-sessions/session-manager.service.js";
import { decryptSecret, encryptSecret } from "../common/crypto.js";
import { validateExternalBaseUrl } from "../common/url-guard.js";
import { AppConfigService } from "../config/config.module.js";
import { DbService } from "../db/db.service.js";
import { type SourceRow, sourceCredentials, sources } from "../db/schema.js";

export interface SourceDocResponse {
  topic: string;
  title: LocalizedText;
  content: string;
}

export interface DeliverSourceCredentialsParams {
  browserSessionId: string;
  usernameSelector?: string;
  passwordSelector?: string;
  submitSelector?: string;
  submit?: boolean;
}

export type DeliverSourceCredentialsResponse =
  | {
      delivered: false;
      reason: "no_credentials";
    }
  | {
      delivered: true;
      outcome: SecretOutcome;
      currentUrl: string | null;
      pageTitle: string | null;
    };

interface CredentialHintMeta {
  hasCredentials: boolean;
  usernameHint: string | null;
}

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function isUuid(value: string): boolean {
  return UUID_REGEX.test(value);
}

function maskUsernameHint(username: string): string {
  const trimmed = username.trim();
  const atIndex = trimmed.indexOf("@");
  if (atIndex > 0) {
    const local = trimmed.slice(0, atIndex);
    const domain = trimmed.slice(atIndex);
    const maskedLocal =
      local.length <= 2
        ? `${local.slice(0, 1)}•••`
        : `${local.slice(0, 2)}••••`;
    return `${maskedLocal}${domain}`.slice(0, 64);
  }
  if (trimmed.length >= 6) {
    return `${trimmed.slice(0, 2)}••••${trimmed.slice(-2)}`.slice(0, 64);
  }
  if (trimmed.length >= 3) {
    return `${trimmed.slice(0, 1)}••••`.slice(0, 64);
  }
  return "••••";
}

function deriveSlug(baseUrl: string): string {
  const parsed = new URL(baseUrl);
  const pathPart = parsed.pathname.replace(/^\/+|\/+$/g, "");
  const raw = pathPart ? `${parsed.hostname}-${pathPart}` : parsed.hostname;
  const normalized = raw
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  const base = normalized.length >= 2 ? normalized : "dynamic-source";
  if (base.length <= 60) {
    return base;
  }
  const suffix = createHash("sha256").update(baseUrl).digest("hex").slice(0, 6);
  return `${base.slice(0, 53).replace(/-+$/, "")}-${suffix}`;
}

function toSourceSummary(
  row: SourceRow,
  credMeta?: CredentialHintMeta,
): SourceSummary {
  return {
    id: row.id,
    packId: row.packId,
    name: {
      fa: row.nameFa,
      en: row.nameEn,
    },
    baseUrl: row.baseUrl,
    authType: row.authType as SourceAuthType,
    status: row.status as SourceStatus,
    readOnly: true,
    manifestVersion: row.manifestVersion,
    capabilityCount: row.capabilityCount,
    routeCount: row.routeCount,
    lastSyncedAt: row.lastSyncedAt ? row.lastSyncedAt.toISOString() : null,
    lastCheckLatencyMs: row.lastCheckLatencyMs ?? null,
    lastCheckStatusCode: row.lastCheckStatusCode ?? null,
    lastError: row.lastError ?? null,
    hasCredentials: credMeta?.hasCredentials ?? false,
    credentialUsernameHint: credMeta?.usernameHint ?? null,
    hasAuthState: Boolean(row.encryptedAuthStateRef),
    authStateUpdatedAt: row.authStateUpdatedAt
      ? row.authStateUpdatedAt.toISOString()
      : null,
  };
}

@Injectable()
export class SourcesService {
  constructor(
    private readonly dbService: DbService,
    private readonly configService: AppConfigService,
    private readonly sessionManagerService: SessionManagerService,
    private readonly artifactsService: ArtifactsService,
  ) {}

  private requireEncryptionKey(): string {
    const key = this.configService.secretsEncryptionKey;
    if (!key || key.trim().length === 0) {
      throw new InternalServerErrorException(
        "SECRETS_ENCRYPTION_KEY is not configured",
      );
    }
    return key;
  }

  private async loadCredentialHints(
    userId: string,
    sourceIds: string[],
  ): Promise<Map<string, CredentialHintMeta>> {
    const map = new Map<string, CredentialHintMeta>();
    if (sourceIds.length === 0) {
      return map;
    }
    const rows = await this.dbService.db
      .select({
        sourceId: sourceCredentials.sourceId,
        usernameHint: sourceCredentials.usernameHint,
      })
      .from(sourceCredentials)
      .where(
        and(
          eq(sourceCredentials.userId, userId),
          inArray(sourceCredentials.sourceId, sourceIds),
        ),
      );

    for (const row of rows) {
      map.set(row.sourceId, {
        hasCredentials: true,
        usernameHint: row.usernameHint,
      });
    }
    return map;
  }

  private async getCredentialHint(
    userId: string,
    sourceId: string,
  ): Promise<CredentialHintMeta> {
    const hints = await this.loadCredentialHints(userId, [sourceId]);
    return hints.get(sourceId) ?? { hasCredentials: false, usernameHint: null };
  }

  private async upsertSourceCredentials(
    userId: string,
    sourceId: string,
    credentials: SourceCredentialsInput,
  ): Promise<CredentialHintMeta> {
    const encryptionKey = this.requireEncryptionKey();
    const trimmedUsername = credentials.username.trim();
    const encryptedUsername = encryptSecret(trimmedUsername, encryptionKey);
    const encryptedPassword = encryptSecret(
      credentials.password,
      encryptionKey,
    );
    const usernameHint = maskUsernameHint(trimmedUsername);
    const now = new Date();

    await this.dbService.db
      .insert(sourceCredentials)
      .values({
        sourceId,
        userId,
        encryptedUsername,
        encryptedPassword,
        usernameHint,
        createdAt: now,
        updatedAt: now,
      })
      .onConflictDoUpdate({
        target: sourceCredentials.sourceId,
        set: {
          userId,
          encryptedUsername,
          encryptedPassword,
          usernameHint,
          updatedAt: now,
        },
      });

    return { hasCredentials: true, usernameHint };
  }

  private async clearSourceCredentials(
    userId: string,
    sourceId: string,
  ): Promise<CredentialHintMeta> {
    await this.dbService.db
      .delete(sourceCredentials)
      .where(
        and(
          eq(sourceCredentials.userId, userId),
          eq(sourceCredentials.sourceId, sourceId),
        ),
      );
    return { hasCredentials: false, usernameHint: null };
  }

  async listSources(userId: string): Promise<SourceSummary[]> {
    const rows = await this.dbService.db
      .select()
      .from(sources)
      .where(eq(sources.userId, userId))
      .orderBy(asc(sources.createdAt));

    const hints = await this.loadCredentialHints(
      userId,
      rows.map((row) => row.id),
    );
    return rows.map((row) => toSourceSummary(row, hints.get(row.id)));
  }

  async findSourceRow(
    userId: string,
    idOrSlug: string,
  ): Promise<SourceRow | null> {
    const trimmed = idOrSlug.trim();
    if (!trimmed) {
      return null;
    }

    const matchCondition = isUuid(trimmed)
      ? or(eq(sources.id, trimmed), eq(sources.slug, trimmed.toLowerCase()))
      : eq(sources.slug, trimmed.toLowerCase());

    const [row] = await this.dbService.db
      .select()
      .from(sources)
      .where(and(eq(sources.userId, userId), matchCondition))
      .limit(1);

    return row ?? null;
  }

  async getSource(userId: string, idOrSlug: string): Promise<SourceSummary> {
    const row = await this.findSourceRow(userId, idOrSlug);
    if (!row) {
      throw new NotFoundException(`Source "${idOrSlug}" not found`);
    }
    const hint = await this.getCredentialHint(userId, row.id);
    return toSourceSummary(row, hint);
  }

  async registerSource(
    userId: string,
    input: CreateDynamicSourceRequest,
  ): Promise<SourceSummary> {
    let safeBaseUrl: string;
    try {
      safeBaseUrl = await validateExternalBaseUrl(input.baseUrl, {
        allowPrivate: this.configService.allowPrivateBrowserUrls,
      });
    } catch (err) {
      throw new BadRequestException(
        err instanceof Error ? err.message : "Invalid source baseUrl",
      );
    }

    if (input.credentials) {
      this.requireEncryptionKey();
    }

    const slug = (input.id ?? deriveSlug(safeBaseUrl)).toLowerCase();
    const now = new Date();

    const [existing] = await this.dbService.db
      .select()
      .from(sources)
      .where(and(eq(sources.userId, userId), eq(sources.slug, slug)))
      .limit(1);

    if (existing) {
      const [updated] = await this.dbService.db
        .update(sources)
        .set({
          packId: input.packId,
          nameFa: input.name.fa,
          nameEn: input.name.en,
          baseUrl: safeBaseUrl,
          authType: input.authType,
          status: input.status,
          updatedAt: now,
        })
        .where(eq(sources.id, existing.id))
        .returning();

      if (!updated) {
        throw new NotFoundException(`Source "${slug}" not found`);
      }
      const credMeta = input.credentials
        ? await this.upsertSourceCredentials(
            userId,
            updated.id,
            input.credentials,
          )
        : await this.getCredentialHint(userId, updated.id);
      return toSourceSummary(updated, credMeta);
    }

    const [created] = await this.dbService.db
      .insert(sources)
      .values({
        userId,
        slug,
        packId: input.packId,
        nameFa: input.name.fa,
        nameEn: input.name.en,
        baseUrl: safeBaseUrl,
        authType: input.authType,
        status: input.status,
        readOnly: true,
        manifestVersion: "1.0.0",
        capabilityCount: 0,
        routeCount: 0,
        lastSyncedAt: null,
        lastCheckLatencyMs: null,
        lastCheckStatusCode: null,
        lastError: null,
        createdAt: now,
        updatedAt: now,
      })
      .returning();

    if (!created) {
      throw new BadRequestException("Failed to create source");
    }

    const credMeta = input.credentials
      ? await this.upsertSourceCredentials(
          userId,
          created.id,
          input.credentials,
        )
      : { hasCredentials: false, usernameHint: null };
    return toSourceSummary(created, credMeta);
  }

  async updateSource(
    userId: string,
    idOrSlug: string,
    input: UpdateSourceRequest,
  ): Promise<SourceSummary> {
    const existing = await this.findSourceRow(userId, idOrSlug);
    if (!existing) {
      throw new NotFoundException(`Source "${idOrSlug}" not found`);
    }

    let safeBaseUrl = existing.baseUrl;
    if (input.baseUrl !== undefined) {
      try {
        safeBaseUrl = await validateExternalBaseUrl(input.baseUrl, {
          allowPrivate: this.configService.allowPrivateBrowserUrls,
        });
      } catch (err) {
        throw new BadRequestException(
          err instanceof Error ? err.message : "Invalid source baseUrl",
        );
      }
    }

    if (input.credentials) {
      this.requireEncryptionKey();
    }

    const [updated] = await this.dbService.db
      .update(sources)
      .set({
        nameFa: input.name?.fa ?? existing.nameFa,
        nameEn: input.name?.en ?? existing.nameEn,
        baseUrl: safeBaseUrl,
        authType: input.authType ?? existing.authType,
        status: input.status ?? existing.status,
        updatedAt: new Date(),
      })
      .where(and(eq(sources.id, existing.id), eq(sources.userId, userId)))
      .returning();

    if (!updated) {
      throw new NotFoundException(`Source "${idOrSlug}" not found`);
    }

    let credMeta: CredentialHintMeta;
    if (input.credentials === null) {
      credMeta = await this.clearSourceCredentials(userId, updated.id);
    } else if (input.credentials !== undefined) {
      credMeta = await this.upsertSourceCredentials(
        userId,
        updated.id,
        input.credentials,
      );
    } else {
      credMeta = await this.getCredentialHint(userId, updated.id);
    }

    return toSourceSummary(updated, credMeta);
  }

  async deliverSavedCredentials(
    userId: string,
    idOrSlug: string,
    params: DeliverSourceCredentialsParams,
  ): Promise<DeliverSourceCredentialsResponse> {
    const source = await this.findSourceRow(userId, idOrSlug);
    if (!source) {
      throw new NotFoundException(`Source "${idOrSlug}" not found`);
    }

    const [credRow] = await this.dbService.db
      .select()
      .from(sourceCredentials)
      .where(
        and(
          eq(sourceCredentials.userId, userId),
          eq(sourceCredentials.sourceId, source.id),
        ),
      )
      .limit(1);

    if (!credRow) {
      return { delivered: false, reason: "no_credentials" };
    }

    const encryptionKey = this.requireEncryptionKey();
    const fields: Record<string, string> = {};
    try {
      fields.username = decryptSecret(credRow.encryptedUsername, encryptionKey);
      fields.password = decryptSecret(credRow.encryptedPassword, encryptionKey);

      const delivery =
        await this.sessionManagerService.deliverSecretFillToWorker({
          userId,
          sessionId: params.browserSessionId,
          interruptId: `auto_source_cred_${randomUUID()}`,
          fields,
          fieldSpecs: [
            {
              name: "username",
              label: "Username",
              type: "text",
              required: true,
              ...(params.usernameSelector
                ? { selector: params.usernameSelector }
                : {}),
            },
            {
              name: "password",
              label: "Password",
              type: "password",
              required: true,
              ...(params.passwordSelector
                ? { selector: params.passwordSelector }
                : {}),
            },
          ],
          submitSelector: params.submitSelector,
          submit: params.submit ?? true,
        });

      if (delivery.outcome === "authentication_success") {
        await this.saveAuthStateFromBrowserSession(
          userId,
          source.id,
          params.browserSessionId,
        ).catch(() => undefined);
      }

      return {
        delivered: true,
        outcome: delivery.outcome,
        currentUrl: delivery.currentUrl,
        pageTitle: delivery.pageTitle,
      };
    } finally {
      for (const key of Object.keys(fields)) {
        fields[key] = "";
        delete fields[key];
      }
    }
  }

  async saveAuthStateFromBrowserSession(
    userId: string,
    idOrSlug: string,
    browserSessionId: string,
  ): Promise<{ sourceId: string; saved: true; updatedAt: string }> {
    const source = await this.findSourceRow(userId, idOrSlug);
    if (!source) {
      throw new NotFoundException(`Source "${idOrSlug}" not found`);
    }
    const storageStateJson =
      await this.sessionManagerService.exportStorageStateJson(
        userId,
        browserSessionId,
      );
    const { key } = await this.artifactsService.putEncryptedStorageState(
      browserSessionId,
      storageStateJson,
    );
    const now = new Date();
    await this.dbService.db
      .update(sources)
      .set({
        encryptedAuthStateRef: key,
        authStateUpdatedAt: now,
        updatedAt: now,
      })
      .where(and(eq(sources.id, source.id), eq(sources.userId, userId)));

    return {
      sourceId: source.id,
      saved: true,
      updatedAt: now.toISOString(),
    };
  }

  async getDecryptedAuthState(
    userId: string,
    idOrSlug: string,
  ): Promise<Record<string, unknown> | null> {
    const source = await this.findSourceRow(userId, idOrSlug);
    if (!source?.encryptedAuthStateRef) {
      return null;
    }
    try {
      const rawJson = await this.artifactsService.getEncryptedStorageState(
        source.encryptedAuthStateRef,
      );
      const parsed: unknown = JSON.parse(rawJson);
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
        return parsed as Record<string, unknown>;
      }
      return null;
    } catch {
      return null;
    }
  }

  async deleteSource(
    userId: string,
    idOrSlug: string,
  ): Promise<{ deleted: true }> {
    const existing = await this.findSourceRow(userId, idOrSlug);
    if (!existing) {
      throw new NotFoundException(`Source "${idOrSlug}" not found`);
    }

    await this.dbService.db
      .delete(sources)
      .where(and(eq(sources.id, existing.id), eq(sources.userId, userId)));

    return { deleted: true };
  }

  async checkSource(
    userId: string,
    idOrSlug: string,
  ): Promise<SourceCheckResponse> {
    const existing = await this.findSourceRow(userId, idOrSlug);
    if (!existing) {
      throw new NotFoundException(`Source "${idOrSlug}" not found`);
    }

    let safeBaseUrl: string;
    try {
      safeBaseUrl = await validateExternalBaseUrl(existing.baseUrl, {
        allowPrivate: this.configService.allowPrivateBrowserUrls,
      });
    } catch (err) {
      const message =
        err instanceof Error ? err.message : "Blocked source baseUrl";
      const checkedAt = new Date();
      const [updated] = await this.dbService.db
        .update(sources)
        .set({
          status: "degraded",
          lastSyncedAt: checkedAt,
          lastCheckLatencyMs: 0,
          lastCheckStatusCode: null,
          lastError: message,
          updatedAt: checkedAt,
        })
        .where(eq(sources.id, existing.id))
        .returning();

      return {
        source: toSourceSummary(
          updated ?? existing,
          await this.getCredentialHint(userId, existing.id),
        ),
        reachable: false,
        statusCode: null,
        latencyMs: 0,
        error: message,
        checkedAt: checkedAt.toISOString(),
      };
    }

    const start = performance.now();
    let statusCode: number | null = null;
    let reachable = false;
    let errorMessage: string | null = null;
    let nextStatus: SourceStatus = "degraded";

    try {
      let response = await fetch(safeBaseUrl, {
        method: "HEAD",
        redirect: "manual",
        signal: AbortSignal.timeout(8_000),
      });

      if (response.status === 405 || response.status === 501) {
        response = await fetch(safeBaseUrl, {
          method: "GET",
          redirect: "manual",
          signal: AbortSignal.timeout(8_000),
        });
      }

      statusCode = response.status;
      if (response.status >= 200 && response.status < 400) {
        reachable = true;
        nextStatus = "live";
      } else if (response.status === 401 || response.status === 403) {
        reachable = true;
        nextStatus = "needs_reauth";
        errorMessage = `HTTP ${response.status} — authentication required`;
      } else {
        reachable = false;
        nextStatus = "degraded";
        errorMessage = `Upstream responded with HTTP ${response.status}`;
      }
    } catch (err) {
      reachable = false;
      nextStatus = "degraded";
      errorMessage =
        err instanceof Error ? err.message : "Network request failed";
    }

    const latencyMs = Math.max(0, Math.round(performance.now() - start));
    const checkedAt = new Date();

    const [updated] = await this.dbService.db
      .update(sources)
      .set({
        status: nextStatus,
        lastSyncedAt: checkedAt,
        lastCheckLatencyMs: latencyMs,
        lastCheckStatusCode: statusCode,
        lastError: errorMessage,
        updatedAt: checkedAt,
      })
      .where(and(eq(sources.id, existing.id), eq(sources.userId, userId)))
      .returning();

    const credHint = await this.getCredentialHint(userId, existing.id);

    return {
      source: toSourceSummary(updated ?? existing, credHint),
      reachable,
      statusCode,
      latencyMs,
      error: errorMessage,
      checkedAt: checkedAt.toISOString(),
    };
  }

  async saveSourceMap(
    userId: string,
    idOrSlug: string,
    input: SaveSourceMapRequest,
  ): Promise<SourceManifest> {
    const existing = await this.findSourceRow(userId, idOrSlug);
    if (!existing) {
      throw new NotFoundException(`Source "${idOrSlug}" not found`);
    }

    const manifestData: SourceManifestData = {
      routes: input.routes,
      capabilities: input.capabilities,
      docs: input.docs,
    };
    const now = new Date();
    const nextStatus: SourceStatus =
      existing.status === "configured" || existing.status === "authenticating"
        ? "live"
        : (existing.status as SourceStatus);

    const [updated] = await this.dbService.db
      .update(sources)
      .set({
        manifestData,
        manifestVersion: input.manifestVersion ?? existing.manifestVersion,
        routeCount: manifestData.routes.length,
        capabilityCount: manifestData.capabilities.length,
        status: nextStatus,
        lastSyncedAt: now,
        updatedAt: now,
      })
      .where(and(eq(sources.id, existing.id), eq(sources.userId, userId)))
      .returning();

    const row = updated ?? existing;
    return {
      sourceId: row.id,
      packId: row.packId,
      version: row.manifestVersion,
      name: { fa: row.nameFa, en: row.nameEn },
      baseUrl: row.baseUrl,
      timezone: "Asia/Tehran",
      defaultCurrency: "TOMAN",
      authType: row.authType as SourceAuthType,
      readOnly: true,
      routes: manifestData.routes,
      capabilities: manifestData.capabilities,
      docs: manifestData.docs,
      examplePrompts: [],
    };
  }

  async getManifest(userId: string, idOrSlug: string): Promise<SourceManifest> {
    const row = await this.findSourceRow(userId, idOrSlug);
    if (!row) {
      throw new NotFoundException(`Source "${idOrSlug}" not found`);
    }
    const stored = row.manifestData;
    return {
      sourceId: row.id,
      packId: row.packId,
      version: row.manifestVersion,
      name: { fa: row.nameFa, en: row.nameEn },
      baseUrl: row.baseUrl,
      timezone: "Asia/Tehran",
      defaultCurrency: "TOMAN",
      authType: row.authType as SourceAuthType,
      readOnly: true,
      routes: stored?.routes ?? [],
      capabilities: stored?.capabilities ?? [],
      docs: stored?.docs ?? [],
      examplePrompts: [],
    };
  }

  async getDoc(
    userId: string,
    idOrSlug: string,
    topic: string,
  ): Promise<SourceDocResponse> {
    const row = await this.findSourceRow(userId, idOrSlug);
    if (!row) {
      throw new NotFoundException(`Source "${idOrSlug}" not found`);
    }
    const decodedTopic = decodeURIComponent(topic);
    const doc = row.manifestData?.docs?.find(
      (item) => item.topic === decodedTopic,
    );
    if (doc) {
      return {
        topic: doc.topic,
        title: doc.title,
        content: doc.summary,
      };
    }
    throw new NotFoundException(
      `Doc topic "${decodedTopic}" not found for dynamic source "${idOrSlug}".`,
    );
  }

  async queryCapability(
    userId: string,
    idOrSlug: string,
    capabilityId: string,
  ): Promise<{ response: CapabilityQueryResponse; durationMs: number }> {
    await this.getSource(userId, idOrSlug);
    throw new NotFoundException(
      `Capability "${capabilityId}" is not available for dynamic source "${idOrSlug}". Use the live agent browser or MCP tools instead.`,
    );
  }
}
