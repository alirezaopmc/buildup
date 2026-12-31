import type {
  DiscoverLlmModelsRequest,
  DiscoverLlmModelsResponse,
  LlmModelOption,
  SaveUserLlmSettingsRequest,
  UserLlmSettings,
} from "@buildup/shared";
import {
  BadRequestException,
  Injectable,
  InternalServerErrorException,
  Logger,
} from "@nestjs/common";
import { eq } from "drizzle-orm";

import {
  decryptSecret,
  encryptSecret,
  maskApiKeyHint,
} from "../common/crypto.js";
import { validateExternalBaseUrl } from "../common/url-guard.js";
import { AppConfigService } from "../config/config.module.js";
import { DbService } from "../db/db.service.js";
import { type UserLlmSettingsRow, userLlmSettings } from "../db/schema.js";

const MAX_MODELS_RESPONSE_BYTES = 2 * 1024 * 1024;
const MODELS_FETCH_TIMEOUT_MS = 10_000;

const EMPTY_SETTINGS: UserLlmSettings = {
  configured: false,
  baseUrl: null,
  model: null,
  hasApiKey: false,
  apiKeyHint: null,
  modelsDiscoverySupported: null,
  updatedAt: null,
};

function toSanitizedSettings(
  row: UserLlmSettingsRow | undefined,
): UserLlmSettings {
  if (!row) {
    return { ...EMPTY_SETTINGS };
  }
  const hasApiKey = Boolean(row.apiKeyEncrypted);
  return {
    configured: Boolean(row.baseUrl && hasApiKey && row.model),
    baseUrl: row.baseUrl,
    model: row.model,
    hasApiKey,
    apiKeyHint: row.apiKeyHint,
    modelsDiscoverySupported: row.modelsDiscoverySupported,
    updatedAt: row.updatedAt.toISOString(),
  };
}

function parseModelOptions(payload: unknown): LlmModelOption[] {
  const byId = new Map<string, LlmModelOption>();

  const addOption = (id: unknown, ownedBy?: unknown): void => {
    if (typeof id !== "string") {
      return;
    }
    const trimmedId = id.trim();
    if (!trimmedId) {
      return;
    }
    const normalizedOwnedBy =
      typeof ownedBy === "string" && ownedBy.trim()
        ? ownedBy.trim()
        : undefined;
    const existing = byId.get(trimmedId);
    if (!existing) {
      byId.set(
        trimmedId,
        normalizedOwnedBy
          ? { id: trimmedId, ownedBy: normalizedOwnedBy }
          : { id: trimmedId },
      );
    } else if (!existing.ownedBy && normalizedOwnedBy) {
      byId.set(trimmedId, { id: trimmedId, ownedBy: normalizedOwnedBy });
    }
  };

  if (Array.isArray(payload)) {
    for (const item of payload) {
      if (typeof item === "string") {
        addOption(item);
      } else if (item && typeof item === "object") {
        const record = item as Record<string, unknown>;
        addOption(record.id ?? record.name, record.owned_by);
      }
    }
  } else if (payload && typeof payload === "object") {
    const record = payload as Record<string, unknown>;
    if (Array.isArray(record.data)) {
      for (const item of record.data) {
        if (typeof item === "string") {
          addOption(item);
        } else if (item && typeof item === "object") {
          const entry = item as Record<string, unknown>;
          addOption(entry.id, entry.owned_by);
        }
      }
    } else if (Array.isArray(record.models)) {
      for (const item of record.models) {
        if (typeof item === "string") {
          addOption(item);
        } else if (item && typeof item === "object") {
          const entry = item as Record<string, unknown>;
          addOption(entry.id ?? entry.name, entry.owned_by);
        }
      }
    }
  }

  return Array.from(byId.values()).sort((a, b) => a.id.localeCompare(b.id));
}

