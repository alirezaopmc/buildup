import { afterAll, describe, expect, it } from "bun:test";
import { randomUUID } from "node:crypto";
import { drizzle } from "drizzle-orm/node-postgres";
import pg from "pg";
import "reflect-metadata";

import type { DbService } from "../src/db/db.service.js";
import * as schema from "../src/db/schema.js";
import type { EventsService } from "../src/events/events.service.js";
import type { QueueService } from "../src/queue/queue.service.js";
import { RunsService } from "../src/runs/runs.service.js";

const DATABASE_URL =
  process.env.DATABASE_URL ??
  "postgresql://buildup:buildup@127.0.0.1:5432/buildup";

const pool = new pg.Pool({ connectionString: DATABASE_URL });
const db = drizzle(pool, { schema });

afterAll(async () => {
  await pool.end();
});

async function createFixture(options: {
  status: string;
  leaseOwner?: string | null;
  leaseExpiresAt?: Date | null;
  withPendingInterrupt?: boolean;
}) {
  const userId = randomUUID();
  const conversationId = randomUUID();
  const runId = randomUUID();
  const interruptId = options.withPendingInterrupt ? randomUUID() : null;

  await db.insert(schema.users).values({
    id: userId,
    username: `cancel-${userId.slice(0, 8)}`,
    email: `cancel-test-${userId}@example.com`,
    displayName: "Cancel Test",
    passwordHash: "hash",
  });
  await db.insert(schema.conversations).values({
    id: conversationId,
    userId,
    title: "Cancel test",
    activeRunId: runId,
  });
  await db.insert(schema.agentRuns).values({
    id: runId,
    conversationId,
    userId,
    graphThreadId: `thread-${runId}`,
    status: options.status,
    leaseOwner: options.leaseOwner ?? null,
    leaseExpiresAt: options.leaseExpiresAt ?? null,
  });
  if (interruptId) {
    await db.insert(schema.agentInterrupts).values({
      id: interruptId,
      runId,
      conversationId,
      userId,
      idempotencyKey: `idem-${interruptId}`,
      type: "credential",
      status: "pending",
      title: "Login",
      inputSchema: { fields: [] },
      expiresAt: new Date(Date.now() + 60_000),
    });
  }

  return {
    userId,
    conversationId,
    runId,
    interruptId,
    cleanup: async () => {
      await pool.query("DELETE FROM users WHERE id = $1", [userId]);
    },
  };
}

function createService() {
  const events: Array<{ eventType: string; payload: Record<string, unknown> }> =
    [];
  const publishedCancels: string[] = [];

  const service = new RunsService(
    { db, pool } as unknown as DbService,
    {
      appendEvent: async (input: {
        eventType: string;
        payload: Record<string, unknown>;
      }) => {
        events.push({ eventType: input.eventType, payload: input.payload });
      },
    } as unknown as EventsService,
    {
      publishRunCancel: async (runId: string) => {
        publishedCancels.push(runId);
      },
    } as unknown as QueueService,
  );

  return { service, events, publishedCancels };
}

describe("RunsService.cancelRun", () => {
  it("immediately cancels waiting_for_user runs and their pending interrupts", async () => {
    const fixture = await createFixture({
      status: "waiting_for_user",
      withPendingInterrupt: true,
    });
    try {
      const { service, events, publishedCancels } = createService();
      const res = await service.cancelRun(fixture.userId, fixture.runId);
      expect(res.status).toBe("cancelled");
      expect(res.cancelRequested).toBe(true);
      expect(publishedCancels).toEqual([fixture.runId]);
      expect(events.map((e) => e.eventType)).toEqual([
        "interrupt.cancelled",
        "run.failed",
      ]);
      expect(events[1]?.payload.reason).toBe("cancelled");

      const convRes = await pool.query<{ active_run_id: string | null }>(
        "SELECT active_run_id FROM conversations WHERE id = $1",
        [fixture.conversationId],
      );
      expect(convRes.rows[0]?.active_run_id).toBeNull();

      const intRes = await pool.query<{ status: string }>(
        "SELECT status FROM agent_interrupts WHERE id = $1",
        [fixture.interruptId],
      );
      expect(intRes.rows[0]?.status).toBe("cancelled");
    } finally {
      await fixture.cleanup();
    }
  });

  it("immediately cancels unleased resuming runs", async () => {
    const fixture = await createFixture({ status: "resuming" });
    try {
      const { service, events } = createService();
      const res = await service.cancelRun(fixture.userId, fixture.runId);
      expect(res.status).toBe("cancelled");
      expect(events.map((e) => e.eventType)).toEqual(["run.failed"]);
      expect(events[0]?.payload.reason).toBe("cancelled");
    } finally {
      await fixture.cleanup();
    }
  });

  it("releases an actively leased run immediately, even if the worker never acknowledges", async () => {
    const fixture = await createFixture({
      status: "running",
      leaseOwner: "worker-1",
      leaseExpiresAt: new Date(Date.now() + 60_000),
    });
    try {
      const { service, events, publishedCancels } = createService();
      const res = await service.cancelRun(fixture.userId, fixture.runId);
      expect(res.status).toBe("cancelled");
      expect(res.cancelRequested).toBe(true);
      expect(publishedCancels).toEqual([fixture.runId]);
      expect(events.map((e) => e.eventType)).toEqual(["run.failed"]);
      expect(
        (await service.cancelRun(fixture.userId, fixture.runId)).status,
      ).toBe("cancelled");
      expect(events.length).toBe(1);
      expect(publishedCancels).toEqual([fixture.runId]);

      const runRes = await pool.query<{
        status: string;
        cancel_requested_at: Date | null;
      }>("SELECT status, cancel_requested_at FROM agent_runs WHERE id = $1", [
        fixture.runId,
      ]);
      expect(runRes.rows[0]?.status).toBe("cancelled");
      expect(runRes.rows[0]?.cancel_requested_at).not.toBeNull();
    } finally {
      await fixture.cleanup();
    }
  });

  it("immediately cancels expired-lease running runs and closes orphaned tool executions", async () => {
    const fixture = await createFixture({
      status: "running",
      leaseOwner: "dead-worker",
      leaseExpiresAt: new Date(Date.now() - 10_000),
    });
    try {
      await db.insert(schema.toolExecutions).values({
        runId: fixture.runId,
        toolName: "browser.click",
        toolSource: "browser",
        idempotencyKey: `idem-${randomUUID()}`,
        status: "running",
        startedAt: new Date(),
      });

      const { service, events } = createService();
      const res = await service.cancelRun(fixture.userId, fixture.runId);
      expect(res.status).toBe("cancelled");
      expect(events.map((e) => e.eventType)).toEqual(["run.failed"]);
      expect(events[0]?.payload.reason).toBe("cancelled");

      const convRes = await pool.query<{ active_run_id: string | null }>(
        "SELECT active_run_id FROM conversations WHERE id = $1",
        [fixture.conversationId],
      );
      expect(convRes.rows[0]?.active_run_id).toBeNull();

      const toolRes = await pool.query<{ status: string }>(
        "SELECT status FROM tool_executions WHERE run_id = $1",
        [fixture.runId],
      );
      expect(toolRes.rows[0]?.status).toBe("cancelled");
    } finally {
      await fixture.cleanup();
    }
  });
});
