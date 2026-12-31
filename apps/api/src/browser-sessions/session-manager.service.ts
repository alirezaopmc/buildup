import { randomUUID } from "node:crypto";
import {
  type BrowserActionType,
  type BrowserCommand,
  type BrowserCommandResult,
  BrowserCommandResultSchema,
  type BrowserControlOwner,
  type BrowserControlTransferResponse,
  type BrowserSession,
  type BrowserSessionStatus,
  type BrowserWorker,
  type BrowserWorkerStatus,
  type CreateBrowserSessionRequest,
  type ExecuteBrowserCommandRequest,
  type InterruptField,
  redactRecord,
  type SecretOutcome,
  SecretOutcomeSchema,
  type ViewerTicketResponse,
  type WorkerHeartbeatRequest,
  type WorkerRegisterRequest,
} from "@buildup/shared";
import {
  BadGatewayException,
  ConflictException,
  ForbiddenException,
  Injectable,
  InternalServerErrorException,
  Logger,
  NotFoundException,
  ServiceUnavailableException,
} from "@nestjs/common";
import {
  and,
  asc,
  desc,
  eq,
  gte,
  inArray,
  lt,
  ne,
  notInArray,
  sql,
} from "drizzle-orm";
import { SignJWT } from "jose";
import { z } from "zod";

import { ArtifactsService } from "../artifacts/artifacts.service.js";
import { encryptSecret } from "../common/crypto.js";
import { AppConfigService } from "../config/config.module.js";
import { DbService } from "../db/db.service.js";
import {
  agentRuns,
  type BrowserControlLeaseRow,
  type BrowserSessionRow,
  type BrowserWorkerRow,
  browserActions,
  browserControlLeases,
  browserSessions,
  browserWorkers,
  conversations,
  sources,
} from "../db/schema.js";
import { EventsService } from "../events/events.service.js";
import { QueueService } from "../queue/queue.service.js";

const WORKER_REQUEST_TIMEOUT_MS = 30_000;

const READ_ONLY_ACTIONS = new Set<BrowserActionType>([
  "screenshot",
  "get_page_info",
  "get_accessibility_tree",
  "list_pages",
  "list_network_endpoints",
  "extract_table",
  "fetch_json",
]);

const ACTIVE_COMMAND_STATUSES = new Set<BrowserSessionStatus>([
  "active",
  "paused",
  "waiting_for_user",
]);

interface WorkerCreateSessionResponse {
  sessionId?: string;
  currentUrl?: string | null;
  pageTitle?: string | null;
}

interface WorkerStorageStateResponse {
  storageState: Record<string, unknown>;
}

const WorkerSecretFillResponseSchema = z.object({
  outcome: SecretOutcomeSchema,
  currentUrl: z.string().nullable().optional(),
  pageTitle: z.string().nullable().optional(),
});

export interface DeliverSecretFillParams {
  userId: string;
  sessionId: string;
  interruptId: string;
  fields: Record<string, string>;
  fieldSpecs: InterruptField[];
  submitSelector?: string;
  submit: boolean;
}

export interface DeliverSecretFillResult {
  outcome: SecretOutcome;
  currentUrl: string | null;
  pageTitle: string | null;
}

export interface BackupStorageStateResponse {
  sessionId: string;
  backedUp: true;
}

export interface ReconcileWorkersResponse {
  offlineWorkers: string[];
  recoveredSessions: string[];
  erroredSessions: string[];
}

export interface GatewayTargetResponse {
  sessionId: string;
  userId: string;
  workerId: string;
  workerInternalUrl: string;
  status: BrowserSessionStatus;
  controlOwner: BrowserControlOwner;
  leaseVersion: number;
  currentUrl: string | null;
  pageTitle: string | null;
}

interface SessionWithLease {
  session: BrowserSessionRow;
  lease: BrowserControlLeaseRow | null;
}

function toBrowserWorker(row: BrowserWorkerRow): BrowserWorker {
  return {
    id: row.id,
    hostname: row.hostname,
    internalUrl: row.internalUrl,
    status: row.status as BrowserWorkerStatus,
    maxSessions: row.maxSessions,
    activeSessions: row.activeSessions,
    lastHeartbeatAt: row.lastHeartbeatAt.toISOString(),
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

function safeUrlOrigin(rawUrl: string | null | undefined): string | null {
  if (!rawUrl) {
    return null;
  }
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
      return null;
    }
    return parsed.origin.toLowerCase();
  } catch {
    return null;
  }
}

function toBrowserSession(
  session: BrowserSessionRow,
  lease: BrowserControlLeaseRow | null,
): BrowserSession {
  return {
    id: session.id,
    userId: session.userId,
    conversationId: session.conversationId,
    workerId: session.workerId,
    status: session.status as BrowserSessionStatus,
    controlOwner: session.controlOwner as BrowserControlOwner,
    leaseVersion: lease?.leaseVersion ?? 1,
    currentUrl: session.currentUrl,
    pageTitle: session.pageTitle,
    hasStorageStateBackup: Boolean(session.encryptedStorageStateRef),
    lastActivityAt: session.lastActivityAt.toISOString(),
    expiresAt: session.expiresAt.toISOString(),
    createdAt: session.createdAt.toISOString(),
    updatedAt: session.updatedAt.toISOString(),
  };
}

