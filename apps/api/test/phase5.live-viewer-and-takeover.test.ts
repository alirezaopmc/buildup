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
let browserWorkerProc: ReturnType<typeof spawn>;
let gatewayProc: ReturnType<typeof spawn>;
let pool: pg.Pool;

let userAToken = "";
let userBToken = "";
let userAId = "";
let userBId = "";

const workerSecret = `ws5-${randomBytes(16).toString("hex")}`;
const jwtSecret = randomBytes(32).toString("hex");
const viewerTicketSecret = randomBytes(32).toString("hex");
const encryptionKey = randomBytes(32).toString("hex");
const browserWorkerId = `bw-p5-${randomUUID().slice(0, 6)}`;
const gatewayPort = 10095;
const gatewayWsUrl = `ws://127.0.0.1:${gatewayPort}/ws`;

async function apiJson<T>(
  path: string,
  options: { method?: string; token?: string; body?: unknown } = {},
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

class WsTestClient {
  readonly ws: WebSocket;
  readonly messages: Array<Record<string, unknown>> = [];
  private waiters: Array<{
    pred: (msg: Record<string, unknown>) => boolean;
    resolve: (msg: Record<string, unknown>) => void;
    reject: (err: Error) => void;
    timer: ReturnType<typeof setTimeout>;
  }> = [];
  closeCode: number | null = null;
  readonly closed: Promise<number>;

  constructor(url: string) {
    this.ws = new WebSocket(url);
    this.closed = new Promise<number>((resolve) => {
      this.ws.addEventListener("close", (ev) => {
        this.closeCode = ev.code;
        for (const w of this.waiters) {
          clearTimeout(w.timer);
          w.reject(new Error(`WebSocket closed (${ev.code})`));
        }
        this.waiters = [];
        resolve(ev.code);
      });
    });
    this.ws.addEventListener("message", (ev) => {
      const msg = JSON.parse(String(ev.data)) as Record<string, unknown>;
      const matchIdx = this.waiters.findIndex((w) => w.pred(msg));
      if (matchIdx >= 0) {
        const w = this.waiters.splice(matchIdx, 1)[0];
        if (w) {
          clearTimeout(w.timer);
          w.resolve(msg);
        }
      } else {
        this.messages.push(msg);
      }
    });
  }

  send(msg: Record<string, unknown>): void {
    this.ws.send(JSON.stringify(msg));
  }

  waitForMessage(
    pred: (msg: Record<string, unknown>) => boolean,
    timeoutMs = 10_000,
  ): Promise<Record<string, unknown>> {
    const existingIdx = this.messages.findIndex(pred);
    if (existingIdx >= 0) {
      const msg = this.messages.splice(existingIdx, 1)[0];
      if (msg) return Promise.resolve(msg);
    }
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        reject(
          new Error(`Timed out waiting for WS message after ${timeoutMs}ms`),
        );
      }, timeoutMs);
      this.waiters.push({ pred, resolve, reject, timer });
    });
  }

  close(): void {
    this.ws.close();
  }
}

