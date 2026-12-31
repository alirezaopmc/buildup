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
  timeoutMs = 20_000,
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

let otpFixtureServer: http.Server;
let otpFixtureUrl: string;
let app: INestApplication;
let apiBaseUrl: string;
let agentWorkerProc: ReturnType<typeof spawn>;
let browserWorkerProc: ReturnType<typeof spawn>;
let pool: pg.Pool;

let userAToken = "";
let userBToken = "";
let userAId = "";
let userBId = "";

const workerSecret = `ws34-${randomBytes(16).toString("hex")}`;
const encryptionKey = randomBytes(32).toString("hex");
const browserWorkerId = `bw-p34-${randomUUID().slice(0, 6)}`;
const secretOtpValue = `OTP-948271-SECRET-${randomBytes(4).toString("hex")}`;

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
  const res = await fetch(`${apiBaseUrl}${path}`, {
    method: options.method ?? "GET",
    headers,
    body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
  });
  const text = await res.text();
  const data = (text ? JSON.parse(text) : undefined) as T;
  return { status: res.status, data };
}

beforeAll(async () => {
  otpFixtureServer = http.createServer((_req, res) => {
    res.writeHead(200, { "Content-Type": "text/html" });
    res.end(`
      <html>
        <head><title>OTP Verification</title></head>
        <body>
          <h1>Verify One-Time Code</h1>
          <input id="otp" type="password" autocomplete="one-time-code" />
          <button id="verify-otp" onclick="
            var val = document.getElementById('otp').value;
            var out = document.getElementById('otp-result');
            if (val === '${secretOtpValue}') {
              out.setAttribute('data-auth-status', 'success');
              out.textContent = 'OTP Verified!';
            } else {
              out.setAttribute('data-auth-status', 'failed');
              out.textContent = 'Invalid OTP';
            }
          ">Verify</button>
          <div id="otp-result"></div>
        </body>
      </html>
    `);
  });
  await new Promise<void>((resolve) =>
    otpFixtureServer.listen(0, "127.0.0.1", resolve),
  );
  const fAddr = otpFixtureServer.address() as AddressInfo;
  otpFixtureUrl = `http://127.0.0.1:${fAddr.port}`;

  const testQueueName = `agent-runs-test-p34-${randomUUID().slice(0, 8)}`;
  process.env.AGENT_RUNS_QUEUE_NAME = testQueueName;
  process.env.LLM_MODE = "mock";
  process.env.INTERNAL_WORKER_SECRET = workerSecret;
  process.env.SECRETS_ENCRYPTION_KEY = encryptionKey;
  process.env.ALLOW_PRIVATE_BROWSER_URLS = "true";
  process.env.OUTBOX_DISABLED = "false";
  process.env.OUTBOX_POLL_INTERVAL_MS = "100";
  resetEnvCache();

  const cfg = loadEnv();
  pool = new pg.Pool({ connectionString: cfg.databaseUrl });

  app = await NestFactory.create(AppModule, { logger: false });
  app.setGlobalPrefix(DEFAULT_API_PREFIX);
  await app.listen(0, "127.0.0.1");
  const addr = app.getHttpServer().address() as AddressInfo;
  apiBaseUrl = `http://127.0.0.1:${addr.port}/${DEFAULT_API_PREFIX}`;

  const apiCwd = process.cwd().endsWith("apps/api")
    ? process.cwd()
    : `${process.cwd()}/apps/api`;

  agentWorkerProc = spawn("node", ["../agent-worker/dist/main.js"], {
    cwd: apiCwd,
    env: {
      ...process.env,
      DATABASE_URL: cfg.databaseUrl,
      REDIS_URL: cfg.redisUrl,
      AGENT_RUNS_QUEUE_NAME: testQueueName,
      LLM_MODE: "mock",
      SECRETS_ENCRYPTION_KEY: encryptionKey,
    },
    stdio: ["ignore", "pipe", "pipe"],
  });

  browserWorkerProc = spawn("node", ["../browser-worker/dist/main.js"], {
    cwd: apiCwd,
    env: {
      ...process.env,
      BROWSER_WORKER_ID: browserWorkerId,
      BROWSER_WORKER_HOST: "127.0.0.1",
      BROWSER_WORKER_PORT: "10090",
      BROWSER_WORKER_ADVERTISE_URL: "http://127.0.0.1:10090",
      API_INTERNAL_URL: apiBaseUrl,
      INTERNAL_WORKER_SECRET: workerSecret,
      SECRETS_ENCRYPTION_KEY: encryptionKey,
      ALLOW_PRIVATE_BROWSER_URLS: "true",
      BROWSER_HEARTBEAT_INTERVAL_MS: "1500",
    },
    stdio: ["ignore", "pipe", "pipe"],
  });

  await Promise.all([
    new Promise<void>((resolve, reject) => {
      const timer = setTimeout(
        () => reject(new Error("agent-worker did not start in time")),
        20_000,
      );
      agentWorkerProc.stdout?.on("data", (chunk: Buffer) => {
        if (chunk.toString().includes("[agent-worker] started")) {
          clearTimeout(timer);
          resolve();
        }
      });
      agentWorkerProc.once("exit", (code) => {
        clearTimeout(timer);
        reject(new Error(`agent-worker exited early with code ${code}`));
      });
    }),
    new Promise<void>((resolve, reject) => {
      const timer = setTimeout(
        () => reject(new Error("browser-worker did not start in time")),
        20_000,
      );
      browserWorkerProc.stdout?.on("data", (chunk: Buffer) => {
        if (chunk.toString().includes("[browser-worker] started")) {
          clearTimeout(timer);
          resolve();
        }
      });
      browserWorkerProc.once("exit", (code) => {
        clearTimeout(timer);
        reject(new Error(`browser-worker exited early with code ${code}`));
      });
    }),
  ]);

  await new Promise((r) => setTimeout(r, 300));

  const suffix = randomUUID().slice(0, 8);
  const signupA = await apiJson<{
    user: { id: string };
    tokens: { accessToken: string };
  }>("/auth/signup", {
    method: "POST",
    body: {
      username: `p34_usera_${suffix}`,
      password: "Password123",
      displayName: "Phase 3-4 User A",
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
      username: `p34_userb_${suffix}`,
      password: "Password123",
      displayName: "Phase 3-4 User B",
    },
  });
  userBToken = signupB.data.tokens.accessToken;
  userBId = signupB.data.user.id;
}, 40_000);