function stripScreenshotFromRecord(
  record: Record<string, unknown> | undefined,
): Record<string, unknown> {
  if (!record) {
    return {};
  }
  const copy = { ...record };
  delete copy.screenshotBase64;
  return copy;
}

@Injectable()
export class SessionManagerService {
  private readonly logger = new Logger(SessionManagerService.name);

  constructor(
    private readonly dbService: DbService,
    private readonly configService: AppConfigService,
    private readonly artifactsService: ArtifactsService,
    private readonly queueService: QueueService,
    private readonly eventsService: EventsService,
  ) {}

  private requireWorkerSecret(): string {
    const secret = this.configService.internalWorkerSecret;
    if (!secret || secret.length === 0) {
      throw new InternalServerErrorException(
        "INTERNAL_WORKER_SECRET is not configured",
      );
    }
    return secret;
  }

  private async callWorker<T>(
    internalUrl: string,
    path: string,
    options: { method: string; body?: unknown },
  ): Promise<T> {
    const secret = this.requireWorkerSecret();
    const baseUrl = internalUrl.replace(/\/+$/, "");
    const url = `${baseUrl}${path}`;

    const headers: Record<string, string> = {
      "x-worker-secret": secret,
    };
    let body: string | undefined;
    if (options.body !== undefined) {
      headers["content-type"] = "application/json";
      body = JSON.stringify(options.body);
    }

    let response: Response;
    try {
      response = await fetch(url, {
        method: options.method,
        headers,
        body,
        signal: AbortSignal.timeout(WORKER_REQUEST_TIMEOUT_MS),
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      this.logger.warn(
        `Worker request failed (${options.method} ${path}): ${message}`,
      );
      throw new BadGatewayException(
        `Browser worker request failed: ${message}`,
      );
    }

    const text = await response.text();
    let parsed: unknown;
    if (text.length > 0) {
      try {
        parsed = JSON.parse(text);
      } catch {
        parsed = undefined;
      }
    }

    if (!response.ok) {
      const errorObj =
        parsed && typeof parsed === "object"
          ? (parsed as { message?: unknown; error?: unknown })
          : undefined;
      const detail =
        typeof errorObj?.message === "string"
          ? errorObj.message
          : typeof errorObj?.error === "string"
            ? errorObj.error
            : `HTTP ${response.status}`;
      throw new BadGatewayException(
        `Browser worker returned ${response.status}: ${detail}`,
      );
    }

    return parsed as T;
  }

  private async findSessionWithLease(
    userId: string,
    sessionId: string,
  ): Promise<SessionWithLease> {
    const [row] = await this.dbService.db
      .select({
        session: browserSessions,
        lease: browserControlLeases,
      })
      .from(browserSessions)
      .leftJoin(
        browserControlLeases,
        eq(browserControlLeases.sessionId, browserSessions.id),
      )
      .where(
        and(
          eq(browserSessions.id, sessionId),
          eq(browserSessions.userId, userId),
        ),
      )
      .limit(1);

    if (!row) {
      throw new NotFoundException("Browser session not found");
    }

    return row;
  }

  private async requireWorkerById(workerId: string): Promise<BrowserWorkerRow> {
    const [worker] = await this.dbService.db
      .select()
      .from(browserWorkers)
      .where(eq(browserWorkers.id, workerId))
      .limit(1);

    if (!worker) {
      throw new ServiceUnavailableException(
        "Assigned browser worker not found",
      );
    }
    return worker;
  }

  async registerWorker(dto: WorkerRegisterRequest): Promise<BrowserWorker> {
    const now = new Date();
    const [row] = await this.dbService.db
      .insert(browserWorkers)
      .values({
        id: dto.id,
        hostname: dto.hostname,
        internalUrl: dto.internalUrl,
        status: "online",
        maxSessions: dto.maxSessions,
        activeSessions: dto.activeSessions ?? 0,
        lastHeartbeatAt: now,
        createdAt: now,
        updatedAt: now,
      })
      .onConflictDoUpdate({
        target: browserWorkers.id,
        set: {
          hostname: dto.hostname,
          internalUrl: dto.internalUrl,
          status: "online",
          maxSessions: dto.maxSessions,
          activeSessions: dto.activeSessions ?? 0,
          lastHeartbeatAt: now,
          updatedAt: now,
        },
      })
      .returning();

    if (!row) {
      throw new InternalServerErrorException(
        "Failed to register browser worker",
      );
    }

    return toBrowserWorker(row);
  }

  async heartbeatWorker(
    workerId: string,
    dto: WorkerHeartbeatRequest,
  ): Promise<BrowserWorker> {
    const now = new Date();
    const [row] = await this.dbService.db
      .update(browserWorkers)
      .set({
        status: dto.status ?? "online",
        activeSessions: dto.activeSessions,
        lastHeartbeatAt: now,
        updatedAt: now,
      })
      .where(eq(browserWorkers.id, workerId))
      .returning();

    if (!row) {
      throw new NotFoundException(`Browser worker "${workerId}" not found`);
    }

    return toBrowserWorker(row);
  }

  async selectHealthyWorker(
    excludeWorkerIds?: string[],
  ): Promise<BrowserWorkerRow | null> {
    const cutoff = new Date(
      Date.now() - this.configService.browserWorkerHeartbeatTimeoutMs,
    );

    const conditions = [
      eq(browserWorkers.status, "online"),
      gte(browserWorkers.lastHeartbeatAt, cutoff),
      lt(browserWorkers.activeSessions, browserWorkers.maxSessions),
    ];

    if (excludeWorkerIds && excludeWorkerIds.length > 0) {
      conditions.push(notInArray(browserWorkers.id, excludeWorkerIds));
    }

    const [worker] = await this.dbService.db
      .select()
      .from(browserWorkers)
      .where(and(...conditions))
      .orderBy(asc(browserWorkers.activeSessions), asc(browserWorkers.id))
      .limit(1);

    return worker ?? null;
  }

  async createSession(
    userId: string,
    conversationId: string,
    dto: CreateBrowserSessionRequest,
  ): Promise<BrowserSession> {
    const [conversation] = await this.dbService.db
      .select({ id: conversations.id })
      .from(conversations)
      .where(
        and(
          eq(conversations.id, conversationId),
          eq(conversations.userId, userId),
        ),
      )
      .limit(1);

    if (!conversation) {
      throw new NotFoundException("Conversation not found");
    }

    const worker = await this.selectHealthyWorker();
    if (!worker) {
      throw new ServiceUnavailableException(
        "No healthy browser worker available",
      );
    }

    const sessionId = randomUUID();
    const now = new Date();
    const ttlSeconds =
      dto.ttlSeconds ?? this.configService.browserSessionDefaultTtlSeconds;
    const expiresAt = new Date(now.getTime() + ttlSeconds * 1000);
    const controlOwner: BrowserControlOwner = dto.controlOwner ?? "agent";

    const { session, lease } = await this.dbService.db.transaction(
      async (tx) => {
        const [insertedSession] = await tx
          .insert(browserSessions)
          .values({
            id: sessionId,
            userId,
            conversationId,
            workerId: worker.id,
            status: "starting",
            controlOwner,
            expiresAt,
            lastActivityAt: now,
            createdAt: now,
            updatedAt: now,
          })
          .returning();

        const [insertedLease] = await tx
          .insert(browserControlLeases)
          .values({
            sessionId,
            owner: controlOwner,
            leaseVersion: 1,
            expiresAt,
            createdAt: now,
            updatedAt: now,
          })
          .returning();

        if (!insertedSession || !insertedLease) {
          throw new InternalServerErrorException(
            "Failed to create browser session record",
          );
        }

        return { session: insertedSession, lease: insertedLease };
      },
    );

    try {
      let restoredStorageState: Record<string, unknown> | undefined;
      let resolvedAuthRef: string | null = null;
      let resolvedSourceLabel: string | null = dto.sourceId ?? null;
      if (dto.sourceId) {
        const isUuid =
          /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
            dto.sourceId,
          );
        const [sourceRow] = await this.dbService.db
          .select({
            encryptedAuthStateRef: sources.encryptedAuthStateRef,
          })
          .from(sources)
          .where(
            and(
              eq(sources.userId, userId),
              isUuid
                ? eq(sources.id, dto.sourceId)
                : eq(sources.slug, dto.sourceId.toLowerCase()),
            ),
          )
          .limit(1);
        resolvedAuthRef = sourceRow?.encryptedAuthStateRef ?? null;
      } else if (dto.initialUrl) {
        const targetOrigin = safeUrlOrigin(dto.initialUrl);
        if (targetOrigin) {
          const userSources = await this.dbService.db
            .select({
              id: sources.id,
              baseUrl: sources.baseUrl,
              encryptedAuthStateRef: sources.encryptedAuthStateRef,
            })
            .from(sources)
            .where(eq(sources.userId, userId));
          const matched = userSources.find(
            (src) =>
              src.encryptedAuthStateRef &&
              safeUrlOrigin(src.baseUrl) === targetOrigin,
          );
          if (matched?.encryptedAuthStateRef) {
            resolvedAuthRef = matched.encryptedAuthStateRef;
            resolvedSourceLabel = matched.id;
          }
        }
      }
      if (resolvedAuthRef) {
        try {
          const rawJson =
            await this.artifactsService.getEncryptedStorageState(
              resolvedAuthRef,
            );
          const parsed: unknown = JSON.parse(rawJson);
          if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
            restoredStorageState = parsed as Record<string, unknown>;
          }
        } catch (restoreErr) {
          this.logger.warn(
            `Failed to restore saved auth state for source=${resolvedSourceLabel ?? "unknown"}: ${restoreErr instanceof Error ? restoreErr.message : String(restoreErr)}`,
          );
        }
      }

      const workerResult = await this.callWorker<
        WorkerCreateSessionResponse | undefined
      >(worker.internalUrl, "/internal/sessions", {
        method: "POST",
        body: {
          sessionId: session.id,
          userId,
          conversationId,
          controlOwner,
          leaseVersion: lease.leaseVersion,
          initialUrl: dto.initialUrl,
          ...(restoredStorageState
            ? { storageState: restoredStorageState }
            : {}),
        },
      });

      const activeAt = new Date();
      const [updatedSession] = await this.dbService.db
        .update(browserSessions)
        .set({
          status: "active",
          currentUrl: workerResult?.currentUrl ?? dto.initialUrl ?? null,
          pageTitle: workerResult?.pageTitle ?? null,
          lastActivityAt: activeAt,
          updatedAt: activeAt,
        })
        .where(eq(browserSessions.id, session.id))
        .returning();

      return toBrowserSession(updatedSession ?? session, lease);
    } catch (err) {
      await this.dbService.db
        .update(browserSessions)
        .set({
          status: "error",
          updatedAt: new Date(),
        })
        .where(eq(browserSessions.id, session.id));
      throw err;
    }
  }