async function readResponseTextWithLimit(
  res: Response,
  maxBytes: number,
): Promise<{ text: string } | { tooLarge: true }> {
  const contentLengthHeader = res.headers.get("content-length");
  if (contentLengthHeader) {
    const contentLength = Number.parseInt(contentLengthHeader, 10);
    if (Number.isFinite(contentLength) && contentLength > maxBytes) {
      return { tooLarge: true };
    }
  }

  if (!res.body) {
    const text = await res.text();
    if (Buffer.byteLength(text, "utf8") > maxBytes) {
      return { tooLarge: true };
    }
    return { text };
  }

  const reader = res.body.getReader();
  const chunks: Uint8Array[] = [];
  let totalBytes = 0;

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) {
        break;
      }
      totalBytes += value.byteLength;
      if (totalBytes > maxBytes) {
        await reader.cancel().catch(() => undefined);
        return { tooLarge: true };
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }

  return { text: Buffer.concat(chunks, totalBytes).toString("utf8") };
}

@Injectable()
export class LlmSettingsService {
  private readonly logger = new Logger(LlmSettingsService.name);

  constructor(
    private readonly dbService: DbService,
    private readonly configService: AppConfigService,
  ) {}

  private requireEncryptionKey(): string {
    const key = this.configService.secretsEncryptionKey?.trim();
    if (!key) {
      throw new InternalServerErrorException(
        "SECRETS_ENCRYPTION_KEY is not configured",
      );
    }
    return key;
  }

  private async findRowByUserId(
    userId: string,
  ): Promise<UserLlmSettingsRow | undefined> {
    const [row] = await this.dbService.db
      .select()
      .from(userLlmSettings)
      .where(eq(userLlmSettings.userId, userId))
      .limit(1);
    return row;
  }

  private async validateBaseUrl(rawUrl: string): Promise<string> {
    try {
      return await validateExternalBaseUrl(rawUrl, {
        allowPrivate: this.configService.allowPrivateLlmEndpoints,
      });
    } catch (err) {
      const message =
        err instanceof Error ? err.message : "Invalid LLM base URL";
      throw new BadRequestException(message);
    }
  }

  private hasServerFallback(): boolean {
    return (
      this.configService.llmMode === "mock" ||
      (this.configService.llmMode === "auto" &&
        Boolean(
          this.configService.openaiBaseUrl?.trim() &&
            this.configService.openaiApiKey?.trim() &&
            this.configService.openaiModel?.trim(),
        ))
    );
  }

  async getSettings(userId: string): Promise<UserLlmSettings> {
    const row = await this.findRowByUserId(userId);
    return {
      ...toSanitizedSettings(row),
      serverFallbackConfigured: this.hasServerFallback(),
    };
  }

  async hasConfiguredSettings(userId: string): Promise<boolean> {
    const row = await this.findRowByUserId(userId);
    return Boolean(row?.baseUrl && row?.apiKeyEncrypted && row?.model);
  }

  async saveSettings(
    userId: string,
    dto: SaveUserLlmSettingsRequest,
  ): Promise<UserLlmSettings> {
    const normalizedBaseUrl = await this.validateBaseUrl(dto.baseUrl);
    const model = dto.model.trim();
    const existing = await this.findRowByUserId(userId);
    const providedKey = dto.apiKey?.trim();

    let apiKeyEncrypted: string;
    let apiKeyHint: string;

    if (providedKey) {
      const encryptionKey = this.requireEncryptionKey();
      try {
        apiKeyEncrypted = encryptSecret(providedKey, encryptionKey);
      } catch (err) {
        this.logger.error(
          `Failed to encrypt LLM API key for user ${userId}: ${err instanceof Error ? err.message : "unknown error"}`,
        );
        throw new InternalServerErrorException(
          "Failed to encrypt API key; check SECRETS_ENCRYPTION_KEY configuration",
        );
      }
      apiKeyHint = maskApiKeyHint(providedKey);
    } else if (existing?.apiKeyEncrypted) {
      apiKeyEncrypted = existing.apiKeyEncrypted;
      apiKeyHint = existing.apiKeyHint;
    } else {
      throw new BadRequestException(
        "API key is required when configuring LLM settings for the first time",
      );
    }

    const modelsDiscoverySupported =
      existing && existing.baseUrl === normalizedBaseUrl
        ? existing.modelsDiscoverySupported
        : null;
    const now = new Date();

    const [saved] = await this.dbService.db
      .insert(userLlmSettings)
      .values({
        userId,
        baseUrl: normalizedBaseUrl,
        apiKeyEncrypted,
        apiKeyHint,
        model,
        modelsDiscoverySupported,
        createdAt: now,
        updatedAt: now,
      })
      .onConflictDoUpdate({
        target: userLlmSettings.userId,
        set: {
          baseUrl: normalizedBaseUrl,
          apiKeyEncrypted,
          apiKeyHint,
          model,
          modelsDiscoverySupported,
          updatedAt: now,
        },
      })
      .returning();

    return toSanitizedSettings(saved);
  }

