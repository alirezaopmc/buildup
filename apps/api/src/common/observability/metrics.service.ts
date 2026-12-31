import { Injectable } from "@nestjs/common";
import { and, count, eq, inArray, notInArray } from "drizzle-orm";

import { DbService } from "../../db/db.service.js";
import {
  agentInterrupts,
  agentRuns,
  browserSessions,
  browserWorkers,
  outboxEvents,
} from "../../db/schema.js";
import { QueueService } from "../../queue/queue.service.js";

const ACTIVE_RUN_STATUSES = [
  "queued",
  "running",
  "waiting_for_user",
  "waiting_for_approval",
  "waiting_for_browser",
  "resuming",
] as const;

export interface ServiceMetricsSnapshot {
  uptimeSeconds: number;
  postgresOk: boolean;
  redisOk: boolean;
  activeRuns: number;
  activeBrowserSessions: number;
  onlineBrowserWorkers: number;
  pendingOutbox: number;
  deadLetterOutbox: number;
  pendingInterrupts: number;
}

@Injectable()
export class MetricsService {
  constructor(
    private readonly dbService: DbService,
    private readonly queueService: QueueService,
  ) {}

  async getMetrics(): Promise<ServiceMetricsSnapshot> {
    const [postgresOk, redisOk] = await Promise.all([
      this.dbService.ping(),
      this.queueService.ping(),
    ]);

    if (!postgresOk) {
      return {
        uptimeSeconds: Math.floor(process.uptime()),
        postgresOk,
        redisOk,
        activeRuns: 0,
        activeBrowserSessions: 0,
        onlineBrowserWorkers: 0,
        pendingOutbox: 0,
        deadLetterOutbox: 0,
        pendingInterrupts: 0,
      };
    }

    const [
      [activeRunsRow],
      [activeSessionsRow],
      [onlineWorkersRow],
      [pendingOutboxRow],
      [deadLetterOutboxRow],
      [pendingInterruptsRow],
    ] = await Promise.all([
      this.dbService.db
        .select({ value: count() })
        .from(agentRuns)
        .where(inArray(agentRuns.status, [...ACTIVE_RUN_STATUSES])),
      this.dbService.db
        .select({ value: count() })
        .from(browserSessions)
        .where(notInArray(browserSessions.status, ["closed", "error"])),
      this.dbService.db
        .select({ value: count() })
        .from(browserWorkers)
        .where(eq(browserWorkers.status, "online")),
      this.dbService.db
        .select({ value: count() })
        .from(outboxEvents)
        .where(eq(outboxEvents.status, "pending")),
      this.dbService.db
        .select({ value: count() })
        .from(outboxEvents)
        .where(eq(outboxEvents.status, "dead_letter")),
      this.dbService.db
        .select({ value: count() })
        .from(agentInterrupts)
        .where(and(eq(agentInterrupts.status, "pending"))),
    ]);

    return {
      uptimeSeconds: Math.floor(process.uptime()),
      postgresOk,
      redisOk,
      activeRuns: Number(activeRunsRow?.value ?? 0),
      activeBrowserSessions: Number(activeSessionsRow?.value ?? 0),
      onlineBrowserWorkers: Number(onlineWorkersRow?.value ?? 0),
      pendingOutbox: Number(pendingOutboxRow?.value ?? 0),
      deadLetterOutbox: Number(deadLetterOutboxRow?.value ?? 0),
      pendingInterrupts: Number(pendingInterruptsRow?.value ?? 0),
    };
  }
}
