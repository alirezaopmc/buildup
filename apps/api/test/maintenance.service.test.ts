import { afterAll, describe, expect, it } from "bun:test";
import { randomUUID } from "node:crypto";
import { drizzle } from "drizzle-orm/node-postgres";
import pg from "pg";
import "reflect-metadata";

import type { SessionManagerService } from "../src/browser-sessions/session-manager.service.js";
import type { AppConfigService } from "../src/config/config.module.js";
import type { DbService } from "../src/db/db.service.js";
import * as schema from "../src/db/schema.js";
import type { EventsService } from "../src/events/events.service.js";
import { MaintenanceService } from "../src/maintenance/maintenance.service.js";

const DATABASE_URL =
  process.env.DATABASE_URL ??
  "postgresql://buildup:buildup@127.0.0.1:5432/buildup";

const pool = new pg.Pool({ connectionString: DATABASE_URL });
const db = drizzle(pool, { schema });

afterAll(async () => {
  await pool.end();
});

describe("MaintenanceService.runSweep", () => {
  it("sweeps expired running runs, clears leases, closes orphaned tools, cancels interrupts, and emits run.failed", async () => {
    const userId = randomUUID();
    const failedConvId = randomUUID();
    const failedRunId = randomUUID();
    const cancelledConvId = randomUUID();
    const cancelledRunId = randomUUID();
    const emitted: Array<{
      runId: string;
      eventType: string;
      payload: Record<string, unknown>;
    }> = [];

    await db.insert(schema.users).values({
      id: userId,
      username: `maint-${userId.slice(0, 8)}`,
      email: `maint-test-${userId}@example.com`,
      displayName: "Maint Test",
      passwordHash: "hash",
    });

    try {
      await db.insert(schema.conversations).values([
        {
          id: failedConvId,
          userId,
          title: "Abandoned failed",
          activeRunId: failedRunId,
        },
        {
          id: cancelledConvId,
          userId,
          title: "Abandoned cancelled",
          activeRunId: cancelledRunId,
        },
      ]);

      await db.insert(schema.agentRuns).values([
        {
          id: failedRunId,
          conversationId: failedConvId,
          userId,
          graphThreadId: `conv:${failedConvId}`,
          status: "running",
          leaseOwner: "dead-worker-1",
          leaseExpiresAt: new Date(Date.now() - 2 * 60_000),
        },
        {
          id: cancelledRunId,
          conversationId: cancelledConvId,
          userId,
          graphThreadId: `conv:${cancelledConvId}`,
          status: "running",
          leaseOwner: "dead-worker-2",
          leaseExpiresAt: new Date(Date.now() - 2 * 60_000),
          cancelRequestedAt: new Date(Date.now() - 90_000),
        },
      ]);

      await db.insert(schema.toolExecutions).values([
        {
          runId: failedRunId,
          toolName: "browser.click",
          toolSource: "browser",
          idempotencyKey: `idem-${randomUUID()}`,
          status: "running",
          startedAt: new Date(),
        },
        {
          runId: cancelledRunId,
          toolName: "browser.navigate",
          toolSource: "browser",
          idempotencyKey: `idem-${randomUUID()}`,
          status: "running",
          startedAt: new Date(),
        },
      ]);

      await db.insert(schema.agentInterrupts).values({
        runId: failedRunId,
        conversationId: failedConvId,
        userId,
        idempotencyKey: `int-${randomUUID()}`,
        type: "approval",
        status: "pending",
        title: "Confirm",
        inputSchema: { fields: [] },
        expiresAt: new Date(Date.now() + 60_000),
      });

      const service = new MaintenanceService(
        { db, pool } as unknown as DbService,
        {
          maintenanceDisabled: true,
          maintenanceIntervalMs: 60_000,
        } as unknown as AppConfigService,
        {
          reconcileStaleWorkers: async () => ({
            offlineWorkers: [],
            recoveredSessions: [],
            erroredSessions: [],
          }),
        } as unknown as SessionManagerService,
        {
          appendEvent: async (input: {
            runId: string;
            eventType: string;
            payload: Record<string, unknown>;
          }) => {
            emitted.push(input);
          },
        } as unknown as EventsService,
      );

      const res = await service.runSweep();
      expect(res.failedAbandonedRuns).toBeGreaterThanOrEqual(2);

      const runRows = await pool.query<{
        id: string;
        status: string;
        lease_owner: string | null;
        lease_expires_at: Date | null;
        error: { code?: string } | null;
      }>(
        "SELECT id, status, lease_owner, lease_expires_at, error FROM agent_runs WHERE id = ANY($1::uuid[])",
        [[failedRunId, cancelledRunId]],
      );
      const byId = new Map(runRows.rows.map((r) => [r.id, r]));

      expect(byId.get(failedRunId)?.status).toBe("failed");
      expect(byId.get(failedRunId)?.lease_owner).toBeNull();
      expect(byId.get(failedRunId)?.lease_expires_at).toBeNull();
      expect(byId.get(failedRunId)?.error?.code).toBe("lease_expired");

      expect(byId.get(cancelledRunId)?.status).toBe("cancelled");
      expect(byId.get(cancelledRunId)?.lease_owner).toBeNull();
      expect(byId.get(cancelledRunId)?.lease_expires_at).toBeNull();

      const toolRows = await pool.query<{ run_id: string; status: string }>(
        "SELECT run_id, status FROM tool_executions WHERE run_id = ANY($1::uuid[])",
        [[failedRunId, cancelledRunId]],
      );
      const toolByRun = new Map(toolRows.rows.map((r) => [r.run_id, r.status]));
      expect(toolByRun.get(failedRunId)).toBe("failed");
      expect(toolByRun.get(cancelledRunId)).toBe("cancelled");

      const convRows = await pool.query<{
        id: string;
        active_run_id: string | null;
      }>(
        "SELECT id, active_run_id FROM conversations WHERE id = ANY($1::uuid[])",
        [[failedConvId, cancelledConvId]],
      );
      for (const conv of convRows.rows) {
        expect(conv.active_run_id).toBeNull();
      }

      const intRows = await pool.query<{ status: string }>(
        "SELECT status FROM agent_interrupts WHERE run_id = $1",
        [failedRunId],
      );
      expect(intRows.rows[0]?.status).toBe("cancelled");

      const failedEvents = emitted.filter((e) => e.runId === failedRunId);
      expect(failedEvents.map((e) => e.eventType)).toEqual([
        "interrupt.cancelled",
        "run.failed",
      ]);
      expect(failedEvents[1]?.payload.code).toBe("lease_expired");

      const cancelledEvents = emitted.filter((e) => e.runId === cancelledRunId);
      expect(cancelledEvents.map((e) => e.eventType)).toEqual(["run.failed"]);
      expect(cancelledEvents[0]?.payload.reason).toBe("cancelled");
    } finally {
      await pool.query("DELETE FROM users WHERE id = $1", [userId]);
    }
  });
});
