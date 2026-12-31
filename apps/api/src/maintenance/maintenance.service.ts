import { Injectable, OnModuleDestroy, OnModuleInit } from "@nestjs/common";
import { and, eq, inArray, lte, ne, sql } from "drizzle-orm";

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
} from "../db/schema.js";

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
  ) {}

  onModuleInit(): void {
    if (this.configService.maintenanceDisabled) {
      return;
    }
    this.timer = setInterval(() => {
      void this.runSweep();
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
            eq(agentInterrupts.status, "pending"),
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
            error: {
              code: "lease_expired",
              message: "Run lease expired and was swept by maintenance",
            },
            updatedAt: now,
          })
          .where(
            and(
              inArray(agentRuns.status, ["running", "resuming"]),
              sql`${agentRuns.leaseExpiresAt} < NOW() - INTERVAL '5 minutes'`,
            ),
          )
          .returning({
            id: agentRuns.id,
            conversationId: agentRuns.conversationId,
          });

        for (const run of rows) {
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
