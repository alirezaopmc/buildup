import {
  type AgentEventRecord,
  type AgentEventType,
  DEFAULT_CONVERSATION_TITLES,
  type InterruptInputSchemaSpec,
  type InterruptStatus,
  type InterruptType,
  type MessageContentPart,
  redactRecord,
  runEventChannel,
  type SourceManifestData,
  type ToolSource,
} from "@buildup/shared";
import { Redis } from "ioredis";
import pg from "pg";

const { Pool } = pg;

export interface LeasedRunRow {
  id: string;
  conversation_id: string;
  user_id: string;
  graph_thread_id: string;
  status: string;
  options: Record<string, unknown> | null;
  cancel_requested_at: Date | null;
}

export interface HistoryMessageRow {
  id: string;
  role: "user" | "assistant" | "system" | "tool";
  content: MessageContentPart[];
  created_at: Date;
}

export interface BeginToolResult {
  executionId: string;
  alreadyCompleted: boolean;
  output: Record<string, unknown> | null;
}

export interface UserLlmSettingsRow {
  user_id: string;
  base_url: string;
  api_key_encrypted: string;
  model: string;
}

export interface SourceContextRow {
  id: string;
  name_fa: string;
  name_en: string;
  base_url: string;
  auth_type: string;
  status: string;
  route_count: number;
  capability_count: number;
  manifest_json: SourceManifestData | null;
  has_auth_state?: boolean;
}

export interface PendingInterruptRow {
  id: string;
  run_id: string;
  conversation_id: string;
  user_id: string;
  browser_session_id: string | null;
  type: InterruptType;
  status: InterruptStatus;
  title: string;
}

export class RunRepository {
  readonly pool: pg.Pool;
  private readonly publisher: Redis;

  constructor(databaseUrl: string, redisUrl: string) {
    this.pool = new Pool({
      connectionString: databaseUrl,
      max: 10,
      idleTimeoutMillis: 30_000,
      connectionTimeoutMillis: 5_000,
      statement_timeout: 30_000,
    });
    this.publisher = new Redis(redisUrl, {
      maxRetriesPerRequest: 3,
      commandTimeout: 2000,
      enableReadyCheck: true,
    });
  }

  async getUserLlmSettings(userId: string): Promise<UserLlmSettingsRow | null> {
    const res = await this.pool.query<UserLlmSettingsRow>(
      `
        SELECT user_id, base_url, api_key_encrypted, model
        FROM user_llm_settings
        WHERE user_id = $1
        LIMIT 1
      `,
      [userId],
    );
    return res.rows[0] ?? null;
  }

  async getSourceById(
    userId: string,
    sourceId: string,
  ): Promise<SourceContextRow | null> {
    const res = await this.pool.query<SourceContextRow>(
      `
        SELECT id, name_fa, name_en, base_url, auth_type, status, route_count, capability_count, manifest_json,
               (encrypted_auth_state_ref IS NOT NULL) AS has_auth_state
        FROM sources
        WHERE user_id = $1 AND (id::text = $2 OR slug = LOWER($2))
        LIMIT 1
      `,
      [userId, sourceId],
    );
    return res.rows[0] ?? null;
  }

  async getBrowserSessionCurrentUrl(
    userId: string,
    sessionId: string,
  ): Promise<string | null> {
    const res = await this.pool.query<{ current_url: string | null }>(
      `
        SELECT current_url
        FROM browser_sessions
        WHERE id = $1 AND user_id = $2
        LIMIT 1
      `,
      [sessionId, userId],
    );
    return res.rows[0]?.current_url ?? null;
  }

  async findSourceByUrlOrigin(
    userId: string,
    targetUrl: string,
  ): Promise<SourceContextRow | null> {
    let targetOrigin: string;
    try {
      const parsed = new URL(targetUrl);
      if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
        return null;
      }
      targetOrigin = parsed.origin.toLowerCase();
    } catch {
      return null;
    }

    const res = await this.pool.query<
      SourceContextRow & { has_credentials: boolean }
    >(
      `
        SELECT s.id, s.name_fa, s.name_en, s.base_url, s.auth_type, s.status,
               s.route_count, s.capability_count, s.manifest_json,
               (s.encrypted_auth_state_ref IS NOT NULL) AS has_auth_state,
               (sc.id IS NOT NULL) AS has_credentials
        FROM sources s
        LEFT JOIN source_credentials sc ON sc.source_id = s.id AND sc.user_id = s.user_id
        WHERE s.user_id = $1
        ORDER BY (sc.id IS NOT NULL) DESC, s.updated_at DESC
      `,
      [userId],
    );

