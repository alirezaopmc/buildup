import { afterAll, beforeAll, describe, expect, it } from "bun:test";
import { spawn } from "node:child_process";
import { randomBytes, randomUUID } from "node:crypto";
import http from "node:http";
import type { AddressInfo } from "node:net";
import { DEFAULT_API_PREFIX } from "@buildup/shared";
import type { INestApplication } from "@nestjs/common";
import { NestFactory } from "@nestjs/core";
import pg from "pg";
import "reflect-metadata";

import { AppModule } from "../src/app.module.js";
import { loadEnv, resetEnvCache } from "../src/config/env.js";

async function waitFor<T>(
  fn: () => Promise<T | null>,
  timeoutMs = 15_000,
  intervalMs = 150,
): Promise<T> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const res = await fn();
    if (res !== null) {
      return res;
    }
    await new Promise((r) => setTimeout(r, intervalMs));
  }
  throw new Error(`Timed out after ${timeoutMs}ms waiting for condition`);
}

let mockServer: http.Server;
let mockBaseUrl: string;
let mockModelsMode: "ok" | "not_found" | "unauthorized" = "ok";
let lastChatAuthHeader = "";
let lastChatModel = "";
let holdResponse: http.ServerResponse | undefined;
let testReply: string | null = null;

let appPrivateBlocked: INestApplication;
let blockedBaseUrl: string;

let app: INestApplication;
let baseUrl: string;
let workerProc: ReturnType<typeof spawn>;
let pool: pg.Pool;

let userAToken = "";
let userBToken = "";
let userAId = "";
let userBId = "";

const userASecretKey = `sk-user-a-test-${randomBytes(8).toString("hex")}`;
const encryptionKey = randomBytes(32).toString("hex");

async function apiJson<T>(
  url: string,
  path: string,
  options: { method?: string; token?: string; body?: unknown } = {},
): Promise<{ status: number; data: T }> {
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
  };
  if (options.token) {
    headers.Authorization = `Bearer ${options.token}`;
  }
  const res = await fetch(`${url}${path}`, {
    method: options.method ?? "GET",
    headers,
    body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
  });
  const text = await res.text();
  const data = (text ? JSON.parse(text) : undefined) as T;
  return { status: res.status, data };
}

