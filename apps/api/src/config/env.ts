import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import path from "node:path";
import {
  AgentRunsQueueNameSchema,
  agentRuntimeSettings,
  QUEUE_NAMES,
} from "@buildup/shared";
import dotenv from "dotenv";
import { z } from "zod";

let envLoaded = false;

export function parseDurationToSeconds(raw: string, fieldName: string): number {
  const trimmed = raw.trim();
  const match = /^(\d+)(s|m|h|d)?$/i.exec(trimmed);
  if (!match?.[1]) {
    throw new Error(
      `Invalid duration for ${fieldName}: "${raw}". Expected formats like "900s", "15m", "2h", or "7d".`,
    );
  }
  const value = Number.parseInt(match[1], 10);
  if (!Number.isFinite(value) || value <= 0) {
    throw new Error(`Duration for ${fieldName} must be greater than zero.`);
  }
  const unit = (match[2] ?? "s").toLowerCase();
  const multipliers: Record<string, number> = {
    s: 1,
    m: 60,
    h: 3600,
    d: 86400,
  };
  return value * (multipliers[unit] ?? 1);
}

const EnvSchema = z.object({
  DATABASE_URL: z.string().min(1, "DATABASE_URL is required"),
  JWT_SECRET: z
    .string()
    .min(32, "JWT_SECRET must be at least 32 characters long"),
  JWT_REFRESH_SECRET: z.string().optional(),
  JWT_ACCESS_EXPIRES_IN: z.string().default("15m"),
  JWT_REFRESH_EXPIRES_IN: z.string().default("7d"),
  JWT_ISSUER: z.string().min(1).default("buildup-api"),
  JWT_AUDIENCE: z.string().min(1).default("buildup-client"),
  AUTH_RATE_LIMIT_WINDOW_MS: z.coerce.number().int().positive().default(60_000),
  AUTH_RATE_LIMIT_MAX: z.coerce.number().int().positive().default(20),
  REDIS_URL: z.string().min(1).default("redis://127.0.0.1:6379"),
  AGENT_RUNS_QUEUE_NAME: AgentRunsQueueNameSchema.default(
    QUEUE_NAMES.AGENT_RUNS,
  ),
  OPENAI_BASE_URL: z.string().optional(),
  OPENAI_API_KEY: z.string().optional(),
  OPENAI_MODEL: z.string().optional(),
  LLM_MODE: z.enum(["auto", "openai", "mock"]).default("auto"),
  SECRETS_ENCRYPTION_KEY: z.string().optional(),
  ALLOW_PRIVATE_LLM_ENDPOINTS: z.string().optional(),
  INTERNAL_WORKER_SECRET: z.string().optional(),
  S3_ENDPOINT: z.string().optional(),
  S3_REGION: z.string().min(1).default("us-east-1"),
  S3_BUCKET: z.string().min(1).default("buildup-artifacts"),
  S3_ACCESS_KEY_ID: z.string().optional(),
  S3_SECRET_ACCESS_KEY: z.string().optional(),
  S3_FORCE_PATH_STYLE: z.string().optional(),
  BROWSER_WORKER_HEARTBEAT_TIMEOUT_MS: z.coerce
    .number()
    .int()
    .positive()
    .default(30_000),
  BROWSER_SESSION_DEFAULT_TTL_SECONDS: z.coerce
    .number()
    .int()
    .positive()
    .default(1_800),
  BROWSER_GATEWAY_PUBLIC_WS_URL: z
    .string()
    .min(1)
    .default("ws://127.0.0.1:10079/ws"),
  VIEWER_TICKET_SECRET: z.string().optional(),
  VIEWER_TICKET_TTL_SECONDS: z.coerce.number().int().positive().default(120),
  ALLOW_PRIVATE_BROWSER_URLS: z.string().optional(),
  OUTBOX_POLL_INTERVAL_MS: z.coerce.number().int().positive().default(500),
  OUTBOX_DISABLED: z.string().optional(),
  ALLOW_PRIVATE_MCP_URLS: z.string().optional(),
  PUBLIC_APP_URL: z.string().optional(),
  MAINTENANCE_INTERVAL_MS: z.coerce.number().int().positive().default(60_000),
  MAINTENANCE_DISABLED: z.string().optional(),
  DEMO_MANAGER_USERNAME: z.string().optional(),
  DEMO_MANAGER_EMAIL: z.string().optional(),
  DEMO_MANAGER_PASSWORD: z.string().optional(),
  NODE_ENV: z.string().default("development"),
});