  async getSession(userId: string, sessionId: string): Promise<BrowserSession> {
    const { session, lease } = await this.findSessionWithLease(
      userId,
      sessionId,
    );
    return toBrowserSession(session, lease);
  }

  async listConversationSessions(
    userId: string,
    conversationId: string,
  ): Promise<BrowserSession[]> {
    const [conversation] = await this.dbService.db
      .select({ id: conversations.id })
      .from(conversations)
      .where(
        and(
          eq(conversations.id, conversationId),
          eq(conversations.userId, userId),
        ),
      )
      .limit(1);

    if (!conversation) {
      throw new NotFoundException("Conversation not found");
    }

    const rows = await this.dbService.db
      .select({
        session: browserSessions,
        lease: browserControlLeases,
      })
      .from(browserSessions)
      .leftJoin(
        browserControlLeases,
        eq(browserControlLeases.sessionId, browserSessions.id),
      )
      .where(
        and(
          eq(browserSessions.userId, userId),
          eq(browserSessions.conversationId, conversationId),
          ne(browserSessions.status, "closed"),
        ),
      )
      .orderBy(desc(browserSessions.updatedAt));

    return rows.map((row) => toBrowserSession(row.session, row.lease));
  }

  async issueViewerTicket(
    userId: string,
    sessionId: string,
  ): Promise<ViewerTicketResponse> {
    const { session, lease } = await this.findSessionWithLease(
      userId,
      sessionId,
    );

    const status = session.status as BrowserSessionStatus;
    if (status === "closed" || status === "closing" || status === "error") {
      throw new ConflictException(
        `Cannot issue viewer ticket for session in status "${status}"`,
      );
    }

    const ttlSeconds = this.configService.viewerTicketTtlSeconds;
    const nowSec = Math.floor(Date.now() / 1000);
    const expSec = nowSec + ttlSeconds;
    const secret = new TextEncoder().encode(
      this.configService.viewerTicketSecret,
    );

    const ticket = await new SignJWT({
      sid: session.id,
      typ: "browser_viewer_ticket",
    })
      .setProtectedHeader({ alg: "HS256", typ: "JWT" })
      .setSubject(userId)
      .setIssuer("buildup-api")
      .setAudience("buildup-browser-gateway")
      .setIssuedAt(nowSec)
      .setExpirationTime(expSec)
      .setJti(randomUUID())
      .sign(secret);

    return {
      ticket,
      gatewayWsUrl: this.configService.browserGatewayPublicWsUrl,
      sessionId: session.id,
      transport: "websocket",
      controlOwner: (lease?.owner ??
        session.controlOwner) as BrowserControlOwner,
      leaseVersion: lease?.leaseVersion ?? 1,
      expiresAt: new Date(expSec * 1000).toISOString(),
    };
  }

