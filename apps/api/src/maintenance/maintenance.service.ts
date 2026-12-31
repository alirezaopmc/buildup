import { Injectable, OnModuleDestroy, OnModuleInit } from "@nestjs/common";
import { and, eq, inArray, lte, ne, or, sql } from "drizzle-orm";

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
            status: "failed",
            completedAt: now,
            leaseOwner: null,
            leaseExpiresAt: null,
            error: {
              code: "RUN_TIMEOUT",
              message: "The request timed out. Please retry.",
            },
            updatedAt: now,
          })
          .where(
            or(
              and(
                eq(agentRuns.status, "running"),
                sql`COALESCE(${agentRuns.leaseExpiresAt}, ${agentRuns.updatedAt}) < NOW() - INTERVAL '30 seconds'`,
              ),
              and(
                inArray(agentRuns.status, [
                  "queued",
                  "resuming",
                  "waiting_for_browser",
                ]),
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
          });

        for (const run of rows) {
          await tx
            .update(toolExecutions)
            .set({ status: "failed", completedAt: now })
            .where(
              and(
                eq(toolExecutions.runId, run.id),
                inArray(toolExecutions.status, ["pending", "running"]),
              ),
            );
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
        }

        return rows;
      });

      for (const run of abandonedRuns) {
        await this.eventsService.appendEvent({
          conversationId: run.conversationId,
          runId: run.id,
          eventType: "run.failed",
          payload: {
            reason: "error",
            code: "RUN_TIMEOUT",
            message: "The request timed out. Please retry.",
          },
        });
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