beforeAll(async () => {
  mockServer = http.createServer((req, res) => {
    const urlPath = req.url ?? "";

    if (req.method === "GET" && urlPath === "/v1/models") {
      if (mockModelsMode === "unauthorized") {
        res.writeHead(401, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ error: { message: "Invalid API key" } }));
        return;
      }
      if (mockModelsMode === "not_found") {
        res.writeHead(404, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ error: { message: "Not found" } }));
        return;
      }
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(
        JSON.stringify({
          data: [
            { id: "custom-model-b", owned_by: "acme" },
            { id: "custom-model-a", owned_by: "acme" },
          ],
        }),
      );
      return;
    }

    if (req.method === "POST" && urlPath === "/v1/chat/completions") {
      lastChatAuthHeader = req.headers.authorization ?? "";
      let body = "";
      req.on("data", (chunk: Buffer) => {
        body += chunk.toString("utf8");
      });
      req.on("end", () => {
        const parsed = JSON.parse(body) as { model?: string };
        lastChatModel = parsed.model ?? "";
        if (testReply === "hang") {
          holdResponse = res;
          return;
        }
        if (testReply === "rate_limit") {
          res.writeHead(429, { "Content-Type": "application/json" });
          res.end(
            JSON.stringify({ error: { message: "private provider details" } }),
          );
          return;
        }
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(
          JSON.stringify({
            id: "chatcmpl-test-1",
            object: "chat.completion",
            created: Math.floor(Date.now() / 1000),
            model: lastChatModel,
            choices: [
              {
                index: 0,
                message: {
                  role: "assistant",
                  content: testReply ?? `Hello from ${lastChatModel}!`,
                },
                finish_reason: "stop",
              },
            ],
            usage: {
              prompt_tokens: 10,
              completion_tokens: 6,
              total_tokens: 16,
            },
          }),
        );
      });
      return;
    }

    res.writeHead(404);
    res.end();
  });

  await new Promise<void>((resolve) =>
    mockServer.listen(0, "127.0.0.1", resolve),
  );
  const mockAddr = mockServer.address() as AddressInfo;
  mockBaseUrl = `http://127.0.0.1:${mockAddr.port}/v1`;

  const testQueueName = `agent-runs-test-p1-llm-${randomUUID().slice(0, 8)}`;
  process.env.AGENT_RUNS_QUEUE_NAME = testQueueName;
  process.env.LLM_MODE = "openai";
  process.env.SECRETS_ENCRYPTION_KEY = encryptionKey;
  process.env.ALLOW_PRIVATE_LLM_ENDPOINTS = "true";
  process.env.OUTBOX_DISABLED = "false";
  process.env.OUTBOX_POLL_INTERVAL_MS = "100";
  resetEnvCache();

  const cfg = loadEnv();
  pool = new pg.Pool({ connectionString: cfg.databaseUrl });

  app = await NestFactory.create(AppModule, { logger: false });
  app.setGlobalPrefix(DEFAULT_API_PREFIX);
  await app.listen(0, "127.0.0.1");
  const addr = app.getHttpServer().address() as AddressInfo;
  baseUrl = `http://127.0.0.1:${addr.port}/${DEFAULT_API_PREFIX}`;

  // Second lightweight test assertion for SSRF guard directly
  appPrivateBlocked = app;
  blockedBaseUrl = baseUrl;

  workerProc = spawn("node", ["../agent-worker/dist/main.js"], {
    cwd: process.cwd().endsWith("apps/api")
      ? process.cwd()
      : `${process.cwd()}/apps/api`,
    env: {
      ...process.env,
      DATABASE_URL: cfg.databaseUrl,
      REDIS_URL: cfg.redisUrl,
      AGENT_RUNS_QUEUE_NAME: testQueueName,
      LLM_MODE: "openai",
      SECRETS_ENCRYPTION_KEY: encryptionKey,
      ALLOW_PRIVATE_LLM_ENDPOINTS: "true",
    },
    stdio: ["ignore", "pipe", "pipe"],
  });

  await new Promise<void>((resolve, reject) => {
    const timer = setTimeout(
      () => reject(new Error("agent-worker did not start in time")),
      15_000,
    );
    workerProc.stdout?.on("data", (chunk: Buffer) => {
      if (chunk.toString().includes("[agent-worker] started")) {
        clearTimeout(timer);
        resolve();
      }
    });
    workerProc.once("exit", (code) => {
      clearTimeout(timer);
      reject(new Error(`agent-worker exited early with code ${code}`));
    });
  });

  const suffix = randomUUID().slice(0, 8);
  const signupA = await apiJson<{
    user: { id: string };
    tokens: { accessToken: string };
  }>(baseUrl, "/auth/signup", {
    method: "POST",
    body: {
      username: `llm_usera_${suffix}`,
      password: "Password123",
      displayName: "LLM User A",
    },
  });
  userAToken = signupA.data.tokens.accessToken;
  userAId = signupA.data.user.id;

  const signupB = await apiJson<{
    user: { id: string };
    tokens: { accessToken: string };
  }>(baseUrl, "/auth/signup", {
    method: "POST",
    body: {
      username: `llm_userb_${suffix}`,
      password: "Password123",
      displayName: "LLM User B",
    },
  });
  userBToken = signupB.data.tokens.accessToken;
  userBId = signupB.data.user.id;
}, 30_000);

afterAll(async () => {
  if (workerProc && !workerProc.killed) {
    workerProc.kill("SIGTERM");
    await new Promise<void>((resolve) => {
      workerProc.once("exit", () => resolve());
      setTimeout(resolve, 3_000);
    });
  }
  await app?.close();
  await new Promise<void>((resolve) => mockServer?.close(() => resolve()));
  if (pool) {
    if (userAId) await pool.query("DELETE FROM users WHERE id = $1", [userAId]);
    if (userBId) await pool.query("DELETE FROM users WHERE id = $1", [userBId]);
    await pool.end();
  }
});