  async getGatewayTarget(sessionId: string): Promise<GatewayTargetResponse> {
    const [row] = await this.dbService.db
      .select({
        session: browserSessions,
        lease: browserControlLeases,
      })
      .from(browserSessions)
      .leftJoin(
        browserControlLeases,
        eq(browserControlLeases.sessionId, browserSessions.id),
      )
      .where(eq(browserSessions.id, sessionId))
      .limit(1);

    if (!row) {
      throw new NotFoundException("Browser session not found");
    }

    if (!row.session.workerId) {
      throw new ServiceUnavailableException(
        "Browser session has no assigned worker",
      );
    }

    const worker = await this.requireWorkerById(row.session.workerId);
    return {
      sessionId: row.session.id,
      userId: row.session.userId,
      workerId: worker.id,
      workerInternalUrl: worker.internalUrl,
      status: row.session.status as BrowserSessionStatus,
      controlOwner: (row.lease?.owner ??
        row.session.controlOwner) as BrowserControlOwner,
      leaseVersion: row.lease?.leaseVersion ?? 1,
      currentUrl: row.session.currentUrl,
      pageTitle: row.session.pageTitle,
    };
  }

  async executeCommand(
    userId: string,
    sessionId: string,
    dto: ExecuteBrowserCommandRequest,
  ): Promise<BrowserCommandResult> {
    const { session, lease } = await this.findSessionWithLease(
      userId,
      sessionId,
    );

    const status = session.status as BrowserSessionStatus;
    if (!ACTIVE_COMMAND_STATUSES.has(status)) {
      throw new ConflictException(
        `Browser session is not accepting commands in status "${status}"`,
      );
    }

    const commandId = dto.commandId ?? randomUUID();

    if (dto.idempotencyKey) {
      const [existing] = await this.dbService.db
        .select()
        .from(browserActions)
        .where(eq(browserActions.idempotencyKey, dto.idempotencyKey))
        .limit(1);

      if (existing) {
        if (existing.sessionId !== sessionId) {
          throw new ConflictException(
            "Idempotency key is already used by another session",
          );
        }
        if (existing.status === "completed") {
          return {
            commandId,
            sessionId,
            status: "completed",
            result: existing.output ?? undefined,
          };
        }
      }
    }

    const currentLeaseVersion = lease?.leaseVersion ?? 1;
    const currentLeaseOwner = (lease?.owner ??
      session.controlOwner) as BrowserControlOwner;

    if (dto.leaseVersion !== currentLeaseVersion) {
      throw new ConflictException("Stale leaseVersion");
    }

    if (
      dto.actor !== "system" &&
      !READ_ONLY_ACTIONS.has(dto.action) &&
      dto.actor !== currentLeaseOwner
    ) {
      throw new ForbiddenException(
        `Actor "${dto.actor}" does not hold control lease (owner is "${currentLeaseOwner}")`,
      );
    }

    if (!session.workerId) {
      throw new ServiceUnavailableException(
        "Browser session has no assigned worker",
      );
    }
    const worker = await this.requireWorkerById(session.workerId);

    const [actionRow] = await this.dbService.db
      .insert(browserActions)
      .values({
        sessionId,
        runId: dto.runId ?? null,
        idempotencyKey: dto.idempotencyKey ?? null,
        actor: dto.actor,
        actionType: dto.action,
        input: redactRecord(dto.payload),
        status: "running",
      })
      .returning();

    if (!actionRow) {
      throw new InternalServerErrorException("Failed to record browser action");
    }

    const command: BrowserCommand = {
      sessionId,
      commandId,
      actor: dto.actor,
      action: dto.action,
      payload: dto.payload,
      idempotencyKey: dto.idempotencyKey,
      leaseVersion: dto.leaseVersion,
      runId: dto.runId,
    };

    let workerResult: BrowserCommandResult;
    try {
      const rawResult = await this.callWorker<unknown>(
        worker.internalUrl,
        `/internal/sessions/${sessionId}/commands`,
        {
          method: "POST",
          body: command,
        },
      );
      const parsed = BrowserCommandResultSchema.safeParse(rawResult);
      if (!parsed.success) {
        throw new BadGatewayException(
          "Browser worker returned an invalid command result",
        );
      }
      workerResult = parsed.data;
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      await this.dbService.db
        .update(browserActions)
        .set({
          status: "failed",
          output: redactRecord({ error: message }),
        })
        .where(eq(browserActions.id, actionRow.id));
      throw err;
    }

    let artifactId: string | undefined = workerResult.artifactId;
    let artifactUrl: string | undefined = workerResult.artifactUrl;

    if (workerResult.screenshotBase64) {
      const pngBuffer = Buffer.from(workerResult.screenshotBase64, "base64");
      const uploaded = await this.artifactsService.putArtifact({
        sessionId,
        type: "screenshot",
        buffer: pngBuffer,
        contentType: "image/png",
        extension: "png",
      });
      artifactId = uploaded.artifact.id;
      artifactUrl = uploaded.signedUrl;
    }

    const sanitizedResult = stripScreenshotFromRecord(workerResult.result);
    const dbOutputPayload: Record<string, unknown> = {
      ...sanitizedResult,
      ...(artifactId ? { artifactId } : {}),
      ...(workerResult.error ? { error: workerResult.error } : {}),
    };

    const now = new Date();
    const actionStatus =
      workerResult.status === "completed" ? "completed" : "failed";

    await this.dbService.db
      .update(browserActions)
      .set({
        status: actionStatus,
        output: redactRecord(dbOutputPayload),
      })
      .where(eq(browserActions.id, actionRow.id));

    const sessionUpdate: Partial<typeof browserSessions.$inferInsert> = {
      lastActivityAt: now,
      updatedAt: now,
    };
    if (workerResult.currentUrl !== undefined) {
      sessionUpdate.currentUrl = workerResult.currentUrl;
    }
    if (workerResult.pageTitle !== undefined) {
      sessionUpdate.pageTitle = workerResult.pageTitle;
    }

    await this.dbService.db
      .update(browserSessions)
      .set(sessionUpdate)
      .where(eq(browserSessions.id, sessionId));

    return {
      commandId: workerResult.commandId,
      sessionId,
      status: workerResult.status,
      result: sanitizedResult,
      error: workerResult.error,
      currentUrl: workerResult.currentUrl,
      pageTitle: workerResult.pageTitle,
      screenshotBase64: workerResult.screenshotBase64,
      artifactId,
      artifactUrl,
    };
  }