export interface AppConfig {
  databaseUrl: string;
  jwtSecret: string;
  jwtRefreshSecret: string;
  jwtAccessExpiresIn: string;
  jwtAccessExpiresInSeconds: number;
  jwtRefreshExpiresIn: string;
  jwtRefreshExpiresInSeconds: number;
  jwtIssuer: string;
  jwtAudience: string;
  authRateLimitWindowMs: number;
  authRateLimitMax: number;
  redisUrl: string;
  agentRunsQueueName: string;
  openaiBaseUrl?: string;
  openaiApiKey?: string;
  openaiModel?: string;
  llmMode: "auto" | "openai" | "mock";
  secretsEncryptionKey?: string;
  allowPrivateLlmEndpoints: boolean;
  internalWorkerSecret?: string;
  s3Endpoint?: string;
  s3Region: string;
  s3Bucket: string;
  s3AccessKeyId?: string;
  s3SecretAccessKey?: string;
  s3ForcePathStyle: boolean;
  browserWorkerHeartbeatTimeoutMs: number;
  browserSessionDefaultTtlSeconds: number;
  browserGatewayPublicWsUrl: string;
  viewerTicketSecret: string;
  viewerTicketTtlSeconds: number;
  allowPrivateBrowserUrls: boolean;
  outboxPollIntervalMs: number;
  outboxDisabled: boolean;
  allowPrivateMcpUrls: boolean;
  publicAppUrl: string;
  maintenanceIntervalMs: number;
  maintenanceDisabled: boolean;
  demoManagerUsername?: string;
  demoManagerEmail?: string;
  demoManagerPassword?: string;
  nodeEnv: string;
}

function loadDotEnvFiles(): void {
  if (envLoaded) {
    return;
  }
  envLoaded = true;

  const candidates = [
    path.resolve(process.cwd(), ".env"),
    path.resolve(process.cwd(), "apps/api/.env"),
    path.resolve(process.cwd(), "../../.env"),
  ];

  for (const filePath of candidates) {
    if (existsSync(filePath)) {
      dotenv.config({ path: filePath, override: false });
    }
  }
}

let cachedConfig: AppConfig | null = null;

export function resetEnvCache(): void {
  cachedConfig = null;
}