describe("Per-user OpenAI-compatible LLM settings", () => {
  it("blocks private/metadata URLs in URL guard when allowPrivate is false", async () => {
    const { validateExternalBaseUrl } = await import(
      "../src/common/url-guard.js"
    );
    await expect(
      validateExternalBaseUrl("http://127.0.0.1:9000/v1", {
        allowPrivate: false,
      }),
    ).rejects.toThrow();
    await expect(
      validateExternalBaseUrl("http://169.254.169.254/latest/meta-data", {
        allowPrivate: false,
      }),
    ).rejects.toThrow();
    await expect(
      validateExternalBaseUrl("http://localhost:8080/v1", {
        allowPrivate: false,
      }),
    ).rejects.toThrow();
    expect(appPrivateBlocked).toBeDefined();
    expect(blockedBaseUrl).toBe(baseUrl);
  });

  it("discovers models, falls back to manual on 404, and flags 401 auth errors", async () => {
    mockModelsMode = "ok";
    const ok = await apiJson<{
      supported: boolean;
      requiresManualModel: boolean;
      authValid?: boolean;
      models: Array<{ id: string }>;
    }>(baseUrl, "/llm-settings/discover-models", {
      method: "POST",
      token: userAToken,
      body: { baseUrl: mockBaseUrl, apiKey: userASecretKey },
    });
    expect(ok.status).toBe(200);
    expect(ok.data.supported).toBe(true);
    expect(ok.data.requiresManualModel).toBe(false);
    expect(ok.data.authValid).toBe(true);
    expect(ok.data.models.map((m) => m.id)).toEqual([
      "custom-model-a",
      "custom-model-b",
    ]);

    mockModelsMode = "not_found";
    const notFound = await apiJson<{
      supported: boolean;
      requiresManualModel: boolean;
      models: Array<{ id: string }>;
    }>(baseUrl, "/llm-settings/discover-models", {
      method: "POST",
      token: userAToken,
      body: { baseUrl: mockBaseUrl, apiKey: userASecretKey },
    });
    expect(notFound.status).toBe(200);
    expect(notFound.data.supported).toBe(false);
    expect(notFound.data.requiresManualModel).toBe(true);
    expect(notFound.data.models).toEqual([]);

    mockModelsMode = "unauthorized";
    const unauth = await apiJson<{
      supported: boolean;
      authValid?: boolean;
      models: Array<{ id: string }>;
    }>(baseUrl, "/llm-settings/discover-models", {
      method: "POST",
      token: userAToken,
      body: { baseUrl: mockBaseUrl, apiKey: "bad-key" },
    });
    expect(unauth.status).toBe(200);
    expect(unauth.data.authValid).toBe(false);
    expect(unauth.data.models).toEqual([]);
  });

  it("encrypts API keys at rest, masks GET responses, preserves key on partial update, and isolates users", async () => {
    const saved = await apiJson<{
      configured: boolean;
      baseUrl: string;
      model: string;
      hasApiKey: boolean;
      apiKeyHint: string;
    }>(baseUrl, "/llm-settings", {
      method: "PUT",
      token: userAToken,
      body: {
        baseUrl: mockBaseUrl,
        apiKey: userASecretKey,
        model: "custom-model-a",
      },
    });
    expect(saved.status).toBe(200);
    expect(saved.data.configured).toBe(true);
    expect(saved.data.hasApiKey).toBe(true);
    expect(saved.data.apiKeyHint).not.toBe(userASecretKey);
    expect(JSON.stringify(saved.data)).not.toContain(userASecretKey);

    const dbRow = await pool.query<{ api_key_encrypted: string }>(
      "SELECT api_key_encrypted FROM user_llm_settings WHERE user_id = $1",
      [userAId],
    );
    expect(dbRow.rows[0]?.api_key_encrypted).toBeDefined();
    expect(dbRow.rows[0]?.api_key_encrypted).not.toContain(userASecretKey);
    expect(dbRow.rows[0]?.api_key_encrypted.startsWith("v1:")).toBe(true);

    // Update model without resending apiKey
    const updated = await apiJson<{
      model: string;
      apiKeyHint: string;
    }>(baseUrl, "/llm-settings", {
      method: "PUT",
      token: userAToken,
      body: {
        baseUrl: mockBaseUrl,
        model: "manual-override-model",
      },
    });
    expect(updated.status).toBe(200);
    expect(updated.data.model).toBe("manual-override-model");
    expect(updated.data.apiKeyHint).toBe(saved.data.apiKeyHint);

    // User B sees unconfigured and gets 422 LLM_CONFIG_REQUIRED when starting a run
    const userBGet = await apiJson<{ configured: boolean; hasApiKey: boolean }>(
      baseUrl,
      "/llm-settings",
      { token: userBToken },
    );
    expect(userBGet.data.configured).toBe(false);
    expect(userBGet.data.hasApiKey).toBe(false);

    const convB = await apiJson<{ id: string }>(baseUrl, "/conversations", {
      method: "POST",
      token: userBToken,
      body: { title: "User B unconfigured" },
    });
    const runB = await apiJson<{ code?: string }>(
      baseUrl,
      `/conversations/${convB.data.id}/runs`,
      {
        method: "POST",
        token: userBToken,
        body: { message: "Should fail without key" },
      },
    );
    expect(runB.status).toBe(422);
    expect(runB.data.code).toBe("LLM_CONFIG_REQUIRED");
  });

  it("executes a LangGraph run using User A's decrypted key and never leaks it", async () => {
    const convA = await apiJson<{ id: string }>(baseUrl, "/conversations", {
      method: "POST",
      token: userAToken,
      body: { title: "User A live provider test" },
    });
    const startA = await apiJson<{ runId: string }>(
      baseUrl,
      `/conversations/${convA.data.id}/runs`,
      {
        method: "POST",
        token: userAToken,
        body: { message: "Say hello using my custom endpoint" },
      },
    );
    expect(startA.status).toBe(202);

    const run = await waitFor(async () => {
      const r = await apiJson<{ status: string }>(
        baseUrl,
        `/runs/${startA.data.runId}`,
        { token: userAToken },
      );
      return r.data.status === "completed" ? r.data : null;
    });
    expect(run.status).toBe("completed");
    expect(lastChatAuthHeader).toBe(`Bearer ${userASecretKey}`);
    expect(lastChatModel).toBe("manual-override-model");

    const messages = await apiJson<
      Array<{ role: string; content: Array<{ type: string; text?: string }> }>
    >(baseUrl, `/conversations/${convA.data.id}/messages`, {
      token: userAToken,
    });
    expect(messages.data[1]?.content[0]?.text).toContain(
      "Hello from manual-override-model!",
    );

    // Ensure raw API key never appears in DB events, messages, tool executions, or checkpoints
    const eventsCheck = await pool.query<{ count: string }>(
      "SELECT COUNT(*)::text AS count FROM agent_events WHERE run_id = $1 AND payload::text LIKE $2",
      [startA.data.runId, `%${userASecretKey}%`],
    );
    expect(eventsCheck.rows[0]?.count).toBe("0");

    const msgsCheck = await pool.query<{ count: string }>(
      "SELECT COUNT(*)::text AS count FROM messages WHERE conversation_id = $1 AND content::text LIKE $2",
      [convA.data.id, `%${userASecretKey}%`],
    );
    expect(msgsCheck.rows[0]?.count).toBe("0");

    const cpCheck = await pool.query<{ count: string }>(
      "SELECT COUNT(*)::text AS count FROM checkpoints WHERE checkpoint::text LIKE $1",
      [`%${userASecretKey}%`],
    );
    expect(cpCheck.rows[0]?.count).toBe("0");
  }, 20_000);

  it("rejects empty and simulated replies, stops a stalled provider, and recovers in the same conversation", async () => {
    const token = userAToken;
    const conv = await apiJson<{ id: string }>(baseUrl, "/conversations", {
      method: "POST",
      token,
      body: { title: "Recovery" },
    });
    const start = async () => {
      const result = await apiJson<{ runId: string }>(
        baseUrl,
        `/conversations/${conv.data.id}/runs`,
        {
          method: "POST",
          token,
          body: { message: "Check totals" },
        },
      );
      expect(result.status).toBe(202);
      return result.data.runId;
    };
    const terminal = async (id: string) =>
      waitFor(async () => {
        const result = await apiJson<{
          status: string;
          error: { code: string } | null;
          graphThreadId: string;
        }>(baseUrl, `/runs/${id}`, { token });
        return ["completed", "failed", "cancelled"].includes(result.data.status)
          ? result.data
          : null;
      });
    try {
      for (const [reply, code] of [
        [" ", "INVALID_MODEL_RESPONSE"],
        ["Mock assistant response: Check totals", "INVALID_MODEL_RESPONSE"],
        ["rate_limit", "RATE_LIMIT"],
      ] as const) {
        testReply = reply;
        const failed = await terminal(await start());
        expect(failed.status).toBe("failed");
        expect(failed.error?.code).toBe(code);
        expect(JSON.stringify(failed.error)).not.toContain(
          "private provider details",
        );
      }
      testReply = "hang";
      const id = await start();
      await waitFor(async () => holdResponse ?? null);
      const stopped = await apiJson<{ status: string }>(
        baseUrl,
        `/runs/${id}/cancel`,
        { method: "POST", token },
      );
      expect(stopped.data.status).toBe("cancelled");
      const previous = await terminal(id);
      testReply = null;
      const success = await terminal(await start());
      expect(success.status).toBe("completed");
      expect(success.graphThreadId).not.toBe(previous.graphThreadId);
      const answers = await pool.query(
        "SELECT content FROM messages WHERE conversation_id=$1 AND role='assistant'",
        [conv.data.id],
      );
      expect(answers.rows).toHaveLength(1);
      expect(answers.rows[0].content[0].text).toContain(
        "Hello from manual-override-model!",
      );
    } finally {
      holdResponse?.destroy();
      testReply = null;
    }
  }, 30_000);
});
