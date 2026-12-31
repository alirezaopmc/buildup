import { afterAll, beforeAll, describe, expect, it } from "bun:test";
import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import type { AddressInfo } from "node:net";
import { DEFAULT_API_PREFIX } from "@buildup/shared";
import type { INestApplication } from "@nestjs/common";
import { NestFactory } from "@nestjs/core";
import pg from "pg";
import "reflect-metadata";

import { AppModule } from "../src/app.module.js";
import { loadEnv, resetEnvCache } from "../src/config/env.js";

interface SseMessage {
  id: number;
  event: string;
  data: Record<string, unknown>;
}

function parseSseBody(raw: string): SseMessage[] {
  const frames: SseMessage[] = [];
  for (const block of raw.split("\n\n")) {
    const trimmed = block.trim();
    if (!trimmed || trimmed.startsWith(":")) {
      continue;
    }
    let id = 0;
    let event = "";
    let dataRaw = "";
    for (const line of trimmed.split("\n")) {
      if (line.startsWith("id:")) {
        id = Number.parseInt(line.slice(3).trim(), 10);
      } else if (line.startsWith("event:")) {
        event = line.slice(6).trim();
      } else if (line.startsWith("data:")) {
        dataRaw += line.slice(5).trim();
      }
    }
    if (dataRaw) {
      frames.push({
        id,
        event,
        data: JSON.parse(dataRaw) as Record<string, unknown>,
      });
    }
  }
  return frames;
}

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

let app: INestApplication;
let baseUrl: string;
let workerProc: ReturnType<typeof spawn>;
let pool: pg.Pool;
let userAToken = "";
let userBToken = "";
let userAId = "";
let userBId = "";

async function apiJson<T>(
  path: string,
  options: {
    method?: string;
    token?: string;
    body?: unknown;
  } = {},
): Promise<{ status: number; data: T }> {
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
  };
  if (options.token) {
    headers.Authorization = `Bearer ${options.token}`;
  }
  const res = await fetch(`${baseUrl}${path}`, {
    method: options.method ?? "GET",
    headers,
    body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
  });
  const text = await res.text();
  const data = (text ? JSON.parse(text) : undefined) as T;
  return { status: res.status, data };
}