beforeAll(async () => {
  fixtureServer = http.createServer((_req, res) => {
    res.writeHead(200, { "Content-Type": "text/html" });
    res.end(`
      <html>
        <head><title>Live Viewer Fixture</title></head>
        <body style="margin:0;padding:0">
          <button id="tap" style="position:fixed;left:20px;top:20px;width:200px;height:80px"
            onclick="document.getElementById('state').textContent='Clicked:'+ (++window.__n || (window.__n=1))">
            Tap Me
          </button>
          <div id="state" style="position:fixed;left:20px;top:120px">Initial</div>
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
  process.env.JWT_SECRET = jwtSecret;
  process.env.VIEWER_TICKET_SECRET = viewerTicketSecret;
  process.env.BROWSER_GATEWAY_PUBLIC_WS_URL = gatewayWsUrl;
  process.env.INTERNAL_WORKER_SECRET = workerSecret;
  process.env.SECRETS_ENCRYPTION_KEY = encryptionKey;
  process.env.ALLOW_PRIVATE_BROWSER_URLS = "true";
  process.env.OUTBOX_DISABLED = "true";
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

  browserWorkerProc = spawn("node", ["../browser-worker/dist/main.js"], {
    cwd: apiCwd,
    env: {
      ...process.env,
      BROWSER_WORKER_ID: browserWorkerId,
      BROWSER_WORKER_HOST: "127.0.0.1",
      BROWSER_WORKER_PORT: "10094",
      BROWSER_WORKER_ADVERTISE_URL: "http://127.0.0.1:10094",
      API_INTERNAL_URL: apiBaseUrl,
      INTERNAL_WORKER_SECRET: workerSecret,
      SECRETS_ENCRYPTION_KEY: encryptionKey,
      ALLOW_PRIVATE_BROWSER_URLS: "true",
      BROWSER_HEARTBEAT_INTERVAL_MS: "2000",
    },
    stdio: ["ignore", "pipe", "pipe"],
  });

  gatewayProc = spawn("node", ["../browser-gateway/dist/main.js"], {
    cwd: apiCwd,
    env: {
      ...process.env,
      BROWSER_GATEWAY_HOST: "127.0.0.1",
      BROWSER_GATEWAY_PORT: String(gatewayPort),
      API_INTERNAL_URL: apiBaseUrl,
      INTERNAL_WORKER_SECRET: workerSecret,
      REDIS_URL: cfg.redisUrl,
      VIEWER_TICKET_SECRET: viewerTicketSecret,
      BROWSER_GATEWAY_FRAME_INTERVAL_MS: "300",
    },
    stdio: ["ignore", "pipe", "pipe"],
  });

  await Promise.all([
    new Promise<void>((resolve, reject) => {
      const timer = setTimeout(
        () => reject(new Error("browser-worker did not start")),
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
        reject(new Error(`browser-worker exited early (${code})`));
      });
    }),
    new Promise<void>((resolve, reject) => {
      const timer = setTimeout(
        () => reject(new Error("browser-gateway did not start")),
        20_000,
      );
      gatewayProc.stdout?.on("data", (chunk: Buffer) => {
        if (chunk.toString().includes("[browser-gateway] started")) {
          clearTimeout(timer);
          resolve();
        }
      });
      gatewayProc.once("exit", (code) => {
        clearTimeout(timer);
        reject(new Error(`browser-gateway exited early (${code})`));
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
      username: `p5_usera_${suffix}`,
      password: "Password123",
      displayName: "Phase 5 User A",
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
      username: `p5_userb_${suffix}`,
      password: "Password123",
      displayName: "Phase 5 User B",
    },
  });
  userBToken = signupB.data.tokens.accessToken;
  userBId = signupB.data.user.id;
}, 40_000);

afterAll(async () => {
  for (const proc of [gatewayProc, browserWorkerProc]) {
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
    await pool.query("DELETE FROM browser_workers WHERE id = $1", [
      browserWorkerId,
    ]);
    await pool.end();
  }
});

describe("Phase 5 live browser gateway & control takeover", () => {
  it("streams live frames, enforces viewer ticket scoping, handles live takeover/return-control, and keeps session alive on disconnect", async () => {
    const conv = await apiJson<{ id: string }>("/conversations", {
      method: "POST",
      token: userAToken,
      body: { title: "Live Viewer E2E" },
    });

    const s1 = await apiJson<{ id: string }>(
      `/conversations/${conv.data.id}/browser-sessions`,
      {
        method: "POST",
        token: userAToken,
        body: { initialUrl: fixtureUrl },
      },
    );
    const s2 = await apiJson<{ id: string }>(
      `/conversations/${conv.data.id}/browser-sessions`,
      {
        method: "POST",
        token: userAToken,
        body: { initialUrl: fixtureUrl },
      },
    );
    expect(s1.status).toBe(201);
    expect(s2.status).toBe(201);
    const sessionId = s1.data.id;

    // Cross-user ticket denied
    const crossTicket = await apiJson(`/browser-sessions/${sessionId}/viewer`, {
      token: userBToken,
    });
    expect(crossTicket.status).toBe(404);

    // Issue viewer ticket — verify zero leakage of worker URL / CDP / secrets
    const ticketRes = await apiJson<{
      ticket: string;
      gatewayWsUrl: string;
      sessionId: string;
      transport: string;
      controlOwner: string;
      leaseVersion: number;
    }>(`/browser-sessions/${sessionId}/viewer`, { token: userAToken });
    expect(ticketRes.status).toBe(200);
    expect(ticketRes.data.gatewayWsUrl).toBe(gatewayWsUrl);
    expect(ticketRes.data.transport).toBe("websocket");
    const serialized = JSON.stringify(ticketRes.data);
    expect(serialized).not.toContain("10094");
    expect(serialized).not.toContain(workerSecret);
    expect(serialized).not.toContain("cdp");

    // Ticket for session 1 rejected when connecting to session 2
    const mismatchClient = new WsTestClient(
      `${gatewayWsUrl}?sessionId=${encodeURIComponent(s2.data.id)}&ticket=${encodeURIComponent(ticketRes.data.ticket)}`,
    );
    const mismatchCode = await mismatchClient.closed;
    expect(mismatchCode).toBe(4403);

    // Valid viewer connects and receives `connected` + live JPEG `frame`
    const viewer = new WsTestClient(
      `${ticketRes.data.gatewayWsUrl}?sessionId=${encodeURIComponent(sessionId)}&ticket=${encodeURIComponent(ticketRes.data.ticket)}`,
    );
    const connected = await viewer.waitForMessage(
      (m) => m.type === "connected",
    );
    expect(connected.controlOwner).toBe("agent");
    expect(connected.leaseVersion).toBe(1);

    const frame = await viewer.waitForMessage((m) => m.type === "frame");
    expect(frame.mimeType).toBe("image/jpeg");
    expect(String(frame.data ?? "").length).toBeGreaterThan(200);

    // User input rejected while agent owns control
    viewer.send({ type: "mouse_click", leaseVersion: 1, x: 80, y: 50 });
    const rejectedAck = await viewer.waitForMessage(
      (m) => m.type === "input_ack" && m.action === "mouse_click",
    );
    expect(rejectedAck.ok).toBe(false);

    // User acquires control -> gateway receives Redis lease_updated (leaseVersion 2)
    const acq = await apiJson<{
      controlOwner: string;
      leaseVersion: number;
    }>(`/browser-sessions/${sessionId}/control/acquire`, {
      method: "POST",
      token: userAToken,
    });
    expect(acq.status).toBe(200);
    expect(acq.data.leaseVersion).toBe(2);

    const leaseUp = await viewer.waitForMessage(
      (m) => m.type === "lease_updated" && m.leaseVersion === 2,
    );
    expect(leaseUp.controlOwner).toBe("user");

    // Stale leaseVersion rejected
    viewer.send({ type: "mouse_click", leaseVersion: 1, x: 80, y: 50 });
    const staleAck = await viewer.waitForMessage(
      (m) => m.type === "input_ack" && m.leaseVersion === 2 && m.ok === false,
    );
    expect(staleAck.ok).toBe(false);

    // Valid click with leaseVersion 2 updates DOM
    viewer.send({ type: "mouse_click", leaseVersion: 2, x: 80, y: 50 });
    const okAck = await viewer.waitForMessage(
      (m) => m.type === "input_ack" && m.ok === true,
    );
    expect(okAck.ok).toBe(true);

    const tree = await apiJson<{ result?: { tree?: string } }>(
      `/browser-sessions/${sessionId}/commands`,
      {
        method: "POST",
        token: userAToken,
        body: {
          actor: "user",
          action: "get_accessibility_tree",
          payload: {},
          leaseVersion: 2,
        },
      },
    );
    expect(String(tree.data.result?.tree ?? "")).toContain("Clicked:1");

    // Return control -> leaseVersion 3, agent owns control, reinspected true
    const rel = await apiJson<{
      controlOwner: string;
      leaseVersion: number;
      reinspected?: boolean;
    }>(`/browser-sessions/${sessionId}/control/release`, {
      method: "POST",
      token: userAToken,
    });
    expect(rel.status).toBe(200);
    expect(rel.data.controlOwner).toBe("agent");
    expect(rel.data.leaseVersion).toBe(3);
    expect(rel.data.reinspected).toBe(true);

    await viewer.waitForMessage(
      (m) => m.type === "lease_updated" && m.leaseVersion === 3,
    );

    // User input immediately rejected after control returned
    viewer.send({ type: "mouse_click", leaseVersion: 3, x: 80, y: 50 });
    const postReleaseAck = await viewer.waitForMessage(
      (m) => m.type === "input_ack" && m.leaseVersion === 3 && m.ok === false,
    );
    expect(postReleaseAck.ok).toBe(false);

    // Disconnect viewer -> browser session stays active
    viewer.close();
    await viewer.closed;
    await new Promise((r) => setTimeout(r, 200));

    const stillAlive = await apiJson<{ status: string }>(
      `/browser-sessions/${sessionId}`,
      { token: userAToken },
    );
    expect(stillAlive.data.status).toBe("active");

    await apiJson(`/browser-sessions/${sessionId}/close`, {
      method: "POST",
      token: userAToken,
    });
    await apiJson(`/browser-sessions/${s2.data.id}/close`, {
      method: "POST",
      token: userAToken,
    });
  }, 40_000);
});
