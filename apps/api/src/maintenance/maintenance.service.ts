import { Injectable, OnModuleDestroy, OnModuleInit } from "@nestjs/common";
import { and, eq, inArray, isNull, lte, ne, or, sql } from "drizzle-orm";

import {
  type ReconcileWorkersResponse,
  SessionManagerService,
} from "../browser-sessions/session-manager.service.js";
import { logStructured } from "../common/observability/structured-logger.js";
import { AppConfigService } from "../config/config.module.js";
import { DbService } from "../db/db.service.js";
import {
  agentInterrupts,
  agentRuns,
  browserControlLeases,
  browserSessions,
  conversations,
  toolExecutions,
} from "../db/schema.js";
import { EventsService } from "../events/events.service.js";

const ABANDONED_RUN_ERROR = {
  code: "lease_expired",
  message: "Run lease expired and was swept by maintenance",
};

const RUN_TIMEOUT_ERROR = {
  code: "RUN_TIMEOUT",
  message: "The request timed out. Please retry.",
};

export interface MaintenanceSweepResult {
  workers: ReconcileWorkersResponse;
  closedExpiredBrowserSessions: number;
  expiredInterrupts: number;
  failedAbandonedRuns: number;
}

@Injectable()
export class MaintenanceService implements OnModuleInit, OnModuleDestroy {
  private timer: NodeJS.Timeout | null = null;
  private isSweeping = false;

  constructor(
    private readonly dbService: DbService,
    private readonly configService: AppConfigService,
    private readonly sessionManagerService: SessionManagerService,
    private readonly eventsService: EventsService,
  ) {}

  onModuleInit(): void {
    if (this.configService.maintenanceDisabled) {
      return;
    }
    this.timer = setInterval(() => {
      void this.runSweep().catch(() => {
        /* logged by runSweep */
      });
    }, this.configService.maintenanceIntervalMs);
    this.timer.unref?.();
  }

  onModuleDestroy(): void {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }

  async runSweep(): Promise<MaintenanceSweepResult> {
    if (this.isSweeping) {
      return {
        workers: {
          offlineWorkers: [],
          recoveredSessions: [],
          erroredSessions: [],
        },
        closedExpiredBrowserSessions: 0,
        expiredInterrupts: 0,
        failedAbandonedRuns: 0,
      };
    }

    this.isSweeping = true;
    try {
      const workers = await this.sessionManagerService.reconcileStaleWorkers();
      const now = new Date();

      const expiredSessions = await this.dbService.db.transaction(
        async (tx) => {
          const rows = await tx
            .update(browserSessions)
            .set({
              status: "closed",
              controlOwner: "none",
              updatedAt: now,
            })
            .where(
              and(
                lte(browserSessions.expiresAt, now),
                ne(browserSessions.status, "closed"),
              ),
            )
            .returning({ id: browserSessions.id });

          if (rows.length > 0) {
            await tx
              .update(browserControlLeases)
              .set({
                owner: "none",
                updatedAt: now,
              })
              .where(
                inArray(
                  browserControlLeases.sessionId,
                  rows.map((r) => r.id),
                ),
              );
          }

          return rows;
        },
      );

      const expiredInterruptRows = await this.dbService.db
        .update(agentInterrupts)
        .set({
          status: "expired",
          updatedAt: now,
        })
        .where(
          and(
            inArray(agentInterrupts.status, ["pending", "validating"]),
            lte(agentInterrupts.expiresAt, now),
          ),
        )
        .returning({ id: agentInterrupts.id });

      const abandonedRuns = await this.dbService.db.transaction(async (tx) => {
        const rows = await tx
          .update(agentRuns)
          .set({
            status: sql<string>`CASE WHEN ${agentRuns.cancelRequestedAt} IS NOT NULL THEN 'cancelled' ELSE 'failed' END`,
            completedAt: now,
            leaseOwner: null,
            leaseExpiresAt: null,
            error: sql<Record<string, unknown> | null>`CASE
                WHEN ${agentRuns.cancelRequestedAt} IS NOT NULL THEN ${agentRuns.error}
                WHEN ${agentRuns.status} IN ('running', 'resuming') THEN ${JSON.stringify(ABANDONED_RUN_ERROR)}::jsonb
                ELSE ${JSON.stringify(RUN_TIMEOUT_ERROR)}::jsonb END`,
            updatedAt: now,
          })
          .where(
            or(
              and(
                inArray(agentRuns.status, ["running", "resuming"]),
                or(
                  sql`${agentRuns.leaseExpiresAt} < NOW() - INTERVAL '1 minute'`,
                  and(
                    isNull(agentRuns.leaseExpiresAt),
                    sql`${agentRuns.updatedAt} < NOW() - INTERVAL '1 minute'`,
                  ),
                ),
              ),
              and(
                inArray(agentRuns.status, ["queued", "waiting_for_browser"]),
                sql`${agentRuns.updatedAt} < NOW() - INTERVAL '2 minutes'`,
              ),
              and(
                inArray(agentRuns.status, [
                  "waiting_for_user",
                  "waiting_for_approval",
                ]),
                sql`NOT EXISTS (SELECT 1 FROM agent_interrupts i WHERE i.run_id = ${agentRuns.id} AND i.status IN ('pending','validating'))`,
              ),
            ),
          )
          .returning({
            id: agentRuns.id,
            conversationId: agentRuns.conversationId,
            status: agentRuns.status,
            error: agentRuns.error,
          });

        const swept: Array<{
          id: string;
          conversationId: string;
          status: string;
          error: Record<string, unknown> | null;
          cancelledInterrupts: Array<{ id: string; type: string }>;
        }> = [];

        for (const run of rows) {
          const isCancelled = run.status === "cancelled";
          await tx
            .update(toolExecutions)
            .set({
              status: isCancelled ? "cancelled" : "failed",
              error: isCancelled
                ? { code: "cancelled", message: "Run cancelled" }
                : run.error,
              completedAt: now,
            })
            .where(
              and(
                eq(toolExecutions.runId, run.id),
                inArray(toolExecutions.status, ["pending", "running"]),
              ),
            );

          const cancelledInterrupts = await tx
            .update(agentInterrupts)
            .set({
              status: "cancelled",
              updatedAt: now,
            })
            .where(
              and(
                eq(agentInterrupts.runId, run.id),
                inArray(agentInterrupts.status, ["pending", "validating"]),
              ),
            )
            .returning({
              id: agentInterrupts.id,
              type: agentInterrupts.type,
            });

          await tx
            .update(conversations)
            .set({
              activeRunId: null,
              updatedAt: now,
            })
            .where(
              and(
                eq(conversations.id, run.conversationId),
                eq(conversations.activeRunId, run.id),
              ),
            );

          swept.push({
            id: run.id,
            conversationId: run.conversationId,
            status: run.status,
            error: run.error,
            cancelledInterrupts,
          });
        }

        return swept;
      });

      for (const run of abandonedRuns) {
        try {
          for (const interrupt of run.cancelledInterrupts) {
            await this.eventsService.appendEvent({
              conversationId: run.conversationId,
              runId: run.id,
              eventType: "interrupt.cancelled",
              payload: {
                interruptId: interrupt.id,
                type: interrupt.type,
              },
            });
          }

          if (run.status === "cancelled") {
            await this.eventsService.appendEvent({
              conversationId: run.conversationId,
              runId: run.id,
              eventType: "run.failed",
              payload: { reason: "cancelled", message: "Run cancelled" },
            });
          } else {
            await this.eventsService.appendEvent({
              conversationId: run.conversationId,
              runId: run.id,
              eventType: "run.failed",
              payload: {
                reason: "error",
                ...run.error,
              },
            });
          }
        } catch (err) {
          logStructured("warn", "maintenance.sweep.emit_failed", {
            runId: run.id,
            error: err instanceof Error ? err.message : String(err),
          });
        }
      }

      const result: MaintenanceSweepResult = {
        workers,
        closedExpiredBrowserSessions: expiredSessions.length,
        expiredInterrupts: expiredInterruptRows.length,
        failedAbandonedRuns: abandonedRuns.length,
      };

      const hasWork =
        workers.offlineWorkers.length > 0 ||
        workers.recoveredSessions.length > 0 ||
        workers.erroredSessions.length > 0 ||
        result.closedExpiredBrowserSessions > 0 ||
        result.expiredInterrupts > 0 ||
        result.failedAbandonedRuns > 0;

      if (hasWork) {
        logStructured("info", "maintenance.sweep.completed", {
          offlineWorkers: workers.offlineWorkers.length,
          recoveredSessions: workers.recoveredSessions.length,
          erroredSessions: workers.erroredSessions.length,
          closedExpiredBrowserSessions: result.closedExpiredBrowserSessions,
          expiredInterrupts: result.expiredInterrupts,
          failedAbandonedRuns: result.failedAbandonedRuns,
        });
      }

      return result;
    } catch (err) {
      logStructured("error", "maintenance.sweep.failed", {
        error: err instanceof Error ? err.message : String(err),
      });
      throw err;
    } finally {
      this.isSweeping = false;
    }
  }
}