export function loadEnv(): AppConfig {
  loadDotEnvFiles();

  if (cachedConfig) {
    return cachedConfig;
  }

  const parsed = EnvSchema.safeParse(process.env);
  if (!parsed.success) {
    const details = parsed.error.issues
      .map((issue) => `${issue.path.join(".") || "env"}: ${issue.message}`)
      .join("; ");
    throw new Error(`Invalid environment configuration: ${details}`);
  }

  const data = parsed.data;
  const refreshSecret = data.JWT_REFRESH_SECRET?.trim()
    ? data.JWT_REFRESH_SECRET.trim()
    : createHash("sha256").update(`${data.JWT_SECRET}:refresh`).digest("hex");

  if (
    data.JWT_REFRESH_SECRET?.trim() &&
    data.JWT_REFRESH_SECRET.trim().length < 32
  ) {
    throw new Error(
      "Invalid environment configuration: JWT_REFRESH_SECRET must be at least 32 characters long",
    );
  }

  const viewerTicketSecret = data.VIEWER_TICKET_SECRET?.trim()
    ? data.VIEWER_TICKET_SECRET.trim()
    : createHash("sha256")
        .update(`${data.JWT_SECRET}:viewer-ticket`)
        .digest("hex");

  if (
    data.VIEWER_TICKET_SECRET?.trim() &&
    data.VIEWER_TICKET_SECRET.trim().length < 32
  ) {
    throw new Error(
      "Invalid environment configuration: VIEWER_TICKET_SECRET must be at least 32 characters long",
    );
  }

  const s3Endpoint = data.S3_ENDPOINT?.trim() || undefined;
  const s3ForcePathStyleRaw = data.S3_FORCE_PATH_STYLE?.trim().toLowerCase();
  const s3ForcePathStyle =
    s3ForcePathStyleRaw === "true"
      ? true
      : s3ForcePathStyleRaw === "false"
        ? false
        : Boolean(s3Endpoint);

  const rawPublicAppUrl =
    data.PUBLIC_APP_URL?.trim() ||
    process.env.NEXT_PUBLIC_APP_URL?.trim() ||
    "https://buildup.demo.manova.space";
  const publicAppUrl = rawPublicAppUrl.replace(/\/+$/, "");

  cachedConfig = {
    databaseUrl: data.DATABASE_URL,
    jwtSecret: data.JWT_SECRET,
    jwtRefreshSecret: refreshSecret,
    jwtAccessExpiresIn: data.JWT_ACCESS_EXPIRES_IN,
    jwtAccessExpiresInSeconds: parseDurationToSeconds(
      data.JWT_ACCESS_EXPIRES_IN,
      "JWT_ACCESS_EXPIRES_IN",
    ),
    jwtRefreshExpiresIn: data.JWT_REFRESH_EXPIRES_IN,
    jwtRefreshExpiresInSeconds: parseDurationToSeconds(
      data.JWT_REFRESH_EXPIRES_IN,
      "JWT_REFRESH_EXPIRES_IN",
    ),
    jwtIssuer: data.JWT_ISSUER,
    jwtAudience: data.JWT_AUDIENCE,
    authRateLimitWindowMs: data.AUTH_RATE_LIMIT_WINDOW_MS,
    authRateLimitMax: data.AUTH_RATE_LIMIT_MAX,
    redisUrl: data.REDIS_URL,
    ...agentRuntimeSettings(data),
    openaiBaseUrl: data.OPENAI_BASE_URL,
    openaiApiKey: data.OPENAI_API_KEY,
    openaiModel: data.OPENAI_MODEL,
    secretsEncryptionKey: data.SECRETS_ENCRYPTION_KEY?.trim() || undefined,
    allowPrivateLlmEndpoints: data.ALLOW_PRIVATE_LLM_ENDPOINTS === "true",
    internalWorkerSecret: data.INTERNAL_WORKER_SECRET,
    s3Endpoint,
    s3Region: data.S3_REGION,
    s3Bucket: data.S3_BUCKET,
    s3AccessKeyId: data.S3_ACCESS_KEY_ID?.trim() || undefined,
    s3SecretAccessKey: data.S3_SECRET_ACCESS_KEY?.trim() || undefined,
    s3ForcePathStyle,
    browserWorkerHeartbeatTimeoutMs: data.BROWSER_WORKER_HEARTBEAT_TIMEOUT_MS,
    browserSessionDefaultTtlSeconds: data.BROWSER_SESSION_DEFAULT_TTL_SECONDS,
    browserGatewayPublicWsUrl: data.BROWSER_GATEWAY_PUBLIC_WS_URL,
    viewerTicketSecret,
    viewerTicketTtlSeconds: data.VIEWER_TICKET_TTL_SECONDS,
    allowPrivateBrowserUrls: data.ALLOW_PRIVATE_BROWSER_URLS === "true",
    outboxPollIntervalMs: data.OUTBOX_POLL_INTERVAL_MS,
    outboxDisabled: data.OUTBOX_DISABLED === "true",
    allowPrivateMcpUrls: data.ALLOW_PRIVATE_MCP_URLS === "true",
    publicAppUrl,
    maintenanceIntervalMs: data.MAINTENANCE_INTERVAL_MS,
    maintenanceDisabled: data.MAINTENANCE_DISABLED === "true",
    demoManagerUsername: data.DEMO_MANAGER_USERNAME,
    demoManagerEmail: data.DEMO_MANAGER_EMAIL,
    demoManagerPassword: data.DEMO_MANAGER_PASSWORD,
    nodeEnv: data.NODE_ENV,
  };

  return cachedConfig;
}
