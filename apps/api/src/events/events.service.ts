import {
  type AgentEventRecord,
  type AgentEventType,
  redactRecord,
  runEventChannel,
  TERMINAL_AGENT_EVENT_TYPES,
} from "@buildup/shared";
import { Injectable, Logger } from "@nestjs/common";
import { and, asc, eq, gt } from "drizzle-orm";

import { DbService } from "../db/db.service.js";
import { type AgentEventRow, agentEvents } from "../db/schema.js";
import { QueueService } from "../queue/queue.service.js";

function toEventRecord(row: AgentEventRow): AgentEventRecord {
  return {
    id: row.id,
    conversationId: row.conversationId,
    runId: row.runId,
    sequence: row.sequence,
    eventType: row.eventType as AgentEventType,
    payload: row.payload,
    createdAt: row.createdAt.toISOString(),
  };
}

export interface AppendEventInput {
  conversationId: string;
  runId: string;
  eventType: AgentEventType;
  payload: Record<string, unknown>;
}

@Injectable()
export class EventsService {
  private readonly logger = new Logger(EventsService.name);

  constructor(
    private readonly dbService: DbService,
    private readonly queueService: QueueService,
  ) {}

  async appendEvent(input: AppendEventInput): Promise<AgentEventRecord> {
    const safePayload = redactRecord(input.payload);
    const client = await this.dbService.pool.connect();
    let inserted: AgentEventRecord;

    try {
      await client.query("BEGIN");
      await client.query("SELECT pg_advisory_xact_lock(hashtext($1))", [
        input.runId,
      ]);

      const nextSeqRes = await client.query<{ next_seq: number }>(
        "SELECT COALESCE(MAX(sequence), 0) + 1 AS next_seq FROM agent_events WHERE run_id = $1",
        [input.runId],
      );
      const nextSequence = Number(nextSeqRes.rows[0]?.next_seq ?? 1);

      const insertRes = await client.query<{
        id: string;
        conversation_id: string;
        run_id: string;
        sequence: number;
        event_type: string;
        payload: Record<string, unknown>;
        created_at: Date;
      }>(
        `
          INSERT INTO agent_events (conversation_id, run_id, sequence, event_type, payload)
          VALUES ($1, $2, $3, $4, $5::jsonb)
          RETURNING id, conversation_id, run_id, sequence, event_type, payload, created_at
        `,
        [
          input.conversationId,
          input.runId,
          nextSequence,
          input.eventType,
          JSON.stringify(safePayload),
        ],
      );

      await client.query("COMMIT");

      const row = insertRes.rows[0];
      if (!row) {
        throw new Error("Failed to insert agent event");
      }

      inserted = {
        id: row.id,
        conversationId: row.conversation_id,
        runId: row.run_id,
        sequence: row.sequence,
        eventType: row.event_type as AgentEventType,
        payload: row.payload,
        createdAt:
          row.created_at instanceof Date
            ? row.created_at.toISOString()
            : String(row.created_at),
      };
    } catch (err) {
      await client.query("ROLLBACK").catch(() => undefined);
      throw err;
    } finally {
      client.release();
    }

    await this.queueService.publishRunEvent(input.runId, inserted);
    return inserted;
  }

  async listEventsAfter(
    runId: string,
    afterSequence = 0,
  ): Promise<AgentEventRecord[]> {
    const rows = await this.dbService.db
      .select()
      .from(agentEvents)
      .where(
        and(
          eq(agentEvents.runId, runId),
          gt(agentEvents.sequence, afterSequence),
        ),
      )
      .orderBy(asc(agentEvents.sequence));

    return rows.map(toEventRecord);
  }

  /**
   * Race-free replay + live subscription:
   * 1. Subscribe to Redis Pub/Sub first and buffer incoming events.
   * 2. Query PostgreSQL for durable events with sequence > afterSequence.
   * 3. Flush replayed events, then buffered events, deduplicating by sequence.
   */
  async subscribeRunEvents(
    runId: string,
    afterSequence: number,
    onEvent: (event: AgentEventRecord) => void,
    onDone: () => void,
    signal: AbortSignal,
  ): Promise<() => void> {
    const channel = runEventChannel(runId);
    const subscriber = this.queueService.createSubscriber();
    let closed = false;
    let replaying = true;
    let lastSequence = afterSequence;
    const buffer: AgentEventRecord[] = [];

    const cleanup = () => {
      if (closed) {
        return;
      }
      closed = true;
      void subscriber.unsubscribe(channel).catch(() => undefined);
      subscriber.disconnect();
    };

    const emit = (event: AgentEventRecord) => {
      if (closed || event.sequence <= lastSequence) {
        return;
      }
      lastSequence = event.sequence;
      onEvent(event);
      if (TERMINAL_AGENT_EVENT_TYPES.has(event.eventType)) {
        cleanup();
        onDone();
      }
    };

    signal.addEventListener("abort", cleanup, { once: true });

    subscriber.on("message", (msgChannel: string, raw: string) => {
      if (closed || msgChannel !== channel) {
        return;
      }
      try {
        const parsed = JSON.parse(raw) as AgentEventRecord;
        if (replaying) {
          buffer.push(parsed);
        } else {
          emit(parsed);
        }
      } catch (err) {
        this.logger.warn(
          `Invalid event JSON on ${channel}: ${err instanceof Error ? err.message : String(err)}`,
        );
      }
    });

    await subscriber.subscribe(channel);

    if (closed) {
      return cleanup;
    }

    const replayed = await this.listEventsAfter(runId, afterSequence);
    for (const event of replayed) {
      emit(event);
    }

    replaying = false;
    buffer.sort((a, b) => a.sequence - b.sequence);
    for (const event of buffer) {
      emit(event);
    }

    return cleanup;
  }
}