  async deleteSettings(userId: string): Promise<{ deleted: true }> {
    await this.dbService.db
      .delete(userLlmSettings)
      .where(eq(userLlmSettings.userId, userId));
    return { deleted: true };
  }

  async discoverModels(
    userId: string,
    dto: DiscoverLlmModelsRequest,
  ): Promise<DiscoverLlmModelsResponse> {
    const normalizedBaseUrl = await this.validateBaseUrl(dto.baseUrl);
    const existing = await this.findRowByUserId(userId);
    const providedKey = dto.apiKey?.trim();

    let apiKey: string | undefined;
    if (providedKey) {
      apiKey = providedKey;
    } else if (existing?.apiKeyEncrypted && dto.useSavedKey !== false) {
      const encryptionKey = this.requireEncryptionKey();
      try {
        apiKey = decryptSecret(existing.apiKeyEncrypted, encryptionKey);
      } catch {
        this.logger.error(
          `Failed to decrypt saved LLM API key for user ${userId}`,
        );
        throw new InternalServerErrorException(
          "Failed to decrypt saved API key",
        );
      }
    }

    if (!apiKey) {
      throw new BadRequestException("Provide an API key or save one first");
    }

    let res: Response;
    try {
      res = await fetch(`${normalizedBaseUrl}/models`, {
        method: "GET",
        headers: {
          Authorization: `Bearer ${apiKey}`,
          Accept: "application/json",
        },
        redirect: "error",
        signal: AbortSignal.timeout(MODELS_FETCH_TIMEOUT_MS),
      });
    } catch {
      return {
        supported: false,
        requiresManualModel: true,
        models: [],
        reason:
          "Could not reach the /models endpoint. Enter a model ID manually.",
      };
    }

    if (res.status === 401 || res.status === 403) {
      return {
        supported: true,
        requiresManualModel: false,
        authValid: false,
        models: [],
        reason: "Authentication failed; check your API key.",
      };
    }

    if (res.status === 404 || res.status === 405 || res.status === 501) {
      return {
        supported: false,
        requiresManualModel: true,
        models: [],
        reason:
          "The provider does not expose a /models endpoint. Enter a model ID manually.",
      };
    }

    if (!res.ok) {
      return {
        supported: false,
        requiresManualModel: true,
        models: [],
        reason: `Provider returned HTTP ${res.status} from /models. Enter a model ID manually.`,
      };
    }

    let bodyResult: { text: string } | { tooLarge: true };
    try {
      bodyResult = await readResponseTextWithLimit(
        res,
        MAX_MODELS_RESPONSE_BYTES,
      );
    } catch {
      return {
        supported: false,
        requiresManualModel: true,
        models: [],
        reason:
          "Could not reach the /models endpoint. Enter a model ID manually.",
      };
    }

    if ("tooLarge" in bodyResult) {
      return {
        supported: false,
        requiresManualModel: true,
        models: [],
        reason:
          "Provider /models response exceeded the 2MB limit. Enter a model ID manually.",
      };
    }

    let parsed: unknown;
    try {
      parsed = JSON.parse(bodyResult.text);
    } catch {
      return {
        supported: false,
        requiresManualModel: true,
        models: [],
        reason:
          "Provider /models response was not valid JSON. Enter a model ID manually.",
      };
    }

    const models = parseModelOptions(parsed);
    if (models.length === 0) {
      return {
        supported: false,
        requiresManualModel: true,
        authValid: true,
        models: [],
        reason:
          "No models were returned by /models. Enter a model ID manually.",
      };
    }

    if (
      existing &&
      existing.baseUrl === normalizedBaseUrl &&
      existing.modelsDiscoverySupported !== true
    ) {
      await this.dbService.db
        .update(userLlmSettings)
        .set({
          modelsDiscoverySupported: true,
          updatedAt: new Date(),
        })
        .where(eq(userLlmSettings.userId, userId));
    }

    return {
      supported: true,
      requiresManualModel: false,
      authValid: true,
      models,
    };
  }
}