afterAll(async () => {
  for (const proc of [agentWorkerProc, browserWorkerProc]) {
    if (proc && !proc.killed) {
      proc.kill("SIGTERM");
      await new Promise<void>((resolve) => {
        proc.once("exit", () => resolve());
        setTimeout(resolve, 3_000);
      });
    }
  }
  await app?.close();
  await new Promise<void>((resolve) =>
    otpFixtureServer?.close(() => resolve()),
  );
  if (pool) {
    if (userAId) await pool.query("DELETE FROM users WHERE id = $1", [userAId]);
    if (userBId) await pool.query("DELETE FROM users WHERE id = $1", [userBId]);
    await pool.query("DELETE FROM browser_workers WHERE id = $1", [
      browserWorkerId,
    ]);
    await pool.end();
  }
});

describe("Phase 3 interrupts & Phase 4 zero-LLM secret/OTP flow", () => {
  it("pauses on question interrupt, rejects invalid/duplicate/cross-user responses, resumes once via Command({ resume })", async () => {
    const conv = await apiJson<{ id: string }>("/conversations", {
      method: "POST",
      token: userAToken,
      body: { title: "Question interrupt" },
    });

    const start = await apiJson<{ runId: string }>(
      `/conversations/${conv.data.id}/runs`,
      {
        method: "POST",
        token: userAToken,
        body: { message: "Please check status [ask:question]" },
      },
    );
    expect(start.status).toBe(202);

    const pending = await waitFor(async () => {
      const r = await apiJson<{ status: string }>(`/runs/${start.data.runId}`, {
        token: userAToken,
      });
      if (r.data.status !== "waiting_for_user") return null;
      const list = await apiJson<
        Array<{ id: string; type: string; status: string }>
      >(`/runs/${start.data.runId}/interrupts`, { token: userAToken });
      return list.data[0] ?? null;
    });
    expect(pending.type).toBe("question");
    expect(pending.status).toBe("pending");

    // Cross-user access denied
    const crossGet = await apiJson(`/interrupts/${pending.id}`, {
      token: userBToken,
    });
    expect(crossGet.status).toBe(404);

    // Invalid response rejected without changing state
    const badRes = await apiJson(`/interrupts/${pending.id}/respond`, {
      method: "POST",
      token: userAToken,
      body: { response: { wrongKey: 123 } },
    });
    expect(badRes.status).toBe(400);

    // Valid response resolves once and resumes graph
    const okRes = await apiJson<{ status: string }>(
      `/interrupts/${pending.id}/respond`,
      {
        method: "POST",
        token: userAToken,
        body: { response: { answer: "staging" } },
      },
    );
    expect(okRes.status).toBe(200);
    expect(okRes.data.status).toBe("resolved");

    // Duplicate response rejected with 409
    const dupRes = await apiJson(`/interrupts/${pending.id}/respond`, {
      method: "POST",
      token: userAToken,
      body: { response: { answer: "prod" } },
    });
    expect(dupRes.status).toBe(409);

    const completedRun = await waitFor(async () => {
      const r = await apiJson<{ status: string }>(`/runs/${start.data.runId}`, {
        token: userAToken,
      });
      return r.data.status === "completed" ? r.data : null;
    });
    expect(completedRun.status).toBe("completed");

    const messages = await apiJson<
      Array<{ role: string; content: Array<{ type: string; text?: string }> }>
    >(`/conversations/${conv.data.id}/messages`, { token: userAToken });
    const assistantText = messages.data[1]?.content[0]?.text ?? "";
    expect(assistantText).toContain("staging");
  }, 25_000);

  it("handles approval interrupt and interrupt cancellation", async () => {
    const conv = await apiJson<{ id: string }>("/conversations", {
      method: "POST",
      token: userAToken,
      body: { title: "Approval interrupt" },
    });

    const start = await apiJson<{ runId: string }>(
      `/conversations/${conv.data.id}/runs`,
      {
        method: "POST",
        token: userAToken,
        body: { message: "Export report [approve:action]" },
      },
    );

    const pending = await waitFor(async () => {
      const r = await apiJson<{ status: string }>(`/runs/${start.data.runId}`, {
        token: userAToken,
      });
      if (r.data.status !== "waiting_for_approval") return null;
      const list = await apiJson<Array<{ id: string; type: string }>>(
        `/runs/${start.data.runId}/interrupts`,
        { token: userAToken },
      );
      return list.data[0] ?? null;
    });
    expect(pending.type).toBe("approval");

    const resolved = await apiJson<{ status: string }>(
      `/interrupts/${pending.id}/respond`,
      {
        method: "POST",
        token: userAToken,
        body: { response: { approved: true } },
      },
    );
    expect(resolved.status).toBe(200);

    const done = await waitFor(async () => {
      const r = await apiJson<{ status: string }>(`/runs/${start.data.runId}`, {
        token: userAToken,
      });
      return r.data.status === "completed" ? r.data : null;
    });
    expect(done.status).toBe("completed");

    // Cancel path
    const conv2 = await apiJson<{ id: string }>("/conversations", {
      method: "POST",
      token: userAToken,
      body: { title: "Cancel interrupt" },
    });
    const start2 = await apiJson<{ runId: string }>(
      `/conversations/${conv2.data.id}/runs`,
      {
        method: "POST",
        token: userAToken,
        body: { message: "Ask then cancel [ask:question]" },
      },
    );
    const pending2 = await waitFor(async () => {
      const list = await apiJson<Array<{ id: string }>>(
        `/runs/${start2.data.runId}/interrupts`,
        { token: userAToken },
      );
      return list.data[0] ?? null;
    });

    const cancelled = await apiJson<{ status: string }>(
      `/interrupts/${pending2.id}/cancel`,
      { method: "POST", token: userAToken },
    );
    expect(cancelled.status).toBe(200);
    expect(cancelled.data.status).toBe("cancelled");

    const run2 = await apiJson<{ status: string }>(
      `/runs/${start2.data.runId}`,
      {
        token: userAToken,
      },
    );
    expect(run2.data.status).toBe("cancelled");

    // Cancelling a waiting_for_user run directly via POST /runs/:id/cancel
    // must immediately cancel both the run and its pending interrupt and free the conversation.
    const conv3 = await apiJson<{ id: string }>("/conversations", {
      method: "POST",
      token: userAToken,
      body: { title: "Cancel paused run directly" },
    });
    const start3 = await apiJson<{ runId: string }>(
      `/conversations/${conv3.data.id}/runs`,
      {
        method: "POST",
        token: userAToken,
        body: { message: "Ask then cancel run [ask:question]" },
      },
    );
    const pending3 = await waitFor(async () => {
      const list = await apiJson<Array<{ id: string; status: string }>>(
        `/runs/${start3.data.runId}/interrupts`,
        { token: userAToken },
      );
      return list.data.find((item) => item.status === "pending") ?? null;
    });

    const runCancel = await apiJson<{ status: string }>(
      `/runs/${start3.data.runId}/cancel`,
      { method: "POST", token: userAToken },
    );
    expect(runCancel.status).toBe(200);
    expect(runCancel.data.status).toBe("cancelled");

    const interrupts3 = await apiJson<Array<{ id: string; status: string }>>(
      `/runs/${start3.data.runId}/interrupts`,
      { token: userAToken },
    );
    expect(interrupts3.data.find((i) => i.id === pending3.id)?.status).toBe(
      "cancelled",
    );

    const followUp = await apiJson<{ runId: string }>(
      `/conversations/${conv3.data.id}/runs`,
      {
        method: "POST",
        token: userAToken,
        body: { message: "Follow up after cancel [delay:50]" },
      },
    );
    expect(followUp.status).toBe(202);
  }, 25_000);

  it("delivers OTP exclusively to browser-worker, keeps session alive, resumes agent, and leaves zero secret traces in Postgres", async () => {
    const conv = await apiJson<{ id: string }>("/conversations", {
      method: "POST",
      token: userAToken,
      body: { title: "Zero-LLM OTP E2E" },
    });

    const session = await apiJson<{ id: string; status: string }>(
      `/conversations/${conv.data.id}/browser-sessions`,
      {
        method: "POST",
        token: userAToken,
        body: { initialUrl: otpFixtureUrl },
      },
    );
    expect(session.status).toBe(201);
    const sessionId = session.data.id;

    const start = await apiJson<{ runId: string }>(
      `/conversations/${conv.data.id}/runs`,
      {
        method: "POST",
        token: userAToken,
        body: {
          message: `Complete OTP verification [otp:${sessionId}:#otp:#verify-otp]`,
        },
      },
    );
    expect(start.status).toBe(202);

    const pending = await waitFor(async () => {
      const r = await apiJson<{ status: string }>(`/runs/${start.data.runId}`, {
        token: userAToken,
      });
      if (r.data.status !== "waiting_for_user") return null;
      const list = await apiJson<
        Array<{ id: string; type: string; browserSessionId: string }>
      >(`/runs/${start.data.runId}/interrupts`, { token: userAToken });
      return list.data[0] ?? null;
    });
    expect(pending.type).toBe("otp");
    expect(pending.browserSessionId).toBe(sessionId);

    // Browser session remains alive while agent is paused
    const liveSession = await apiJson<{ status: string }>(
      `/browser-sessions/${sessionId}`,
      { token: userAToken },
    );
    expect(liveSession.data.status).toBe("active");

    // Normal /respond rejects secret interrupts
    const wrongEndpoint = await apiJson(`/interrupts/${pending.id}/respond`, {
      method: "POST",
      token: userAToken,
      body: { response: { otp: "123456" } },
    });
    expect(wrongEndpoint.status).toBe(400);

    // Cross-user secret submission rejected
    const crossSecret = await apiJson(
      `/interrupts/${pending.id}/secret-response`,
      {
        method: "POST",
        token: userBToken,
        body: { fields: { otp: secretOtpValue } },
      },
    );
    expect(crossSecret.status).toBe(404);

    // Submit secret OTP through dedicated zero-logging endpoint
    const secretRes = await apiJson<{
      status: string;
      outcome: string;
    }>(`/interrupts/${pending.id}/secret-response`, {
      method: "POST",
      token: userAToken,
      body: { fields: { otp: secretOtpValue }, submit: true },
    });
    expect(secretRes.status).toBe(200);
    expect(secretRes.data.outcome).toBe("authentication_success");

    // Duplicate secret submission rejected with 409
    const dupSecret = await apiJson(
      `/interrupts/${pending.id}/secret-response`,
      {
        method: "POST",
        token: userAToken,
        body: { fields: { otp: secretOtpValue } },
      },
    );
    expect(dupSecret.status).toBe(409);

    // Verify browser page actually received and verified the OTP
    const tree = await apiJson<{ result?: { tree?: string } }>(
      `/browser-sessions/${sessionId}/commands`,
      {
        method: "POST",
        token: userAToken,
        body: {
          actor: "agent",
          action: "get_accessibility_tree",
          payload: {},
          leaseVersion: 1,
        },
      },
    );
    expect(String(tree.data.result?.tree ?? "")).toContain("OTP Verified!");

    // Wait for agent run to resume and complete using non-secret outcome
    const completedRun = await waitFor(async () => {
      const r = await apiJson<{ status: string }>(`/runs/${start.data.runId}`, {
        token: userAToken,
      });
      return r.data.status === "completed" ? r.data : null;
    });
    expect(completedRun.status).toBe("completed");

    // ZERO-SECRET DATABASE AUDIT across all persistent tables & LangGraph checkpoints
    const needle = `%${secretOtpValue}%`;
    const auditChecks: Array<{ table: string; sql: string }> = [
      {
        table: "agent_interrupts",
        sql: "SELECT COUNT(*)::text AS count FROM agent_interrupts WHERE response_ref::text LIKE $1 OR input_schema::text LIKE $1",
      },
      {
        table: "agent_events",
        sql: "SELECT COUNT(*)::text AS count FROM agent_events WHERE payload::text LIKE $1",
      },
      {
        table: "messages",
        sql: "SELECT COUNT(*)::text AS count FROM messages WHERE content::text LIKE $1",
      },
      {
        table: "tool_executions",
        sql: "SELECT COUNT(*)::text AS count FROM tool_executions WHERE input::text LIKE $1 OR output::text LIKE $1",
      },
      {
        table: "outbox_events",
        sql: "SELECT COUNT(*)::text AS count FROM outbox_events WHERE payload::text LIKE $1",
      },
      {
        table: "browser_actions",
        sql: "SELECT COUNT(*)::text AS count FROM browser_actions WHERE input::text LIKE $1 OR output::text LIKE $1",
      },
      {
        table: "checkpoints",
        sql: "SELECT COUNT(*)::text AS count FROM checkpoints WHERE checkpoint::text LIKE $1",
      },
      {
        table: "checkpoint_writes",
        sql: "SELECT COUNT(*)::text AS count FROM checkpoint_writes WHERE encode(blob, 'escape') LIKE $1",
      },
    ];

    for (const check of auditChecks) {
      const res = await pool.query<{ count: string }>(check.sql, [needle]);
      expect(
        { table: check.table, count: res.rows[0]?.count ?? "0" },
        `Secret leaked into ${check.table}!`,
      ).toEqual({ table: check.table, count: "0" });
    }
  }, 40_000);
});