beforeAll(async () => {
  const testQueueName = `agent-runs-test-p1-agent-${randomUUID().slice(0, 8)}`;
  process.env.AGENT_RUNS_QUEUE_NAME = testQueueName;
  process.env.LLM_MODE = "mock";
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

  workerProc = spawn("node", ["../agent-worker/dist/main.js"], {
    cwd: process.cwd().endsWith("apps/api")
      ? process.cwd()
      : `${process.cwd()}/apps/api`,
    env: {
      ...process.env,
      DATABASE_URL: cfg.databaseUrl,
      REDIS_URL: cfg.redisUrl,
      AGENT_RUNS_QUEUE_NAME: testQueueName,
      LLM_MODE: "mock",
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
  }>("/auth/signup", {
    method: "POST",
    body: {
      username: `p1_usera_${suffix}`,
      password: "Password123",
      displayName: "Phase 1 User A",
    },
  });
  userAToken = signupA.data.tokens.accessToken;
  userAId = signupA.data.user.id;

  const signupB = await apiJson<{
    user: { id: string };
    tokens: { accessToken: string };
  }>("/auth/signup", {
    method: "POST",
    body: {
      username: `p1_userb_${suffix}`,
      password: "Password123",
      displayName: "Phase 1 User B",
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
  if (pool) {
    if (userAId) await pool.query("DELETE FROM users WHERE id = $1", [userAId]);
    if (userBId) await pool.query("DELETE FROM users WHERE id = $1", [userBId]);
    await pool.end();
  }
});

describe("Phase 1 end-to-end agent foundation", () => {
  it("completes a direct run without tools and writes LangGraph Postgres checkpoints", async () => {
    const conv = await apiJson<{ id: string }>("/conversations", {
      method: "POST",
      token: userAToken,
      body: { title: "Direct greeting" },
    });
    expect(conv.status).toBe(201);

    const start = await apiJson<{
      runId: string;
      conversationId: string;
      status: string;
    }>(`/conversations/${conv.data.id}/runs`, {
      method: "POST",
      token: userAToken,
      body: { message: "Hello Buildup agent!" },
    });
    expect(start.status).toBe(202);
    expect(start.data.status).toBe("queued");

    const run = await waitFor(async () => {
      const r = await apiJson<{ status: string; graphThreadId: string }>(
        `/runs/${start.data.runId}`,
        { token: userAToken },
      );
      return r.data.status === "completed" ? r.data : null;
    });
    expect(run.status).toBe("completed");

    const messages = await apiJson<
      Array<{ role: string; content: Array<{ type: string; text?: string }> }>
    >(`/conversations/${conv.data.id}/messages`, { token: userAToken });
    expect(messages.data.length).toBe(2);
    expect(messages.data[0]?.role).toBe("user");
    expect(messages.data[1]?.role).toBe("assistant");
    expect(messages.data[1]?.content[0]?.text).toContain(
      "Hello Buildup agent!",
    );

    const cpRes = await pool.query<{ count: string }>(
      "SELECT COUNT(*)::text AS count FROM checkpoints WHERE thread_id = $1",
      [run.graphThreadId],
    );
    expect(Number.parseInt(cpRes.rows[0]?.count ?? "0", 10)).toBeGreaterThan(0);
  }, 20_000);

  it("executes multiple internal tools in a LangGraph loop and enforces SSE replay deduplication", async () => {
    const conv = await apiJson<{ id: string }>("/conversations", {
      method: "POST",
      token: userAToken,
      body: { title: "Multi-tool loop" },
    });

    const start = await apiJson<{ runId: string }>(
      `/conversations/${conv.data.id}/runs`,
      {
        method: "POST",
        token: userAToken,
        body: { message: "Please calculate 12 * 4 and tell me the UTC time" },
      },
    );
    expect(start.status).toBe(202);

    const detail = await waitFor(async () => {
      const r = await apiJson<{
        status: string;
        toolExecutions: Array<{ toolName: string; status: string }>;
      }>(`/runs/${start.data.runId}`, { token: userAToken });
      return r.data.status === "completed" ? r.data : null;
    });

    const toolNames = detail.toolExecutions.map((t) => t.toolName).sort();
    expect(toolNames).toEqual([
      "workspace.calculate",
      "workspace.get_current_time",
    ]);

    const messages = await apiJson<
      Array<{ role: string; content: Array<{ type: string; text?: string }> }>
    >(`/conversations/${conv.data.id}/messages`, { token: userAToken });
    const assistantText = messages.data[1]?.content[0]?.text ?? "";
    expect(assistantText).toContain("48");
    expect(assistantText).toContain("workspace.get_current_time");

    // Full SSE replay
    const sseFullRes = await fetch(
      `${baseUrl}/runs/${start.data.runId}/events`,
      {
        headers: { Authorization: `Bearer ${userAToken}` },
      },
    );
    expect(sseFullRes.status).toBe(200);
    expect(sseFullRes.headers.get("content-type")).toContain(
      "text/event-stream",
    );
    const allEvents = parseSseBody(await sseFullRes.text());
    expect(allEvents.length).toBeGreaterThanOrEqual(6);
    expect(allEvents[0]?.event).toBe("RUN_STARTED");
    expect(allEvents[allEvents.length - 1]?.event).toBe("RUN_FINISHED");

    // Verify monotonic sequence numbers
    for (let i = 1; i < allEvents.length; i += 1) {
      expect(allEvents[i]?.id).toBe((allEvents[i - 1]?.id ?? 0) + 1);
    }

    // Reconnect replay using Last-Event-ID header
    const cutoff = allEvents[2]?.id ?? 2;
    const sseReplayRes = await fetch(
      `${baseUrl}/runs/${start.data.runId}/events`,
      {
        headers: {
          Authorization: `Bearer ${userAToken}`,
          "Last-Event-ID": String(cutoff),
        },
      },
    );
    const replayed = parseSseBody(await sseReplayRes.text());
    expect(replayed.length).toBe(allEvents.length - 3);
    expect(replayed[0]?.id).toBe(cutoff + 1);
  }, 25_000);

  it("enforces single active run per conversation (409) and cooperative cancellation", async () => {
    const conv = await apiJson<{ id: string }>("/conversations", {
      method: "POST",
      token: userAToken,
      body: { title: "Cancel and concurrency" },
    });

    const first = await apiJson<{ runId: string }>(
      `/conversations/${conv.data.id}/runs`,
      {
        method: "POST",
        token: userAToken,
        body: { message: "Slow task [delay:4000]" },
      },
    );
    expect(first.status).toBe(202);

    const conflict = await apiJson(`/conversations/${conv.data.id}/runs`, {
      method: "POST",
      token: userAToken,
      body: { message: "Concurrent second task" },
    });
    expect(conflict.status).toBe(409);

    const cancel = await apiJson<{ status: string }>(
      `/runs/${first.data.runId}/cancel`,
      {
        method: "POST",
        token: userAToken,
      },
    );
    expect(cancel.status).toBe(200);

    const finalRun = await waitFor(async () => {
      const r = await apiJson<{ status: string }>(`/runs/${first.data.runId}`, {
        token: userAToken,
      });
      return r.data.status === "cancelled" ? r.data : null;
    });
    expect(finalRun.status).toBe("cancelled");
  }, 20_000);

  it("denies cross-user access to conversations, runs, and SSE events", async () => {
    const conv = await apiJson<{ id: string }>("/conversations", {
      method: "POST",
      token: userAToken,
      body: { title: "Private user A conversation" },
    });

    const start = await apiJson<{ runId: string }>(
      `/conversations/${conv.data.id}/runs`,
      {
        method: "POST",
        token: userAToken,
        body: { message: "Secret user A message" },
      },
    );

    const crossConv = await apiJson(`/conversations/${conv.data.id}`, {
      token: userBToken,
    });
    expect(crossConv.status).toBe(404);

    const crossRun = await apiJson(`/runs/${start.data.runId}`, {
      token: userBToken,
    });
    expect(crossRun.status).toBe(404);

    const crossSse = await fetch(`${baseUrl}/runs/${start.data.runId}/events`, {
      headers: { Authorization: `Bearer ${userBToken}` },
    });
    expect(crossSse.status).toBe(404);
  }, 15_000);
});
