import {
  AgentRunJobPayloadSchema,
  QUEUE_NAMES,
  redactRecord,
} from "@buildup/shared";
import {
  Injectable,
  Logger,
  OnModuleDestroy,
  OnModuleInit,
} from "@nestjs/common";
import { eq } from "drizzle-orm";

import { AppConfigService } from "../config/config.module.js";
import { DbService, type DrizzleDb } from "../db/db.service.js";
import { outboxEvents } from "../db/schema.js";
import { QueueService } from "../queue/queue.service.js";

type DbExecutor =
  DrizzleDb | Parameters<Parameters<DrizzleDb["transaction"]>[0]>[0];

const MAX_OUTBOX_ATTEMPTS = 5;

export interface OutboxEnqueueInput {
  eventType: string;
  aggregateType: string;
  aggregateId: string;
  payload: Record<string, unknown>;
  availableAt?: Date;
}

interface ClaimedOutboxRow {
  id: string;
  event_type: string;
  aggregate_type: string;
  aggregate_id: string;
  payload: Record<string, unknown>;
  attempts: number;
}

@Injectable()
export class OutboxService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(OutboxService.name);
  private timer: NodeJS.Timeout | null = null;
  private isProcessing = false;

  constructor(
    private readonly dbService: DbService,
    private readonly queueService: QueueService,
    private readonly configService: AppConfigService,
  ) {}

  onModuleInit(): void {
    if (this.configService.outboxDisabled) {
      return;
    }
    this.timer = setInterval(() => {
      void this.processBatch();
    }, this.configService.outboxPollIntervalMs);
    this.timer.unref?.();
  }

  onModuleDestroy(): void {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }

  async enqueue(
    executor: DbExecutor,
    input: OutboxEnqueueInput,
  ): Promise<string> {
    const [inserted] = await executor
      .insert(outboxEvents)
      .values({
        eventType: input.eventType,
        aggregateType: input.aggregateType,
        aggregateId: input.aggregateId,
        payload: redactRecord({
          ...input.payload,
          mock: this.configService.llmMode === "mock",
          queueName: this.configService.agentRunsQueueName,
        }),
        status: "pending",
        attempts: 0,
        availableAt: input.availableAt ?? new Date(),
      })
      .returning({ id: outboxEvents.id });

    if (!inserted) {
      throw new Error("Failed to insert outbox event");
    }
    return inserted.id;
  }

  async processBatch(limit = 20): Promise<number> {
    if (this.isProcessing) {
      return 0;
    }
    this.isProcessing = true;
    let processedCount = 0;

    try {
      const client = await this.dbService.pool.connect();
      let claimed: ClaimedOutboxRow[] = [];

      try {
        await client.query("BEGIN");
        const result = await client.query<ClaimedOutboxRow>(
          `
            WITH next_events AS (
              SELECT id
              FROM outbox_events
              WHERE status IN ('pending', 'failed')
                AND available_at <= NOW()
                AND attempts < $2
                AND COALESCE(payload->>'queueName', $3) = $4
              ORDER BY available_at ASC, created_at ASC
              LIMIT $1
              FOR UPDATE SKIP LOCKED
            )
            UPDATE outbox_events o
            SET status = 'processing',
                attempts = o.attempts + 1
            FROM next_events
            WHERE o.id = next_events.id
            RETURNING o.id, o.event_type, o.aggregate_type, o.aggregate_id, o.payload, o.attempts
          `,
          [
            limit,
            MAX_OUTBOX_ATTEMPTS,
            QUEUE_NAMES.AGENT_RUNS,
            this.configService.agentRunsQueueName,
          ],
        );
        await client.query("COMMIT");
        claimed = result.rows;
      } catch (err) {
        await client.query("ROLLBACK").catch(() => undefined);
        throw err;
      } finally {
        client.release();
      }

      for (const row of claimed) {
        try {
          await this.dispatch(row);
          await this.dbService.db
            .update(outboxEvents)
            .set({ status: "processed", processedAt: new Date() })
            .where(eq(outboxEvents.id, row.id));
          processedCount += 1;
        } catch (err) {
          const isDeadLetter = row.attempts >= MAX_OUTBOX_ATTEMPTS;
          const backoffMs = Math.min(30_000, 1_000 * 2 ** row.attempts);
          this.logger.warn(
            `Outbox dispatch failed for ${row.id} (${row.event_type}, attempt ${row.attempts}): ${err instanceof Error ? err.message : String(err)}`,
          );
          await this.dbService.db
            .update(outboxEvents)
            .set({
              status: isDeadLetter ? "dead_letter" : "failed",
              availableAt: new Date(Date.now() + backoffMs),
            })
            .where(eq(outboxEvents.id, row.id));
        }
      }
    } catch (err) {
      this.logger.error(
        `Outbox polling error: ${err instanceof Error ? err.message : String(err)}`,
      );
    } finally {
      this.isProcessing = false;
    }

    return processedCount;
  }

  private async dispatch(row: ClaimedOutboxRow): Promise<void> {
    if (
      row.event_type === "agent.run.queued" ||
      row.event_type === "agent.run.resume"
    ) {
      const payload = AgentRunJobPayloadSchema.parse(row.payload);
      await this.queueService.enqueueAgentRun(
        payload,
        `${payload.runId}-${row.id}`,
      );
      return;
    }
    throw new Error(`Unsupported outbox event type: ${row.event_type}`);
  }
}
