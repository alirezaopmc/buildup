import { randomUUID } from "node:crypto";
import { existsSync } from "node:fs";
import path from "node:path";
import dotenv from "dotenv";
import { z } from "zod";

let envLoaded = false;

const EnvSchema = z.object({
  BROWSER_WORKER_ID: z.string().optional(),
  BROWSER_WORKER_HOST: z.string().min(1).default("127.0.0.1"),
  BROWSER_WORKER_PORT: z.coerce
    .number()
    .int()
    .min(1)
    .max(65_535)
    .default(10078),
  BROWSER_WORKER_ADVERTISE_URL: z.string().optional(),
  API_INTERNAL_URL: z.string().optional(),
  INTERNAL_WORKER_SECRET: z
    .string()
    .min(1, "INTERNAL_WORKER_SECRET is required"),
  BROWSER_MAX_SESSIONS: z.coerce.number().int().positive().max(100).default(8),
  BROWSER_MAX_PAGES_PER_SESSION: z.coerce
    .number()
    .int()
    .positive()
    .max(64)
    .default(8),
  BROWSER_HEARTBEAT_INTERVAL_MS: z.coerce
    .number()
    .int()
    .positive()
    .default(5000),
  ALLOW_PRIVATE_BROWSER_URLS: z.string().optional(),
  SECRETS_ENCRYPTION_KEY: z.string().optional(),
  NODE_ENV: z.string().default("development"),
});

export interface BrowserWorkerConfig {
  workerId: string;
  host: string;
  port: number;
  advertiseUrl: string;
  apiInternalUrl?: string;
  internalWorkerSecret: string;
  maxSessions: number;
  maxPagesPerSession: number;
  heartbeatIntervalMs: number;
  allowPrivateBrowserUrls: boolean;
  secretsEncryptionKey?: string;
  nodeEnv: string;
}

function loadDotEnvFiles(): void {
  if (envLoaded) {
    return;
  }
  envLoaded = true;
  const candidates = [
    path.resolve(process.cwd(), ".env"),
    path.resolve(process.cwd(), "../api/.env"),
    path.resolve(process.cwd(), "apps/api/.env"),
    path.resolve(process.cwd(), "../../.env"),
  ];
  for (const filePath of candidates) {
    if (existsSync(filePath)) {
      dotenv.config({ path: filePath, override: false });
    }
  }
}

function stripTrailingSlashes(value: string): string {
  return value.replace(/\/+$/, "");
}

function validateHttpUrl(value: string, fieldName: string): string {
  let parsed: URL;
  try {
    parsed = new URL(value);
  } catch {
    throw new Error(
      `Invalid browser-worker configuration: ${fieldName} must be a valid URL`,
    );
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    throw new Error(
      `Invalid browser-worker configuration: ${fieldName} must use http or https`,
    );
  }
  return stripTrailingSlashes(parsed.toString());
}

export function loadBrowserWorkerConfig(): BrowserWorkerConfig {
  loadDotEnvFiles();
  const parsed = EnvSchema.safeParse(process.env);
  if (!parsed.success) {
    const details = parsed.error.issues
      .map((issue) => `${issue.path.join(".") || "env"}: ${issue.message}`)
      .join("; ");
    throw new Error(`Invalid browser-worker configuration: ${details}`);
  }

  const d = parsed.data;
  const rawHost = d.BROWSER_WORKER_HOST.trim();
  const urlHost =
    rawHost.includes(":") && !rawHost.startsWith("[")
      ? `[${rawHost}]`
      : rawHost;
  const defaultAdvertiseUrl = `http://${urlHost}:${d.BROWSER_WORKER_PORT}`;

  const rawAdvertiseUrl = d.BROWSER_WORKER_ADVERTISE_URL?.trim();
  const advertiseUrl = rawAdvertiseUrl
    ? validateHttpUrl(rawAdvertiseUrl, "BROWSER_WORKER_ADVERTISE_URL")
    : defaultAdvertiseUrl;

  const rawApiInternalUrl = d.API_INTERNAL_URL?.trim();
  const apiInternalUrl = rawApiInternalUrl
    ? validateHttpUrl(rawApiInternalUrl, "API_INTERNAL_URL")
    : undefined;

  return {
    workerId:
      d.BROWSER_WORKER_ID?.trim() ||
      `browser-worker-${randomUUID().slice(0, 8)}`,
    host: rawHost,
    port: d.BROWSER_WORKER_PORT,
    advertiseUrl,
    apiInternalUrl,
    internalWorkerSecret: d.INTERNAL_WORKER_SECRET,
    maxSessions: d.BROWSER_MAX_SESSIONS,
    maxPagesPerSession: d.BROWSER_MAX_PAGES_PER_SESSION,
    heartbeatIntervalMs: d.BROWSER_HEARTBEAT_INTERVAL_MS,
    allowPrivateBrowserUrls: d.ALLOW_PRIVATE_BROWSER_URLS === "true",
    secretsEncryptionKey: d.SECRETS_ENCRYPTION_KEY?.trim() || undefined,
    nodeEnv: d.NODE_ENV,
  };
}
