import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import path from "node:path";
import dotenv from "dotenv";
import { z } from "zod";

let envLoaded = false;

const EnvSchema = z.object({
  BROWSER_GATEWAY_HOST: z.string().min(1).default("127.0.0.1"),
  BROWSER_GATEWAY_PORT: z.coerce
    .number()
    .int()
    .min(1)
    .max(65_535)
    .default(10079),
  API_INTERNAL_URL: z.string().min(1).default("http://127.0.0.1:10076/api"),
  INTERNAL_WORKER_SECRET: z
    .string()
    .min(1, "INTERNAL_WORKER_SECRET is required"),
  REDIS_URL: z.string().min(1).default("redis://127.0.0.1:6379"),
  VIEWER_TICKET_SECRET: z.string().optional(),
  JWT_SECRET: z.string().optional(),
  BROWSER_GATEWAY_FRAME_INTERVAL_MS: z.coerce
    .number()
    .int()
    .positive()
    .default(500),
  NODE_ENV: z.string().default("development"),
});

export interface BrowserGatewayConfig {
  host: string;
  port: number;
  apiInternalUrl: string;
  internalWorkerSecret: string;
  redisUrl: string;
  viewerTicketSecret: string;
  frameIntervalMs: number;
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

function validateUrl(
  value: string,
  fieldName: string,
  allowedProtocols: string[],
): string {
  let parsed: URL;
  try {
    parsed = new URL(value);
  } catch {
    throw new Error(
      `Invalid browser-gateway configuration: ${fieldName} must be a valid URL`,
    );
  }
  if (!allowedProtocols.includes(parsed.protocol)) {
    throw new Error(
      `Invalid browser-gateway configuration: ${fieldName} must use ${allowedProtocols.join(" or ")}`,
    );
  }
  return stripTrailingSlashes(parsed.toString());
}

export function loadBrowserGatewayConfig(): BrowserGatewayConfig {
  loadDotEnvFiles();
  const parsed = EnvSchema.safeParse(process.env);
  if (!parsed.success) {
    const details = parsed.error.issues
      .map((issue) => `${issue.path.join(".") || "env"}: ${issue.message}`)
      .join("; ");
    throw new Error(`Invalid browser-gateway configuration: ${details}`);
  }

  const d = parsed.data;
  const explicitTicketSecret = d.VIEWER_TICKET_SECRET?.trim();
  const jwtSecret = d.JWT_SECRET?.trim();

  let viewerTicketSecret: string;
  if (explicitTicketSecret) {
    viewerTicketSecret = explicitTicketSecret;
  } else if (jwtSecret) {
    viewerTicketSecret = createHash("sha256")
      .update(`${jwtSecret}:viewer-ticket`)
      .digest("hex");
  } else {
    throw new Error(
      "Invalid browser-gateway configuration: either VIEWER_TICKET_SECRET or JWT_SECRET must be set",
    );
  }

  return {
    host: d.BROWSER_GATEWAY_HOST.trim(),
    port: d.BROWSER_GATEWAY_PORT,
    apiInternalUrl: validateUrl(d.API_INTERNAL_URL.trim(), "API_INTERNAL_URL", [
      "http:",
      "https:",
    ]),
    internalWorkerSecret: d.INTERNAL_WORKER_SECRET,
    redisUrl: validateUrl(d.REDIS_URL.trim(), "REDIS_URL", [
      "redis:",
      "rediss:",
    ]),
    viewerTicketSecret,
    frameIntervalMs: d.BROWSER_GATEWAY_FRAME_INTERVAL_MS,
    nodeEnv: d.NODE_ENV,
  };
}