  async deliverSecretFillToWorker(
    params: DeliverSecretFillParams,
  ): Promise<DeliverSecretFillResult> {
    const { session, lease } = await this.findSessionWithLease(
      params.userId,
      params.sessionId,
    );

    const status = session.status as BrowserSessionStatus;
    if (status === "closed" || status === "closing" || status === "error") {
      throw new ConflictException(
        `Browser session cannot accept secret fill in status "${status}"`,
      );
    }

    if (!session.workerId) {
      throw new ServiceUnavailableException(
        "Browser session has no assigned worker",
      );
    }
    const worker = await this.requireWorkerById(session.workerId);

    const encryptionKey = this.configService.secretsEncryptionKey;
    if (!encryptionKey || encryptionKey.trim().length === 0) {
      throw new InternalServerErrorException(
        "SECRETS_ENCRYPTION_KEY is not configured",
      );
    }

    const leaseVersion = lease?.leaseVersion ?? 1;
    const encryptedPayload = encryptSecret(
      JSON.stringify({
        sessionId: params.sessionId,
        interruptId: params.interruptId,
        fields: params.fields,
        fieldSpecs: params.fieldSpecs,
        submitSelector: params.submitSelector,
        submit: params.submit,
        leaseVersion,
        expiresAt: Date.now() + 30_000,
      }),
      encryptionKey,
    );

    const rawResult = await this.callWorker<unknown>(
      worker.internalUrl,
      `/internal/sessions/${params.sessionId}/secret-fill`,
      {
        method: "POST",
        body: { encryptedPayload },
      },
    );

    const parsed = WorkerSecretFillResponseSchema.safeParse(rawResult);
    if (!parsed.success) {
      throw new BadGatewayException(
        "Browser worker returned an invalid secret-fill result",
      );
    }

    const now = new Date();
    const sessionUpdate: Partial<typeof browserSessions.$inferInsert> = {
      lastActivityAt: now,
      updatedAt: now,
    };
    if (parsed.data.currentUrl !== undefined) {
      sessionUpdate.currentUrl = parsed.data.currentUrl;
    }
    if (parsed.data.pageTitle !== undefined) {
      sessionUpdate.pageTitle = parsed.data.pageTitle;
    }

    await this.dbService.db
      .update(browserSessions)
      .set(sessionUpdate)
      .where(eq(browserSessions.id, params.sessionId));

    return {
      outcome: parsed.data.outcome,
      currentUrl:
        parsed.data.currentUrl !== undefined
          ? parsed.data.currentUrl
          : session.currentUrl,
      pageTitle:
        parsed.data.pageTitle !== undefined
          ? parsed.data.pageTitle
          : session.pageTitle,
    };
  }

