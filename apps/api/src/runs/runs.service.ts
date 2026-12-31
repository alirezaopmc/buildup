import {
  type AgentRunDetail,
  type AgentRunStatus,
  redactRecord,
  type ToolExecution,
  type ToolExecutionStatus,
  type ToolSource,
} from "@buildup/shared";
import { Injectable, NotFoundException } from "@nestjs/common";
import { and, asc, eq } from "drizzle-orm";

import { DbService } from "../db/db.service.js";
import {
  type AgentRunRow,
  agentRuns,
  conversations,
  type ToolExecutionRow,
  toolExecutions,
} from "../db/schema.js";
import { EventsService } from "../events/events.service.js";
import { QueueService } from "../queue/queue.service.js";

function toToolExecution(row: ToolExecutionRow): ToolExecution {
  return {
    id: row.id,
    runId: row.runId,
    toolName: row.toolName,
    toolSource: row.toolSource as ToolSource,
    idempotencyKey: row.idempotencyKey,
    input: row.input ? redactRecord(row.input) : null,
    output: row.output ? redactRecord(row.output) : null,
    status: row.status as ToolExecutionStatus,
    startedAt: row.startedAt ? row.startedAt.toISOString() : null,
    completedAt: row.completedAt ? row.completedAt.toISOString() : null,
    error: row.error ? redactRecord(row.error) : null,
    createdAt: row.createdAt.toISOString(),
  };
}

function toRunDetail(
  row: AgentRunRow,
  tools: ToolExecutionRow[],
): AgentRunDetail {
  return {
    id: row.id,
    conversationId: row.conversationId,
    userId: row.userId,
    graphThreadId: row.graphThreadId,
    status: row.status as AgentRunStatus,
    options: row.options ?? null,
    startedAt: row.startedAt ? row.startedAt.toISOString() : null,
    completedAt: row.completedAt ? row.completedAt.toISOString() : null,
    cancelRequestedAt: row.cancelRequestedAt
      ? row.cancelRequestedAt.toISOString()
      : null,
    error: row.error ? redactRecord(row.error) : null,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
    toolExecutions: tools.map(toToolExecution),
  };
}

@Injectable()
export class RunsService {
  constructor(
    private readonly dbService: DbService,
    private readonly eventsService: EventsService,
    private readonly queueService: QueueService,
  ) {}

  async assertOwnedRun(userId: string, runId: string): Promise<AgentRunRow> {
    const [run] = await this.dbService.db
      .select()
      .from(agentRuns)
      .where(and(eq(agentRuns.id, runId), eq(agentRuns.userId, userId)))
      .limit(1);

    if (!run) {
      throw new NotFoundException("Run not found");
    }
    return run;
  }

  async getRunDetail(userId: string, runId: string): Promise<AgentRunDetail> {
    const run = await this.assertOwnedRun(userId, runId);
    const tools = await this.dbService.db
      .select()
      .from(toolExecutions)
      .where(eq(toolExecutions.runId, run.id))
      .orderBy(asc(toolExecutions.createdAt));

    return toRunDetail(run, tools);
  }

  async cancelRun(
    userId: string,
    runId: string,
  ): Promise<{ runId: string; status: AgentRunStatus; cancelRequested: true }> {
    const existing = await this.assertOwnedRun(userId, runId);

    if (
      existing.status === "completed" ||
      existing.status === "failed" ||
      existing.status === "cancelled"
    ) {
      return {
        runId: existing.id,
        status: existing.status as AgentRunStatus,
        cancelRequested: true,
      };
    }

    const now = new Date();

    if (existing.status === "queued") {
      const [cancelled] = await this.dbService.db.transaction(async (tx) => {
        const rows = await tx
          .update(agentRuns)
          .set({
            status: "cancelled",
            cancelRequestedAt: now,
            completedAt: now,
            leaseOwner: null,
            leaseExpiresAt: null,
            updatedAt: now,
          })
          .where(and(eq(agentRuns.id, runId), eq(agentRuns.status, "queued")))
          .returning();

        if (rows[0]) {
          await tx
            .update(conversations)
            .set({ activeRunId: null, updatedAt: now })
            .where(
              and(
                eq(conversations.id, existing.conversationId),
                eq(conversations.activeRunId, runId),
              ),
            );
        }
        return rows;
      });

      if (cancelled) {
        await this.eventsService.appendEvent({
          conversationId: existing.conversationId,
          runId: existing.id,
          eventType: "run.failed",
          payload: { reason: "cancelled", message: "Run cancelled by user" },
        });
        return {
          runId: cancelled.id,
          status: "cancelled",
          cancelRequested: true,
        };
      }
    }

    await this.dbService.db
      .update(agentRuns)
      .set({ cancelRequestedAt: now, updatedAt: now })
      .where(eq(agentRuns.id, runId));

    await this.queueService.publishRunCancel(runId);

    const updated = await this.assertOwnedRun(userId, runId);
    return {
      runId: updated.id,
      status: updated.status as AgentRunStatus,
      cancelRequested: true,
    };
  }
}
