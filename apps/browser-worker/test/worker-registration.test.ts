import { describe, expect, it } from "bun:test";

import { WorkerRegistrationClient } from "../src/runtime/worker-registration.js";

function noopLogger() {
  return {
    log: () => {},
    warn: () => {},
  };
}

describe("WorkerRegistrationClient", () => {
  it("retries registration on online heartbeat when initial register fails", async () => {
    const calls: string[] = [];
    let attempt = 0;

    const client = new WorkerRegistrationClient({
      apiInternalUrl: "http://127.0.0.1:10076/api",
      internalWorkerSecret: "test-secret",
      workerId: "bw-test-retry",
      hostname: "localhost",
      advertiseUrl: "http://127.0.0.1:10078",
      maxSessions: 4,
      getActiveSessions: () => 0,
      logger: noopLogger(),
      fetchImpl: (async (url: string | URL | Request) => {
        const target = String(url);
        calls.push(target);
        attempt += 1;
        if (attempt === 1) {
          throw new Error("ECONNREFUSED");
        }
        return new Response("{}", { status: 200 });
      }) as typeof fetch,
    });

    expect(await client.register()).toBe(false);
    expect(client.isRegistered).toBe(false);

    // Non-online heartbeat while unregistered should not attempt network calls.
    expect(await client.heartbeat("draining")).toBe(false);
    expect(calls).toHaveLength(1);

    // Next online heartbeat retries registration and succeeds.
    expect(await client.heartbeat("online")).toBe(true);
    expect(client.isRegistered).toBe(true);
    expect(calls).toEqual([
      "http://127.0.0.1:10076/api/internal/browser-workers/register",
      "http://127.0.0.1:10076/api/internal/browser-workers/register",
    ]);

    // Subsequent online heartbeat hits the heartbeat endpoint.
    expect(await client.heartbeat("online")).toBe(true);
    expect(calls[2]).toBe(
      "http://127.0.0.1:10076/api/internal/browser-workers/bw-test-retry/heartbeat",
    );
  });

  it("re-registers immediately when an online heartbeat returns 404", async () => {
    const calls: string[] = [];
    let heartbeatCount = 0;

    const client = new WorkerRegistrationClient({
      apiInternalUrl: "http://127.0.0.1:10076/api/",
      internalWorkerSecret: "test-secret",
      workerId: "bw-test-404",
      hostname: "localhost",
      advertiseUrl: "http://127.0.0.1:10078",
      maxSessions: 4,
      getActiveSessions: () => 2,
      logger: noopLogger(),
      fetchImpl: (async (url: string | URL | Request) => {
        const target = String(url);
        calls.push(target);
        if (target.endsWith("/heartbeat")) {
          heartbeatCount += 1;
          if (heartbeatCount === 1) {
            return new Response('{"message":"Not found"}', { status: 404 });
          }
        }
        return new Response("{}", { status: 200 });
      }) as typeof fetch,
    });

    expect(await client.register()).toBe(true);
    expect(client.isRegistered).toBe(true);

    // First heartbeat 404s and triggers immediate re-registration.
    expect(await client.heartbeat("online")).toBe(true);
    expect(client.isRegistered).toBe(true);
    expect(calls).toEqual([
      "http://127.0.0.1:10076/api/internal/browser-workers/register",
      "http://127.0.0.1:10076/api/internal/browser-workers/bw-test-404/heartbeat",
      "http://127.0.0.1:10076/api/internal/browser-workers/register",
    ]);

    // Next offline heartbeat marks the worker unregistered without re-registering.
    expect(await client.heartbeat("offline")).toBe(true);
    expect(client.isRegistered).toBe(false);
  });
});