  private async findActiveRunForConversation(
    conversationId: string,
  ): Promise<{ id: string; conversationId: string } | null> {
    const [activeRun] = await this.dbService.db
      .select({
        id: agentRuns.id,
        conversationId: agentRuns.conversationId,
      })
      .from(agentRuns)
      .where(
        and(
          eq(agentRuns.conversationId, conversationId),
          eq(agentRuns.status, "running"),
        ),
      )
      .limit(1);

    return activeRun ?? null;
  }

  private async transferControl(
    userId: string,
    sessionId: string,
    targetOwner: "user" | "agent",
    targetStatus: "waiting_for_user" | "active",
  ): Promise<{
    conversationId: string;
    workerId: string | null;
    workerInternalUrl: string | null;
    leaseVersion: number;
    currentUrl: string | null;
    pageTitle: string | null;
  }> {
    const now = new Date();

    const transferred = await this.dbService.db.transaction(async (tx) => {
      const [session] = await tx
        .select()
        .from(browserSessions)
        .where(
          and(
            eq(browserSessions.id, sessionId),
            eq(browserSessions.userId, userId),
          ),
        )
        .limit(1);

      if (!session) {
        throw new NotFoundException("Browser session not found");
      }

      if (
        session.status === "closed" ||
        session.status === "closing" ||
        session.status === "error"
      ) {
        throw new ConflictException(
          `Cannot transfer control for session in status "${session.status}"`,
        );
      }

      const [updatedLease] = await tx
        .update(browserControlLeases)
        .set({
          owner: targetOwner,
          leaseVersion: sql`${browserControlLeases.leaseVersion} + 1`,
          updatedAt: now,
        })
        .where(eq(browserControlLeases.sessionId, sessionId))
        .returning();

      if (!updatedLease) {
        throw new NotFoundException("Browser session control lease not found");
      }

      await tx
        .update(browserSessions)
        .set({
          controlOwner: targetOwner,
          status: targetStatus,
          lastActivityAt: now,
          updatedAt: now,
        })
        .where(eq(browserSessions.id, sessionId));

      return {
        conversationId: session.conversationId,
        workerId: session.workerId,
        leaseVersion: updatedLease.leaseVersion,
        currentUrl: session.currentUrl,
        pageTitle: session.pageTitle,
      };
    });

    if (targetOwner === "agent") {
      await this.queueService.publishBrowserLeaseUpdate(sessionId, {
        sessionId,
        controlOwner: targetOwner,
        leaseVersion: transferred.leaseVersion,
      });
    }

    let workerInternalUrl: string | null = null;
    if (transferred.workerId) {
      const worker = await this.requireWorkerById(transferred.workerId);
      workerInternalUrl = worker.internalUrl;
      await this.callWorker(
        worker.internalUrl,
        `/internal/sessions/${sessionId}/lease`,
        {
          method: "POST",
          body: {
            controlOwner: targetOwner,
            leaseVersion: transferred.leaseVersion,
          },
        },
      );
    }

    if (targetOwner === "user") {
      await this.queueService.publishBrowserLeaseUpdate(sessionId, {
        sessionId,
        controlOwner: targetOwner,
        leaseVersion: transferred.leaseVersion,
      });
    }

    return { ...transferred, workerInternalUrl };
  }

