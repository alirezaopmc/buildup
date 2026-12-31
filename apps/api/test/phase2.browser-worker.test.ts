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

let fixtureServer: http.Server;
let fixtureUrl: string;
let app: INestApplication;
let apiBaseUrl: string;
let worker1: ReturnType<typeof spawn>;
let worker2: ReturnType<typeof spawn> | null = null;
let pool: pg.Pool;

let userAToken = "";
let userBToken = "";
let userAId = "";
let userBId = "";

const workerSecret = `ws-${randomBytes(16).toString("hex")}`;
const encryptionKey = randomBytes(32).toString("hex");
const worker1Id = `bw-test-1-${randomUUID().slice(0, 6)}`;
const worker2Id = `bw-test-2-${randomUUID().slice(0, 6)}`;

async function apiJson<T>(
  path: string,
  options: {
    method?: string;
    token?: string;
    workerSecretHeader?: string;
    body?: unknown;
  } = {},
): Promise<{ status: number; data: T }> {
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
  };
  if (options.token) {
    headers.Authorization = `Bearer ${options.token}`;
  }
  if (options.workerSecretHeader !== undefined) {
    headers["x-worker-secret"] = options.workerSecretHeader;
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

async function spawnWorker(workerId: string, port: number) {
  const proc = spawn("node", ["../browser-worker/dist/main.js"], {
    cwd: process.cwd().endsWith("apps/api")
      ? process.cwd()
      : `${process.cwd()}/apps/api`,
    env: {
      ...process.env,
      BROWSER_WORKER_ID: workerId,
      BROWSER_WORKER_HOST: "127.0.0.1",
      BROWSER_WORKER_PORT: String(port),
      BROWSER_WORKER_ADVERTISE_URL: `http://127.0.0.1:${port}`,
      API_INTERNAL_URL: apiBaseUrl,
      INTERNAL_WORKER_SECRET: workerSecret,
      BROWSER_HEARTBEAT_INTERVAL_MS: "1000",
      ALLOW_PRIVATE_BROWSER_URLS: "true",
    },
    stdio: ["ignore", "pipe", "pipe"],
  });

  await new Promise<void>((resolve, reject) => {
    const timer = setTimeout(
      () => reject(new Error(`${workerId} did not start in time`)),
      20_000,
    );
    proc.stdout?.on("data", (chunk: Buffer) => {
      if (chunk.toString().includes("[browser-worker] started")) {
        clearTimeout(timer);
        resolve();
      }
    });
    proc.stderr?.on("data", (chunk: Buffer) => {
      process.stderr.write(`[${workerId}] ${chunk.toString()}`);
    });
    proc.once("exit", (code) => {
      clearTimeout(timer);
      reject(new Error(`${workerId} exited early with code ${code}`));
    });
  });

  // Give registration a brief beat
  await new Promise((r) => setTimeout(r, 300));
  return proc;
}

beforeAll(async () => {
  fixtureServer = http.createServer((req, res) => {
    if (req.url === "/login") {
      res.writeHead(200, {
        "Content-Type": "text/html",
        "Set-Cookie": "buildup_demo=session-42; Path=/; Max-Age=3600",
      });
      res.end(
        "<html><head><title>Logged In</title></head><body><h1>Authenticated</h1></body></html>",
      );
      return;
    }
    if (req.url === "/whoami") {
      res.writeHead(200, { "Content-Type": "text/html" });
      res.end(
        `<html><head><title>WhoAmI</title></head><body><p id="cookie">${req.headers.cookie ?? "none"}</p></body></html>`,
      );
      return;
    }
    res.writeHead(200, { "Content-Type": "text/html" });
    res.end(`
      <html>
        <head><title>Phase 2 Fixture</title></head>
        <body>
          <h1>Dashboard Fixture</h1>
          <input id="q" type="text" />
          <button id="go" onclick="document.getElementById('res').textContent = 'Query:' + document.getElementById('q').value">Go</button>
          <div id="res"></div>
        </body>
      </html>
    `);
  });
  await new Promise<void>((resolve) =>
    fixtureServer.listen(0, "127.0.0.1", resolve),
  );
  const fAddr = fixtureServer.address() as AddressInfo;
  fixtureUrl = `http://127.0.0.1:${fAddr.port}`;

  process.env.LLM_MODE = "mock";
  process.env.INTERNAL_WORKER_SECRET = workerSecret;
  process.env.SECRETS_ENCRYPTION_KEY = encryptionKey;
  process.env.ALLOW_PRIVATE_BROWSER_URLS = "true";
  process.env.OUTBOX_DISABLED = "true";
  process.env.S3_ENDPOINT = process.env.S3_ENDPOINT ?? "http://127.0.0.1:9000";
  process.env.S3_REGION = process.env.S3_REGION ?? "us-east-1";
  process.env.S3_BUCKET = process.env.S3_BUCKET ?? "buildup-artifacts";
  process.env.S3_ACCESS_KEY_ID = process.env.S3_ACCESS_KEY_ID ?? "buildup";
  process.env.S3_SECRET_ACCESS_KEY =
    process.env.S3_SECRET_ACCESS_KEY ?? "buildup-minio-secret";
  process.env.S3_FORCE_PATH_STYLE = "true";
  resetEnvCache();

  const cfg = loadEnv();
  pool = new pg.Pool({ connectionString: cfg.databaseUrl });

  app = await NestFactory.create(AppModule, { logger: false });
  app.setGlobalPrefix(DEFAULT_API_PREFIX);
  await app.listen(0, "127.0.0.1");
  const addr = app.getHttpServer().address() as AddressInfo;
  apiBaseUrl = `http://127.0.0.1:${addr.port}/${DEFAULT_API_PREFIX}`;

  worker1 = await spawnWorker(worker1Id, 10088);

  const suffix = randomUUID().slice(0, 8);
  const signupA = await apiJson<{
    user: { id: string };
    tokens: { accessToken: string };
  }>("/auth/signup", {
    method: "POST",
    body: {
      username: `p2_usera_${suffix}`,
      password: "Password123",
      displayName: "Phase 2 User A",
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
      username: `p2_userb_${suffix}`,
      password: "Password123",
      displayName: "Phase 2 User B",
    },
  });
  userBToken = signupB.data.tokens.accessToken;
  userBId = signupB.data.user.id;
}, 40_000);

afterAll(async () => {
  for (const proc of [worker1, worker2]) {
    if (proc && !proc.killed) {
      proc.kill("SIGTERM");
      await new Promise<void>((resolve) => {
        proc.once("exit", () => resolve());
        setTimeout(resolve, 3_000);
      });
    }
  }
  await app?.close();
  await new Promise<void>((resolve) => fixtureServer?.close(() => resolve()));
  if (pool) {
    if (userAId) await pool.query("DELETE FROM users WHERE id = $1", [userAId]);
    if (userBId) await pool.query("DELETE FROM users WHERE id = $1", [userBId]);
    await pool.query("DELETE FROM browser_workers WHERE id = ANY($1)", [
      [worker1Id, worker2Id],
    ]);
    await pool.end();
  }
});

describe("Phase 2 end-to-end browser worker & MinIO artifacts", () => {
  it("protects internal worker endpoints with x-worker-secret", async () => {
    const noSecret = await apiJson("/internal/browser-workers/reconcile", {
      method: "POST",
      body: {},
    });
    expect(noSecret.status).toBe(401);

    const jwtRejected = await apiJson("/internal/browser-workers/reconcile", {
      method: "POST",
      token: userAToken,
      body: {},
    });
    expect(jwtRejected.status).toBe(401);

    const valid = await apiJson("/internal/browser-workers/reconcile", {
      method: "POST",
      workerSecretHeader: workerSecret,
      body: {},
    });
    expect(valid.status).toBe(200);
  });

  it("creates session, runs actions, uploads screenshot to MinIO S3, enforces control leases, isolates users, and recovers across workers", async () => {
    const conv = await apiJson<{ id: string }>("/conversations", {
      method: "POST",
      token: userAToken,
      body: { title: "Browser session E2E" },
    });
    expect(conv.status).toBe(201);

    const created = await apiJson<{
      id: string;
      status: string;
      controlOwner: string;
      leaseVersion: number;
      workerId: string;
    }>(`/conversations/${conv.data.id}/browser-sessions`, {
      method: "POST",
      token: userAToken,
      body: { initialUrl: fixtureUrl },
    });
    expect(created.status).toBe(201);
    expect(created.data.status).toBe("active");
    expect(created.data.controlOwner).toBe("agent");
    expect(created.data.leaseVersion).toBe(1);
    const sessionId = created.data.id;

    // Cross-user access denied
    const crossGet = await apiJson(`/browser-sessions/${sessionId}`, {
      token: userBToken,
    });
    expect(crossGet.status).toBe(404);

    // Fill, click, get accessibility tree
    await apiJson(`/browser-sessions/${sessionId}/commands`, {
      method: "POST",
      token: userAToken,
      body: {
        actor: "agent",
        action: "fill",
        payload: { selector: "#q", value: "metrics" },
        leaseVersion: 1,
      },
    });
    await apiJson(`/browser-sessions/${sessionId}/commands`, {
      method: "POST",
      token: userAToken,
      body: {
        actor: "agent",
        action: "click",
        payload: { selector: "#go" },
        leaseVersion: 1,
      },
    });

    const tree = await apiJson<{
      status: string;
      result?: { tree?: string };
    }>(`/browser-sessions/${sessionId}/commands`, {
      method: "POST",
      token: userAToken,
      body: {
        actor: "agent",
        action: "get_accessibility_tree",
        payload: {},
        leaseVersion: 1,
      },
    });
    expect(tree.status).toBe(200);
    expect(String(tree.data.result?.tree ?? "")).toContain("Query:metrics");

    // Screenshot uploaded to MinIO S3 & retrievable via signed URL
    const shot = await apiJson<{
      status: string;
      artifactId?: string;
      artifactUrl?: string;
    }>(`/browser-sessions/${sessionId}/commands`, {
      method: "POST",
      token: userAToken,
      body: {
        actor: "agent",
        action: "screenshot",
        payload: { fullPage: false },
        leaseVersion: 1,
      },
    });
    expect(shot.status).toBe(200);
    expect(shot.data.artifactId).toBeDefined();
    expect(shot.data.artifactUrl).toBeDefined();

    const pngRes = await fetch(shot.data.artifactUrl ?? "");
    expect(pngRes.status).toBe(200);
    expect(pngRes.headers.get("content-type")).toContain("image/png");
    const pngBytes = await pngRes.arrayBuffer();
    expect(pngBytes.byteLength).toBeGreaterThan(100);

    // Cross-user artifact URL denied
    const crossArt = await apiJson(
      `/browser-sessions/${sessionId}/artifacts/${shot.data.artifactId}/url`,
      { token: userBToken },
    );
    expect(crossArt.status).toBe(404);

    // Control takeover: acquire -> leaseVersion 2, owner user
    const acq = await apiJson<{
      controlOwner: string;
      leaseVersion: number;
    }>(`/browser-sessions/${sessionId}/control/acquire`, {
      method: "POST",
      token: userAToken,
    });
    expect(acq.status).toBe(200);
    expect(acq.data.controlOwner).toBe("user");
    expect(acq.data.leaseVersion).toBe(2);

    // Stale lease rejected with 409
    const stale = await apiJson(`/browser-sessions/${sessionId}/commands`, {
      method: "POST",
      token: userAToken,
      body: {
        actor: "agent",
        action: "click",
        payload: { selector: "#go" },
        leaseVersion: 1,
      },
    });
    expect(stale.status).toBe(409);

    // Wrong actor rejected with 403
    const wrongActor = await apiJson(
      `/browser-sessions/${sessionId}/commands`,
      {
        method: "POST",
        token: userAToken,
        body: {
          actor: "agent",
          action: "click",
          payload: { selector: "#go" },
          leaseVersion: 2,
        },
      },
    );
    expect(wrongActor.status).toBe(403);

    // Return control -> leaseVersion 3, owner agent
    const rel = await apiJson<{
      controlOwner: string;
      leaseVersion: number;
    }>(`/browser-sessions/${sessionId}/control/release`, {
      method: "POST",
      token: userAToken,
    });
    expect(rel.status).toBe(200);
    expect(rel.data.controlOwner).toBe("agent");
    expect(rel.data.leaseVersion).toBe(3);

    // Navigate to /login (sets cookie), back up encrypted storageState to MinIO
    await apiJson(`/browser-sessions/${sessionId}/commands`, {
      method: "POST",
      token: userAToken,
      body: {
        actor: "agent",
        action: "navigate",
        payload: { url: `${fixtureUrl}/login` },
        leaseVersion: 3,
      },
    });

    const backup = await apiJson<{ backedUp: boolean }>(
      `/browser-sessions/${sessionId}/backup-state`,
      { method: "POST", token: userAToken },
    );
    expect(backup.status).toBe(200);
    expect(backup.data.backedUp).toBe(true);

    // Kill worker1, force its heartbeat stale, start worker2, reconcile!
    worker1.kill("SIGKILL");
    await new Promise<void>((resolve) => {
      worker1.once("exit", () => resolve());
      setTimeout(resolve, 2_000);
    });
    await pool.query(
      "UPDATE browser_workers SET last_heartbeat_at = NOW() - INTERVAL '5 minutes' WHERE id = $1",
      [worker1Id],
    );

    worker2 = await spawnWorker(worker2Id, 10089);

    const rec = await apiJson<{
      offlineWorkers: string[];
      recoveredSessions: string[];
      erroredSessions: string[];
    }>("/internal/browser-workers/reconcile", {
      method: "POST",
      workerSecretHeader: workerSecret,
      body: {},
    });
    expect(rec.status).toBe(200);
    expect(rec.data.offlineWorkers).toContain(worker1Id);
    expect(rec.data.recoveredSessions).toContain(sessionId);

    // Verify recovered session on worker2 still has cookie restored!
    const navCheck = await apiJson<{ status: string }>(
      `/browser-sessions/${sessionId}/commands`,
      {
        method: "POST",
        token: userAToken,
        body: {
          actor: "agent",
          action: "navigate",
          payload: { url: `${fixtureUrl}/whoami` },
          leaseVersion: 3,
        },
      },
    );
    expect(navCheck.status).toBe(200);
    const whoamiTree = await apiJson<{ result?: { tree?: string } }>(
      `/browser-sessions/${sessionId}/commands`,
      {
        method: "POST",
        token: userAToken,
        body: {
          actor: "agent",
          action: "get_accessibility_tree",
          payload: {},
          leaseVersion: 3,
        },
      },
    );
    expect(String(whoamiTree.data.result?.tree ?? "")).toContain(
      "buildup_demo=session-42",
    );

    // Close session
    const closed = await apiJson<{ status: string }>(
      `/browser-sessions/${sessionId}/close`,
      { method: "POST", token: userAToken },
    );
    expect(closed.status).toBe(200);
    expect(closed.data.status).toBe("closed");
  }, 45_000);
});
