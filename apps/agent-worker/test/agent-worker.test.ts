import { afterAll, describe, expect, it } from "bun:test";
import { randomUUID } from "node:crypto";
import { redactRecord, toAgUiEnvelope } from "@buildup/shared";
import pg from "pg";
import { z } from "zod";

import { RunRepository } from "../src/db/run-repository.js";
import { WorkerToolRegistry } from "../src/tools/registry.js";

const DATABASE_URL =
  process.env.DATABASE_URL ??
  "postgresql://buildup:buildup@127.0.0.1:5432/buildup";
const REDIS_URL = process.env.REDIS_URL ?? "redis://127.0.0.1:6379";

const pool = new pg.Pool({ connectionString: DATABASE_URL });
const repo = new RunRepository(DATABASE_URL, REDIS_URL);

afterAll(async () => {
  await repo.close();
  await pool.end();
});

async function createTestUserAndRun(): Promise<{
  userId: string;
  conversationId: string;
  runId: string;
  cleanup: () => Promise<void>;
}> {
  const username = `aw_test_${randomUUID().slice(0, 8)}`;
  const uRes = await pool.query<{ id: string }>(
    `INSERT INTO users (username, display_name, password_hash, role, locale)
     VALUES ($1, $1, 'dummy:hash', 'user', 'en') RETURNING id`,
    [username],
  );
  const userId = uRes.rows[0]?.id ?? "";

  const cRes = await pool.query<{ id: string }>(
    `INSERT INTO conversations (user_id, title) VALUES ($1, 'Test') RETURNING id`,
    [userId],
  );
  const conversationId = cRes.rows[0]?.id ?? "";

  const rRes = await pool.query<{ id: string }>(
    `INSERT INTO agent_runs (conversation_id, user_id, graph_thread_id, status)
     VALUES ($1, $2, $3, 'queued') RETURNING id`,
    [conversationId, userId, `conv:${conversationId}`],
  );
  const runId = rRes.rows[0]?.id ?? "";

  return {
    userId,
    conversationId,
    runId,
    cleanup: async () => {
      await pool.query("DELETE FROM users WHERE id = $1", [userId]);
    },
  };
}

describe("Phase 1 agent-worker primitives", () => {
  it("redacts sensitive keys recursively and maps AG-UI envelopes safely", () => {
    const redacted = redactRecord({
      user: "alice",
      password: "super-secret-value",
      nested: {
        otpCode: "123456",
        authorization: "Bearer xyz",
        api_key: "sk-live-secret",
        safeField: "ok",
      },
      items: [{ accessToken: "tok", count: 2 }],
    });

    expect(redacted.user).toBe("alice");
    expect(redacted.password).toBe("[REDACTED]");
    expect((redacted.nested as Record<string, unknown>).otpCode).toBe(
      "[REDACTED]",
    );
    expect((redacted.nested as Record<string, unknown>).authorization).toBe(
      "[REDACTED]",
    );
    expect((redacted.nested as Record<string, unknown>).api_key).toBe(
      "[REDACTED]",
    );
    expect((redacted.nested as Record<string, unknown>).safeField).toBe("ok");
    const items = redacted.items as Array<Record<string, unknown>>;
    expect(items[0]?.accessToken).toBe("[REDACTED]");
    expect(items[0]?.count).toBe(2);

    const env = toAgUiEnvelope({
      id: randomUUID(),
      conversationId: randomUUID(),
      runId: randomUUID(),
      sequence: 3,
      eventType: "tool.completed",
      payload: {
        toolCallId: "tc_1",
        toolName: "workspace.calculate",
        secret: "leak-me",
        result: 42,
      },
      createdAt: new Date().toISOString(),
    });
    expect(env.type).toBe("TOOL_CALL_RESULT");
    expect(env.sequence).toBe(3);
    expect((env.result as Record<string, unknown>).secret).toBe("[REDACTED]");
  });

  it("enforces exclusive run execution leases", async () => {
    const fixture = await createTestUserAndRun();
    try {
      const leaseA = await repo.acquireRunLease(
        fixture.runId,
        "worker-A",
        10_000,
      );
      expect(leaseA).not.toBeNull();
      expect(leaseA?.status).toBe("running");

      const leaseB = await repo.acquireRunLease(
        fixture.runId,
        "worker-B",
        10_000,
      );
      expect(leaseB).toBeNull();

      const renewed = await repo.renewRunLease(
        fixture.runId,
        "worker-A",
        10_000,
      );
      expect(renewed).toBe(true);

      const wrongRenew = await repo.renewRunLease(
        fixture.runId,
        "worker-B",
        10_000,
      );
      expect(wrongRenew).toBe(false);

      await repo.releaseRunLease(fixture.runId, "worker-A");
    } finally {
      await fixture.cleanup();
    }
  });

  it("executes tools idempotently without repeating completed side effects", async () => {
    const fixture = await createTestUserAndRun();
    try {
      const registry = new WorkerToolRegistry(repo);
      let callCount = 0;

      registry.register({
        id: "test.side_effect",
        name: "test.side_effect",
        description: "Test idempotent side effect tool",
        source: "internal",
        tier: "read",
        timeoutMs: 2_000,
        inputSchema: z.object({
          value: z.number(),
          token: z.string().optional(),
        }),
        execute: async (input) => {
          callCount += 1;
          return { doubled: input.value * 2, count: callCount };
        },
      });

      const key = `${fixture.runId}:1:call_idem:test.side_effect`;
      const first = await registry.executeIdempotent({
        runId: fixture.runId,
        userId: fixture.userId,
        toolName: "test.side_effect",
        idempotencyKey: key,
        rawArgs: { value: 21, token: "should-be-redacted" },
        signal: new AbortController().signal,
      });

      const second = await registry.executeIdempotent({
        runId: fixture.runId,
        userId: fixture.userId,
        toolName: "test.side_effect",
        idempotencyKey: key,
        rawArgs: { value: 21, token: "should-be-redacted" },
        signal: new AbortController().signal,
      });

      expect(callCount).toBe(1);
      expect(first.replayed).toBe(false);
      expect(second.replayed).toBe(true);
      expect(second.output).toEqual({ doubled: 42, count: 1 });

      const stored = await pool.query<{ input: Record<string, unknown> }>(
        "SELECT input FROM tool_executions WHERE idempotency_key = $1",
        [key],
      );
      expect(stored.rows[0]?.input.token).toBe("[REDACTED]");
    } finally {
      await fixture.cleanup();
    }
  });
});