  async acquireControl(
    userId: string,
    sessionId: string,
  ): Promise<BrowserControlTransferResponse> {
    const transferred = await this.transferControl(
      userId,
      sessionId,
      "user",
      "waiting_for_user",
    );

    const activeRun = await this.findActiveRunForConversation(
      transferred.conversationId,
    );
    if (activeRun) {
      try {
        await this.queueService.publishRunCancel(activeRun.id);
      } catch (err) {
        this.logger.warn(
          `Best-effort pause signal failed for run ${activeRun.id}: ${err instanceof Error ? err.message : String(err)}`,
        );
      }

      try {
        await this.eventsService.appendEvent({
          conversationId: activeRun.conversationId,
          runId: activeRun.id,
          eventType: "browser.control.requested",
          payload: {
            sessionId,
            controlOwner: "user",
            leaseVersion: transferred.leaseVersion,
          },
        });
        await this.eventsService.appendEvent({
          conversationId: activeRun.conversationId,
          runId: activeRun.id,
          eventType: "browser.control.granted",
          payload: {
            sessionId,
            controlOwner: "user",
            leaseVersion: transferred.leaseVersion,
          },
        });
      } catch (err) {
        this.logger.warn(
          `Best-effort control event append failed for run ${activeRun.id}: ${err instanceof Error ? err.message : String(err)}`,
        );
      }
    }

    return {
      sessionId,
      controlOwner: "user",
      leaseVersion: transferred.leaseVersion,
      status: "waiting_for_user",
    };
  }

  async releaseControl(
    userId: string,
    sessionId: string,
  ): Promise<BrowserControlTransferResponse> {
    const transferred = await this.transferControl(
      userId,
      sessionId,
      "agent",
      "active",
    );

    let currentUrl = transferred.currentUrl;
    let pageTitle = transferred.pageTitle;
    let reinspected = false;

    if (transferred.workerInternalUrl) {
      try {
        const rawResult = await this.callWorker<unknown>(
          transferred.workerInternalUrl,
          `/internal/sessions/${sessionId}/commands`,
          {
            method: "POST",
            body: {
              sessionId,
              commandId: randomUUID(),
              actor: "system",
              action: "get_page_info",
              payload: {},
              leaseVersion: transferred.leaseVersion,
            },
          },
        );
        const parsed = BrowserCommandResultSchema.safeParse(rawResult);
        if (parsed.success && parsed.data.status === "completed") {
          const now = new Date();
          const sessionUpdate: Partial<typeof browserSessions.$inferInsert> = {
            lastActivityAt: now,
            updatedAt: now,
          };
          if (parsed.data.currentUrl !== undefined) {
            currentUrl = parsed.data.currentUrl;
            sessionUpdate.currentUrl = parsed.data.currentUrl;
          }
          if (parsed.data.pageTitle !== undefined) {
            pageTitle = parsed.data.pageTitle;
            sessionUpdate.pageTitle = parsed.data.pageTitle;
          }

          await this.dbService.db
            .update(browserSessions)
            .set(sessionUpdate)
            .where(eq(browserSessions.id, sessionId));
          reinspected = true;
        }
      } catch (err) {
        this.logger.warn(
          `Best-effort post-takeover re-inspection failed for session ${sessionId}: ${err instanceof Error ? err.message : String(err)}`,
        );
      }
    }

    const activeRun = await this.findActiveRunForConversation(
      transferred.conversationId,
    );
    if (activeRun) {
      try {
        await this.eventsService.appendEvent({
          conversationId: activeRun.conversationId,
          runId: activeRun.id,
          eventType: "browser.control.released",
          payload: {
            sessionId,
            controlOwner: "agent",
            leaseVersion: transferred.leaseVersion,
            currentUrl,
            pageTitle,
            reinspected,
          },
        });
      } catch (err) {
        this.logger.warn(
          `Best-effort control release event append failed for run ${activeRun.id}: ${err instanceof Error ? err.message : String(err)}`,
        );
      }
    }

    return {
      sessionId,
      controlOwner: "agent",
      leaseVersion: transferred.leaseVersion,
      status: "active",
      currentUrl,
      pageTitle,
      reinspected,
    };
  }

  async backupStorageState(
    userId: string,
    sessionId: string,
  ): Promise<BackupStorageStateResponse> {
    const { session } = await this.findSessionWithLease(userId, sessionId);
    if (!session.workerId) {
      throw new ServiceUnavailableException(
        "Browser session has no assigned worker",
      );
    }

    const worker = await this.requireWorkerById(session.workerId);
    const response = await this.callWorker<WorkerStorageStateResponse>(
      worker.internalUrl,
      `/internal/sessions/${sessionId}/storage-state`,
      { method: "GET" },
    );

    const { key } = await this.artifactsService.putEncryptedStorageState(
      sessionId,
      JSON.stringify(response?.storageState ?? {}),
    );

    await this.dbService.db
      .update(browserSessions)
      .set({
        encryptedStorageStateRef: key,
        updatedAt: new Date(),
      })
      .where(eq(browserSessions.id, sessionId));

    return {
      sessionId,
      backedUp: true,
    };
  }