    for (const row of res.rows) {
      try {
        const parsed = new URL(row.base_url);
        if (
          (parsed.protocol === "http:" || parsed.protocol === "https:") &&
          parsed.origin.toLowerCase() === targetOrigin
        ) {
          return {
            id: row.id,
            name_fa: row.name_fa,
            name_en: row.name_en,
            base_url: row.base_url,
            auth_type: row.auth_type,
            status: row.status,
            route_count: row.route_count,
            capability_count: row.capability_count,
            manifest_json: row.manifest_json,
            has_auth_state: row.has_auth_state,
          };
        }
      } catch {
        // Skip malformed stored base_url
      }
    }
    return null;
  }

  async getLastConversationSourceId(
    conversationId: string,
  ): Promise<string | null> {
    const res = await this.pool.query<{ source_id: string | null }>(
      `
        SELECT options->>'sourceId' AS source_id
        FROM agent_runs
        WHERE conversation_id = $1
          AND options->>'sourceId' IS NOT NULL
          AND btrim(options->>'sourceId') <> ''
        ORDER BY created_at DESC
        LIMIT 1
      `,
      [conversationId],
    );
    return res.rows[0]?.source_id?.trim() || null;
  }

  async isResuming(runId: string): Promise<boolean> {
    const result = await this.pool.query(
      "SELECT 1 FROM agent_runs WHERE id = $1 AND status = 'resuming' AND cancel_requested_at IS NULL",
      [runId],
    );
    return result.rows.length > 0;
  }

  async acquireRunLease(
    runId: string,
    workerId: string,
    leaseTtlMs: number,
  ): Promise<LeasedRunRow | null> {
    const res = await this.pool.query<LeasedRunRow>(
      `
        UPDATE agent_runs
        SET status = 'running',
            lease_owner = $2,
            lease_expires_at = NOW() + ($3::int * INTERVAL '1 millisecond'),
            started_at = COALESCE(started_at, NOW()),
            updated_at = NOW()
        WHERE id = $1
          AND status IN ('queued', 'resuming')
          AND cancel_requested_at IS NULL
          AND (lease_owner IS NULL OR lease_expires_at < NOW())
        RETURNING id, conversation_id, user_id, graph_thread_id, status, options, cancel_requested_at
      `,
      [runId, workerId, leaseTtlMs],
    );
    return res.rows[0] ?? null;
  }

  async renewRunLease(
    runId: string,
    workerId: string,
    leaseTtlMs: number,
  ): Promise<boolean> {
    const res = await this.pool.query(
      `
        UPDATE agent_runs
        SET lease_expires_at = NOW() + ($3::int * INTERVAL '1 millisecond'),
            updated_at = NOW()
        WHERE id = $1 AND lease_owner = $2 AND cancel_requested_at IS NULL
      `,
      [runId, workerId, leaseTtlMs],
    );
    return (res.rowCount ?? 0) > 0;
  }

  async releaseRunLease(runId: string, workerId: string): Promise<void> {
    await this.pool.query(
      `
        UPDATE agent_runs
        SET lease_owner = NULL,
            lease_expires_at = NULL,
            updated_at = NOW()
        WHERE id = $1 AND lease_owner = $2
      `,
      [runId, workerId],
    );
  }

  async isCancelRequested(runId: string): Promise<boolean> {
    const res = await this.pool.query<{
      cancel_requested_at: Date | null;
      status: string;
    }>("SELECT cancel_requested_at, status FROM agent_runs WHERE id = $1", [
      runId,
    ]);
    const row = res.rows[0];
    if (!row) {
      return true;
    }
    return (
      row.cancel_requested_at !== null ||
      row.status === "cancelled" ||
      row.status === "failed"
    );
  }

  async getConversationTitle(conversationId: string): Promise<string | null> {
    const res = await this.pool.query<{ title: string }>(
      "SELECT title FROM conversations WHERE id = $1 LIMIT 1",
      [conversationId],
    );
    return res.rows[0]?.title ?? null;
  }

  async updateConversationTitleIfDefault(
    conversationId: string,
    title: string,
  ): Promise<string | null> {
    const trimmed = title.trim().slice(0, 200);
    if (!trimmed) {
      return null;
    }
    const res = await this.pool.query<{ title: string }>(
      `
        UPDATE conversations
        SET title = $2,
            updated_at = NOW()
        WHERE id = $1
          AND (btrim(title) = '' OR btrim(title) = ANY($3::text[]))
        RETURNING title
      `,
      [conversationId, trimmed, [...DEFAULT_CONVERSATION_TITLES]],
    );
    return res.rows[0]?.title ?? null;
  }

  async loadConversationHistory(
    conversationId: string,
    limit = 40,
  ): Promise<HistoryMessageRow[]> {
    const res = await this.pool.query<HistoryMessageRow>(
      `
        SELECT id, role, content, created_at
        FROM (
          SELECT id, role, content, created_at
          FROM messages
          WHERE conversation_id = $1
            AND NOT EXISTS (SELECT 1 FROM agent_runs r WHERE r.id = messages.run_id AND r.status IN ('failed','cancelled'))
          ORDER BY created_at DESC
          LIMIT $2
        ) recent
        ORDER BY created_at ASC
      `,
      [conversationId, limit],
    );
    return res.rows;
  }

  async appendEvent(
    conversationId: string,
    runId: string,
    eventType: AgentEventType,
    payload: Record<string, unknown>,
  ): Promise<AgentEventRecord> {
    const safePayload = redactRecord(payload);
    const client = await this.pool.connect();
    let inserted: AgentEventRecord;

    try {
      await client.query("BEGIN");
      await client.query("SELECT pg_advisory_xact_lock(hashtext($1))", [runId]);
      const seqRes = await client.query<{ next_seq: number }>(
        "SELECT COALESCE(MAX(sequence), 0) + 1 AS next_seq FROM agent_events WHERE run_id = $1",
        [runId],
      );
      const nextSequence = Number(seqRes.rows[0]?.next_seq ?? 1);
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
          conversationId,
          runId,
          nextSequence,
          eventType,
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

    await this.publisher
      .publish(runEventChannel(runId), JSON.stringify(inserted))
      .catch(() => undefined);
    return inserted;
  }

  async findOrBeginToolExecution(params: {
    runId: string;
    toolName: string;
    toolSource: ToolSource;
    idempotencyKey: string;
    input: Record<string, unknown>;
  }): Promise<BeginToolResult> {
    const safeInput = redactRecord(params.input);

    const existing = await this.pool.query<{
      id: string;
      status: string;
      output: Record<string, unknown> | null;
    }>(
      "SELECT id, status, output FROM tool_executions WHERE idempotency_key = $1",
      [params.idempotencyKey],
    );

    const row = existing.rows[0];
    if (row) {
      if (row.status === "completed") {
        return {
          executionId: row.id,
          alreadyCompleted: true,
          output: row.output,
        };
      }
      await this.pool.query(
        `
          UPDATE tool_executions
          SET status = 'running',
              started_at = NOW(),
              error = NULL
          WHERE id = $1 AND status <> 'cancelled'
        `,
        [row.id],
      );
      return { executionId: row.id, alreadyCompleted: false, output: null };
    }

    const inserted = await this.pool.query<{ id: string }>(
      `
        INSERT INTO tool_executions (run_id, tool_name, tool_source, idempotency_key, input, status, started_at)
        SELECT $1, $2, $3, $4, $5::jsonb, 'running', NOW()
        FROM agent_runs WHERE id = $1 AND status IN ('queued','running')
          AND cancel_requested_at IS NULL
        FOR UPDATE
        ON CONFLICT (idempotency_key) DO UPDATE
        SET status = CASE WHEN tool_executions.status = 'completed' THEN tool_executions.status ELSE 'running' END
        RETURNING id
      `,
      [
        params.runId,
        params.toolName,
        params.toolSource,
        params.idempotencyKey,
        JSON.stringify(safeInput),
      ],
    );

    const insertedId = inserted.rows[0]?.id;
    if (!insertedId) {
      throw new Error("Failed to insert tool execution record");
    }

    const recheck = await this.pool.query<{
      status: string;
      output: Record<string, unknown> | null;
    }>("SELECT status, output FROM tool_executions WHERE id = $1", [
      insertedId,
    ]);
    if (recheck.rows[0]?.status === "completed") {
      return {
        executionId: insertedId,
        alreadyCompleted: true,
        output: recheck.rows[0].output,
      };
    }

    return { executionId: insertedId, alreadyCompleted: false, output: null };
  }

  async completeToolExecution(
    executionId: string,
    output: Record<string, unknown>,
  ): Promise<void> {
    await this.pool.query(
      `
        UPDATE tool_executions
        SET status = 'completed',
            output = $2::jsonb,
            completed_at = NOW()
        WHERE id = $1 AND status = 'running'
      `,
      [executionId, JSON.stringify(redactRecord(output))],
    );
  }

  async failToolExecution(
    executionId: string,
    error: Record<string, unknown>,
  ): Promise<void> {
    await this.pool.query(
      `
        UPDATE tool_executions
        SET status = 'failed',
            error = $2::jsonb,
            completed_at = NOW()
        WHERE id = $1 AND status = 'running'
      `,
      [executionId, JSON.stringify(redactRecord(error))],
    );
  }

  async cancelToolExecution(
    executionId: string,
    error: Record<string, unknown>,
  ): Promise<void> {
    await this.pool.query(
      `
        UPDATE tool_executions
        SET status = 'cancelled',
            error = $2::jsonb,
            completed_at = NOW()
        WHERE id = $1 AND status = 'running'
      `,
      [executionId, JSON.stringify(redactRecord(error))],
    );
  }

  async findOrCreatePendingInterrupt(params: {
    runId: string;
    conversationId: string;
    userId: string;
    browserSessionId?: string | null;
    idempotencyKey: string;
    type: InterruptType;
    title: string;
    description?: string | null;
    inputSchema: InterruptInputSchemaSpec;
    expiresInSeconds?: number;
  }): Promise<{ interrupt: PendingInterruptRow; created: boolean }> {
    const existing = await this.pool.query<PendingInterruptRow>(
      `
        SELECT id, run_id, conversation_id, user_id, browser_session_id, type, status, title
        FROM agent_interrupts
        WHERE idempotency_key = $1
        LIMIT 1
      `,
      [params.idempotencyKey],
    );
    const existingRow = existing.rows[0];
    if (existingRow) {
      return { interrupt: existingRow, created: false };
    }

    const expiresInSeconds = Math.max(
      1,
      Math.floor(params.expiresInSeconds ?? 1800),
    );
    const pausedRunStatus =
      params.type === "approval" ? "waiting_for_approval" : "waiting_for_user";

    const client = await this.pool.connect();
    try {
      await client.query("BEGIN");
      const insertRes = await client.query<PendingInterruptRow>(
        `
          INSERT INTO agent_interrupts (
            run_id,
            conversation_id,
            user_id,
            browser_session_id,
            idempotency_key,
            type,
            status,
            title,
            description,
            input_schema,
            expires_at
          )
          VALUES (
            $1,
            $2,
            $3,
            $4,
            $5,
            $6,
            'pending',
            $7,
            $8,
            $9::jsonb,
            NOW() + ($10::int * INTERVAL '1 second')
          )
          ON CONFLICT (idempotency_key) DO NOTHING
          RETURNING id, run_id, conversation_id, user_id, browser_session_id, type, status, title
        `,
        [
          params.runId,
          params.conversationId,
          params.userId,
          params.browserSessionId ?? null,
          params.idempotencyKey,
          params.type,
          params.title,
          params.description ?? null,
          JSON.stringify(params.inputSchema),
          expiresInSeconds,
        ],
      );

      const insertedRow = insertRes.rows[0];
      if (insertedRow) {
        const pausedRes = await client.query(
          `
            UPDATE agent_runs
            SET status = $2,
                updated_at = NOW()
            WHERE id = $1
              AND status NOT IN ('completed', 'failed', 'cancelled')
              AND cancel_requested_at IS NULL
          `,
          [params.runId, pausedRunStatus],
        );
        if ((pausedRes.rowCount ?? 0) === 0) {
          await client.query("ROLLBACK").catch(() => undefined);
          throw new Error("Run cancelled");
        }
        await client.query("COMMIT");
        return { interrupt: insertedRow, created: true };
      }

      const raceRes = await client.query<PendingInterruptRow>(
        `
          SELECT id, run_id, conversation_id, user_id, browser_session_id, type, status, title
          FROM agent_interrupts
          WHERE idempotency_key = $1
          LIMIT 1
        `,
        [params.idempotencyKey],
      );
      const raceRow = raceRes.rows[0];
      if (!raceRow) {
        throw new Error(
          `Failed to find or create interrupt for key ${params.idempotencyKey}`,
        );
      }
      await client.query("COMMIT");
      return { interrupt: raceRow, created: false };
    } catch (err) {
      await client.query("ROLLBACK").catch(() => undefined);
      throw err;
    } finally {
      client.release();
    }
  }

  async getInterruptStatus(interruptId: string): Promise<string | null> {
    const res = await this.pool.query<{ status: string }>(
      "SELECT status FROM agent_interrupts WHERE id = $1 LIMIT 1",
      [interruptId],
    );
    return res.rows[0]?.status ?? null;
  }

  async markInterruptCompleted(interruptId: string): Promise<void> {
    await this.pool.query(
      `
        UPDATE agent_interrupts
        SET status = 'completed',
            updated_at = NOW()
        WHERE id = $1
      `,
      [interruptId],
    );
  }

  async saveAssistantMessage(
    conversationId: string,
    runId: string,
    text: string,
  ): Promise<string> {
    const content: MessageContentPart[] = [{ type: "text", text }];
    const res = await this.pool.query<{ id: string }>(
      `
        INSERT INTO messages (conversation_id, role, content, run_id)
        SELECT $1, 'assistant', $2::jsonb, $3
        FROM agent_runs WHERE id = $3 AND conversation_id = $1
          AND status IN ('queued','running') AND cancel_requested_at IS NULL
        FOR UPDATE
        RETURNING id
      `,
      [conversationId, JSON.stringify(content), runId],
    );
    const id = res.rows[0]?.id;
    if (!id) {
      throw new Error("Failed to save assistant message");
    }
    return id;
  }

  async markRunCompleted(
    conversationId: string,
    runId: string,
    workerId: string,
  ): Promise<boolean> {
    const client = await this.pool.connect();
    try {
      await client.query("BEGIN");
      const runRes = await client.query(
        `
          UPDATE agent_runs
          SET status = 'completed',
              completed_at = NOW(),
              lease_owner = NULL,
              lease_expires_at = NULL,
              updated_at = NOW()
          WHERE id = $1
            AND lease_owner = $2
            AND status NOT IN ('completed', 'failed', 'cancelled')
            AND cancel_requested_at IS NULL
        `,
        [runId, workerId],
      );
      const transitioned = (runRes.rowCount ?? 0) > 0;
      if (transitioned) {
        await client.query(
          `
            UPDATE conversations
            SET active_run_id = NULL,
                updated_at = NOW()
            WHERE id = $1 AND active_run_id = $2
          `,
          [conversationId, runId],
        );
      }
      await client.query("COMMIT");
      return transitioned;
    } catch (err) {
      await client.query("ROLLBACK").catch(() => undefined);
      throw err;
    } finally {
      client.release();
    }
  }

  async markRunCancelled(
    conversationId: string,
    runId: string,
    workerId: string,
  ): Promise<{
    transitioned: boolean;
    cancelledInterrupts: Array<{ id: string; type: string }>;
  }> {
    const client = await this.pool.connect();
    try {
      await client.query("BEGIN");
      const runRes = await client.query(
        `
          UPDATE agent_runs
          SET status = 'cancelled',
              completed_at = NOW(),
              lease_owner = NULL,
              lease_expires_at = NULL,
              updated_at = NOW()
          WHERE id = $1
            AND (lease_owner = $2 OR lease_owner IS NULL)
            AND status NOT IN ('completed', 'failed', 'cancelled')
        `,
        [runId, workerId],
      );
      const transitioned = (runRes.rowCount ?? 0) > 0;
      let cancelledInterrupts: Array<{ id: string; type: string }> = [];
      if (transitioned) {
        const interruptRes = await client.query<{ id: string; type: string }>(
          `
            UPDATE agent_interrupts
            SET status = 'cancelled',
                updated_at = NOW()
            WHERE run_id = $1 AND status = 'pending'
            RETURNING id, type
          `,
          [runId],
        );
        cancelledInterrupts = interruptRes.rows;
        await client.query(
          `
            UPDATE conversations
            SET active_run_id = NULL,
                updated_at = NOW()
            WHERE id = $1 AND active_run_id = $2
          `,
          [conversationId, runId],
        );
      }
      await client.query("COMMIT");
      return { transitioned, cancelledInterrupts };
    } catch (err) {
      await client.query("ROLLBACK").catch(() => undefined);
      throw err;
    } finally {
      client.release();
    }
  }

  async markRunFailed(
    conversationId: string,
    runId: string,
    workerId: string,
    error: Record<string, unknown>,
  ): Promise<boolean> {
    const client = await this.pool.connect();
    try {
      await client.query("BEGIN");
      const runRes = await client.query(
        `
          UPDATE agent_runs
          SET status = 'failed',
              error = $3::jsonb,
              completed_at = NOW(),
              lease_owner = NULL,
              lease_expires_at = NULL,
              updated_at = NOW()
          WHERE id = $1
            AND (lease_owner = $2 OR lease_owner IS NULL)
            AND status NOT IN ('completed', 'failed', 'cancelled')
        `,
        [runId, workerId, JSON.stringify(redactRecord(error))],
      );
      const transitioned = (runRes.rowCount ?? 0) > 0;
      if (transitioned) {
        await client.query(
          "UPDATE agent_interrupts SET status = 'cancelled', updated_at = NOW() WHERE run_id = $1 AND status IN ('pending','validating')",
          [runId],
        );
        await client.query(
          "UPDATE tool_executions SET status = 'failed', completed_at = NOW() WHERE run_id = $1 AND status IN ('pending','running')",
          [runId],
        );
        await client.query(
          `
            UPDATE conversations
            SET active_run_id = NULL,
                updated_at = NOW()
            WHERE id = $1 AND active_run_id = $2
          `,
          [conversationId, runId],
        );
      }
      await client.query("COMMIT");
      return transitioned;
    } catch (err) {
      await client.query("ROLLBACK").catch(() => undefined);
      throw err;
    } finally {
      client.release();
    }
  }

  async failOrCancelAbandonedRun(
    runId: string,
    error: { code: string; message: string },
  ): Promise<{
    transitioned: boolean;
    status?: "failed" | "cancelled";
    conversationId?: string;
    cancelledInterrupts: Array<{ id: string; type: string }>;
  }> {
    const safeError = redactRecord(error);
    const client = await this.pool.connect();
    try {
      await client.query("BEGIN");
      const runRes = await client.query<{
        id: string;
        conversation_id: string;
        status: "failed" | "cancelled";
      }>(
        `
          UPDATE agent_runs
          SET status = CASE WHEN cancel_requested_at IS NOT NULL THEN 'cancelled' ELSE 'failed' END,
              error = CASE WHEN cancel_requested_at IS NOT NULL THEN error ELSE $2::jsonb END,
              completed_at = NOW(),
              lease_owner = NULL,
              lease_expires_at = NULL,
              updated_at = NOW()
          WHERE id = $1
            AND status IN ('running', 'resuming')
            AND (lease_owner IS NULL OR lease_expires_at < NOW())
          RETURNING id, conversation_id, status
        `,
        [runId, JSON.stringify(safeError)],
      );

      const row = runRes.rows[0];
      if (!row) {
        await client.query("COMMIT");
        return { transitioned: false, cancelledInterrupts: [] };
      }

      const toolStatus = row.status === "cancelled" ? "cancelled" : "failed";
      const toolError =
        row.status === "cancelled"
          ? { code: "cancelled", message: "Run cancelled" }
          : safeError;

      await client.query(
        `
          UPDATE tool_executions
          SET status = $2,
              error = $3::jsonb,
              completed_at = NOW()
          WHERE run_id = $1
            AND status IN ('pending', 'running')
        `,
        [runId, toolStatus, JSON.stringify(toolError)],
      );

      const interruptRes = await client.query<{ id: string; type: string }>(
        `
          UPDATE agent_interrupts
          SET status = 'cancelled',
              updated_at = NOW()
          WHERE run_id = $1 AND status = 'pending'
          RETURNING id, type
        `,
        [runId],
      );

      await client.query(
        `
          UPDATE conversations
          SET active_run_id = NULL,
              updated_at = NOW()
          WHERE id = $1 AND active_run_id = $2
        `,
        [row.conversation_id, runId],
      );

      await client.query("COMMIT");
      return {
        transitioned: true,
        status: row.status,
        conversationId: row.conversation_id,
        cancelledInterrupts: interruptRes.rows,
      };
    } catch (err) {
      await client.query("ROLLBACK").catch(() => undefined);
      throw err;
    } finally {
      client.release();
    }
  }

  async close(): Promise<void> {
    this.publisher.disconnect();
    await this.pool.end();
  }
}
