import { randomUUID } from "node:crypto";
import { existsSync } from "node:fs";
import path from "node:path";
import { AgentRunsQueueNameSchema, QUEUE_NAMES } from "@buildup/shared";
import dotenv from "dotenv";
import { z } from "zod";

let envLoaded = false;

const EnvSchema = z.object({
  DATABASE_URL: z.string().min(1, "DATABASE_URL is required"),
  REDIS_URL: z.string().min(1).default("redis://127.0.0.1:6379"),
  AGENT_RUNS_QUEUE_NAME: AgentRunsQueueNameSchema.default(
    QUEUE_NAMES.AGENT_RUNS,
  ),
  OPENAI_BASE_URL: z.string().optional(),
  OPENAI_API_KEY: z.string().optional(),
  OPENAI_MODEL: z.string().default("gpt-6-luna"),
  LLM_MODE: z.enum(["auto", "openai", "mock"]).default("auto"),
  WORKER_ID: z.string().optional(),
  AGENT_LEASE_TTL_MS: z.coerce.number().int().positive().default(30_000),
  AGENT_CONCURRENCY: z.coerce.number().int().positive().default(4),
  MAX_TOOL_ITERATIONS: z.coerce.number().int().positive().default(40),
  SECRETS_ENCRYPTION_KEY: z.string().optional(),
  ALLOW_PRIVATE_LLM_ENDPOINTS: z.string().optional(),
  API_INTERNAL_URL: z.string().optional(),
  INTERNAL_WORKER_SECRET: z.string().optional(),
  NODE_ENV: z.string().default("development"),
});

export interface AgentWorkerConfig {
  databaseUrl: string;
  redisUrl: string;
  agentRunsQueueName: string;
  openaiBaseUrl?: string;
  openaiApiKey?: string;
  openaiModel: string;
  llmMode: "auto" | "openai" | "mock";
  workerId: string;
  leaseTtlMs: number;
  concurrency: number;
  maxToolIterations: number;
  secretsEncryptionKey?: string;
  allowPrivateLlmEndpoints: boolean;
  apiInternalUrl?: string;
  internalWorkerSecret?: string;
  nodeEnv: string;
}

function normalizeHttpUrl(
  raw: string | undefined,
  fieldName: string,
): string | undefined {
  const trimmed = raw?.trim();
  if (!trimmed) {
    return undefined;
  }
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new Error(
      `Invalid agent-worker configuration: ${fieldName} must be a valid URL`,
    );
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    throw new Error(
      `Invalid agent-worker configuration: ${fieldName} must use http or https`,
    );
  }
  return parsed.toString().replace(/\/+$/, "");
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

export function loadAgentWorkerConfig(): AgentWorkerConfig {
  loadDotEnvFiles();
  const parsed = EnvSchema.safeParse(process.env);
  if (!parsed.success) {
    const details = parsed.error.issues
      .map((issue) => `${issue.path.join(".") || "env"}: ${issue.message}`)
      .join("; ");
    throw new Error(`Invalid agent-worker configuration: ${details}`);
  }
  const d = parsed.data;
  return {
    databaseUrl: d.DATABASE_URL,
    redisUrl: d.REDIS_URL,
    agentRunsQueueName: d.AGENT_RUNS_QUEUE_NAME,
    openaiBaseUrl: d.OPENAI_BASE_URL?.trim() || undefined,
    openaiApiKey: d.OPENAI_API_KEY?.trim() || undefined,
    openaiModel: d.OPENAI_MODEL,
    llmMode: d.LLM_MODE,
    workerId: d.WORKER_ID?.trim() || `agent-worker-${randomUUID().slice(0, 8)}`,
    leaseTtlMs: d.AGENT_LEASE_TTL_MS,
    concurrency: d.AGENT_CONCURRENCY,
    maxToolIterations: d.MAX_TOOL_ITERATIONS,
    secretsEncryptionKey: d.SECRETS_ENCRYPTION_KEY?.trim() || undefined,
    allowPrivateLlmEndpoints: d.ALLOW_PRIVATE_LLM_ENDPOINTS === "true",
    apiInternalUrl: normalizeHttpUrl(d.API_INTERNAL_URL, "API_INTERNAL_URL"),
    internalWorkerSecret: d.INTERNAL_WORKER_SECRET?.trim() || undefined,
    nodeEnv: d.NODE_ENV,
  };
}