  async exportStorageStateJson(
    userId: string,
    sessionId: string,
  ): Promise<string> {
    const { session } = await this.findSessionWithLease(userId, sessionId);
    if (!session.workerId) {
      throw new ServiceUnavailableException(
        "Browser session has no assigned worker",
      );
    }
    const worker = await this.requireWorkerById(session.workerId);
    const workerResponse = await this.callWorker<WorkerStorageStateResponse>(
      worker.internalUrl,
      `/internal/sessions/${sessionId}/storage-state`,
      { method: "GET" },
    );
    return JSON.stringify(workerResponse.storageState);
  }

  async closeSession(
    userId: string,
    sessionId: string,
  ): Promise<BrowserSession> {
    const { session, lease } = await this.findSessionWithLease(
      userId,
      sessionId,
    );

    if (session.workerId) {
      try {
        const [worker] = await this.dbService.db
          .select()
          .from(browserWorkers)
          .where(eq(browserWorkers.id, session.workerId))
          .limit(1);

        if (worker) {
          await this.callWorker(
            worker.internalUrl,
            `/internal/sessions/${sessionId}`,
            { method: "DELETE" },
          );
        }
      } catch (err) {
        this.logger.warn(
          `Best-effort worker close failed for session ${sessionId}: ${err instanceof Error ? err.message : String(err)}`,
        );
      }
    }

    const now = new Date();
    const updatedSession = await this.dbService.db.transaction(async (tx) => {
      const [row] = await tx
        .update(browserSessions)
        .set({
          status: "closed",
          controlOwner: "none",
          updatedAt: now,
        })
        .where(eq(browserSessions.id, sessionId))
        .returning();

      await tx
        .update(browserControlLeases)
        .set({
          owner: "none",
          updatedAt: now,
        })
        .where(eq(browserControlLeases.sessionId, sessionId));

      return row;
    });

    return toBrowserSession(updatedSession ?? session, lease);
  }

  async reconcileStaleWorkers(): Promise<ReconcileWorkersResponse> {
    const now = new Date();
    const cutoff = new Date(
      now.getTime() - this.configService.browserWorkerHeartbeatTimeoutMs,
    );

    const staleWorkers = await this.dbService.db
      .update(browserWorkers)
      .set({
        status: "offline",
        updatedAt: now,
      })
      .where(
        and(
          eq(browserWorkers.status, "online"),
          lt(browserWorkers.lastHeartbeatAt, cutoff),
        ),
      )
      .returning({ id: browserWorkers.id });

    const offlineWorkerIds = staleWorkers.map((w) => w.id);
    if (offlineWorkerIds.length === 0) {
      return {
        offlineWorkers: [],
        recoveredSessions: [],
        erroredSessions: [],
      };
    }

    const affectedRows = await this.dbService.db
      .select({
        session: browserSessions,
        lease: browserControlLeases,
      })
      .from(browserSessions)
      .leftJoin(
        browserControlLeases,
        eq(browserControlLeases.sessionId, browserSessions.id),
      )
      .where(
        and(
          inArray(browserSessions.workerId, offlineWorkerIds),
          notInArray(browserSessions.status, ["closed", "error"]),
        ),
      );

    const recoveredSessions: string[] = [];
    const erroredSessions: string[] = [];

    for (const { session, lease } of affectedRows) {
      await this.dbService.db
        .update(browserSessions)
        .set({
          status: "recovering",
          updatedAt: new Date(),
        })
        .where(eq(browserSessions.id, session.id));

      const healthyWorker = await this.selectHealthyWorker(offlineWorkerIds);
      if (!healthyWorker || !session.encryptedStorageStateRef) {
        await this.dbService.db
          .update(browserSessions)
          .set({
            status: "error",
            updatedAt: new Date(),
          })
          .where(eq(browserSessions.id, session.id));
        erroredSessions.push(session.id);
        continue;
      }

      try {
        const storageStateJson =
          await this.artifactsService.getEncryptedStorageState(
            session.encryptedStorageStateRef,
          );
        const storageState = JSON.parse(storageStateJson) as Record<
          string,
          unknown
        >;

        await this.callWorker(healthyWorker.internalUrl, "/internal/sessions", {
          method: "POST",
          body: {
            sessionId: session.id,
            userId: session.userId,
            conversationId: session.conversationId,
            controlOwner: session.controlOwner,
            leaseVersion: lease?.leaseVersion ?? 1,
            initialUrl: session.currentUrl ?? undefined,
            storageState,
          },
        });

        const recoveredAt = new Date();
        await this.dbService.db
          .update(browserSessions)
          .set({
            workerId: healthyWorker.id,
            status: "active",
            lastActivityAt: recoveredAt,
            updatedAt: recoveredAt,
          })
          .where(eq(browserSessions.id, session.id));

        recoveredSessions.push(session.id);
      } catch (err) {
        this.logger.warn(
          `Failed to recover browser session ${session.id}: ${err instanceof Error ? err.message : String(err)}`,
        );
        await this.dbService.db
          .update(browserSessions)
          .set({
            status: "error",
            updatedAt: new Date(),
          })
          .where(eq(browserSessions.id, session.id));
        erroredSessions.push(session.id);
      }
    }

    return {
      offlineWorkers: offlineWorkerIds,
      recoveredSessions,
      erroredSessions,
    };
  }
}
