import { afterAll, describe, expect, it } from "bun:test";
import { randomUUID } from "node:crypto";
import {
  DEFAULT_CONVERSATION_TITLE,
  redactRecord,
  toAgUiEnvelope,
} from "@buildup/shared";
import {
  AIMessage,
  type BaseMessage,
  HumanMessage,
} from "@langchain/core/messages";
import { MemorySaver } from "@langchain/langgraph";
import type { PostgresSaver } from "@langchain/langgraph-checkpoint-postgres";
import pg from "pg";
import { z } from "zod";

import type { AgentWorkerConfig } from "../src/config/env.js";
import { RunRepository } from "../src/db/run-repository.js";
import {
  buildAgentGraph,
  RunCancelledError,
  sanitizeEventToolCallId,
} from "../src/graph/agent-graph.js";
import type { AgentChatModel } from "../src/llm/model-provider.js";
import {
  fallbackTitleFromMessage,
  generateConversationTitle,
  sanitizeConversationTitle,
} from "../src/llm/model-provider.js";
import { createLiveWorkerTools } from "../src/tools/live-tools.js";
import { WorkerToolRegistry } from "../src/tools/registry.js";
import {
  AgentWorkerService,
  buildSystemMessage,
  compactMcpToolOutput,
  normalizeMcpJsonSchema,
} from "../src/worker/agent-worker.service.js";

const DATABASE_URL =
  process.env.DATABASE_URL ??
  "postgresql://buildup:buildup@127.0.0.1:5432/buildup";
const REDIS_URL = process.env.REDIS_URL ?? "redis://127.0.0.1:6379";

const pool = new pg.Pool({ connectionString: DATABASE_URL });
const repo = new RunRepository(DATABASE_URL, REDIS_URL);

afterAll(async () => {
  await repo.close();
  await pool.end();
});

async function createTestUserAndRun(): Promise<{
  userId: string;
  conversationId: string;
  runId: string;
  cleanup: () => Promise<void>;
}> {
  const username = `aw_test_${randomUUID().slice(0, 8)}`;
  const uRes = await pool.query<{ id: string }>(
    `INSERT INTO users (username, display_name, password_hash, role, locale)
     VALUES ($1, $1, 'dummy:hash', 'user', 'en') RETURNING id`,
    [username],
  );
  const userId = uRes.rows[0]?.id ?? "";

  const cRes = await pool.query<{ id: string }>(
    `INSERT INTO conversations (user_id, title) VALUES ($1, 'Test') RETURNING id`,
    [userId],
  );
  const conversationId = cRes.rows[0]?.id ?? "";

  const rRes = await pool.query<{ id: string }>(
    `INSERT INTO agent_runs (conversation_id, user_id, graph_thread_id, status)
     VALUES ($1, $2, $3, 'queued') RETURNING id`,
    [conversationId, userId, `conv:${conversationId}`],
  );
  const runId = rRes.rows[0]?.id ?? "";

  return {
    userId,
    conversationId,
    runId,
    cleanup: async () => {
      await pool.query("DELETE FROM users WHERE id = $1", [userId]);
    },
  };
}

describe("Phase 1 agent-worker primitives", () => {
  it("redacts sensitive keys recursively and maps AG-UI envelopes safely", () => {
    const redacted = redactRecord({
      user: "alice",
      password: "super-secret-value",
      nested: {
        otpCode: "123456",
        authorization: "Bearer xyz",
        api_key: "sk-live-secret",
        safeField: "ok",
      },
      items: [{ accessToken: "tok", count: 2 }],
    });

    expect(redacted.user).toBe("alice");
    expect(redacted.password).toBe("[REDACTED]");
    expect((redacted.nested as Record<string, unknown>).otpCode).toBe(
      "[REDACTED]",
    );
    expect((redacted.nested as Record<string, unknown>).authorization).toBe(
      "[REDACTED]",
    );
    expect((redacted.nested as Record<string, unknown>).api_key).toBe(
      "[REDACTED]",
    );
    expect((redacted.nested as Record<string, unknown>).safeField).toBe("ok");
    const items = redacted.items as Array<Record<string, unknown>>;
    expect(items[0]?.accessToken).toBe("[REDACTED]");
    expect(items[0]?.count).toBe(2);

    const env = toAgUiEnvelope({
      id: randomUUID(),
      conversationId: randomUUID(),
      runId: randomUUID(),
      sequence: 3,
      eventType: "tool.completed",
      payload: {
        toolCallId: "tc_1",
        toolName: "workspace.calculate",
        secret: "leak-me",
        result: 42,
      },
      createdAt: new Date().toISOString(),
    });
    expect(env.type).toBe("TOOL_CALL_RESULT");
    expect(env.sequence).toBe(3);
    expect((env.result as Record<string, unknown>).secret).toBe("[REDACTED]");
  });

  it("enforces exclusive run execution leases", async () => {
    const fixture = await createTestUserAndRun();
    try {
      const leaseA = await repo.acquireRunLease(
        fixture.runId,
        "worker-A",
        10_000,
      );
      expect(leaseA).not.toBeNull();
      expect(leaseA?.status).toBe("running");

      const leaseB = await repo.acquireRunLease(
        fixture.runId,
        "worker-B",
        10_000,
      );
      expect(leaseB).toBeNull();

      const renewed = await repo.renewRunLease(
        fixture.runId,
        "worker-A",
        10_000,
      );
      expect(renewed).toBe(true);

      const wrongRenew = await repo.renewRunLease(
        fixture.runId,
        "worker-B",
        10_000,
      );
      expect(wrongRenew).toBe(false);

      await repo.releaseRunLease(fixture.runId, "worker-A");
    } finally {
      await fixture.cleanup();
    }
  });

  it("executes tools idempotently without repeating completed side effects", async () => {
    const fixture = await createTestUserAndRun();
    try {
      const registry = new WorkerToolRegistry(repo);
      let callCount = 0;

      registry.register({
        id: "test.side_effect",
        name: "test.side_effect",
        description: "Test idempotent side effect tool",
        source: "internal",
        tier: "read",
        timeoutMs: 2_000,
        inputSchema: z.object({
          value: z.number(),
          token: z.string().optional(),
        }),
        execute: async (input) => {
          callCount += 1;
          return { doubled: input.value * 2, count: callCount };
        },
      });

      const key = `${fixture.runId}:1:call_idem:test.side_effect`;
      const first = await registry.executeIdempotent({
        runId: fixture.runId,
        userId: fixture.userId,
        toolName: "test.side_effect",
        idempotencyKey: key,
        rawArgs: { value: 21, token: "should-be-redacted" },
        signal: new AbortController().signal,
      });

      const second = await registry.executeIdempotent({
        runId: fixture.runId,
        userId: fixture.userId,
        toolName: "test.side_effect",
        idempotencyKey: key,
        rawArgs: { value: 21, token: "should-be-redacted" },
        signal: new AbortController().signal,
      });

      expect(callCount).toBe(1);
      expect(first.replayed).toBe(false);
      expect(second.replayed).toBe(true);
      expect(second.output).toEqual({ doubled: 42, count: 1 });

      const stored = await pool.query<{ input: Record<string, unknown> }>(
        "SELECT input FROM tool_executions WHERE idempotency_key = $1",
        [key],
      );
      expect(stored.rows[0]?.input.token).toBe("[REDACTED]");
    } finally {
      await fixture.cleanup();
    }
  });

  it("sanitizes generated conversation titles and generates mock titles", async () => {
    expect(
      sanitizeConversationTitle(
        '"Title: Monthly Revenue Summary."',
        "Fallback",
      ),
    ).toBe("Monthly Revenue Summary");
    expect(
      sanitizeConversationTitle(
        "عنوان: «گزارش فروش ماهانه»؟\nتوضیح اضافه",
        "Fallback",
      ),
    ).toBe("گزارش فروش ماهانه");
    expect(sanitizeConversationTitle('   \n""   ', "Fallback")).toBe(
      "Fallback",
    );
    expect(fallbackTitleFromMessage("   ")).toBe(DEFAULT_CONVERSATION_TITLE);
    expect(
      fallbackTitleFromMessage(
        "Please analyze all unpaid invoices from the third quarter and summarize totals",
      ).length,
    ).toBeLessThanOrEqual(60);

    const mockConfig: AgentWorkerConfig = {
      databaseUrl: DATABASE_URL,
      redisUrl: REDIS_URL,
      agentRunsQueueName: "agent-runs-test-unit",
      openaiModel: "mock",
      llmMode: "mock",
      workerId: "test-worker",
      leaseTtlMs: 30_000,
      concurrency: 1,
      maxToolIterations: 5,
      allowPrivateLlmEndpoints: false,
      nodeEnv: "test",
    };
    const generated = await generateConversationTitle(
      mockConfig,
      null,
      "Show me monthly sales summary\nwith breakdown",
    );
    expect(generated).toBe("Show me monthly sales summary with breakdown");
  });

  it("updates conversation title only when still set to a default placeholder", async () => {
    const fixture = await createTestUserAndRun();
    try {
      // Fixture starts with custom title 'Test' — must not overwrite
      const skipped = await repo.updateConversationTitleIfDefault(
        fixture.conversationId,
        "Auto title",
      );
      expect(skipped).toBeNull();
      expect(await repo.getConversationTitle(fixture.conversationId)).toBe(
        "Test",
      );

      // Default English placeholder — must update
      await pool.query("UPDATE conversations SET title = $2 WHERE id = $1", [
        fixture.conversationId,
        DEFAULT_CONVERSATION_TITLE,
      ]);
      const updatedEn = await repo.updateConversationTitleIfDefault(
        fixture.conversationId,
        "Invoice Summary",
      );
      expect(updatedEn).toBe("Invoice Summary");
      expect(await repo.getConversationTitle(fixture.conversationId)).toBe(
        "Invoice Summary",
      );

      // Default Persian placeholder — must update
      await pool.query("UPDATE conversations SET title = $2 WHERE id = $1", [
        fixture.conversationId,
        "گفت‌وگوی جدید",
      ]);
      const updatedFa = await repo.updateConversationTitleIfDefault(
        fixture.conversationId,
        "خلاصه فاکتورها",
      );
      expect(updatedFa).toBe("خلاصه فاکتورها");
      expect(await repo.getConversationTitle(fixture.conversationId)).toBe(
        "خلاصه فاکتورها",
      );
    } finally {
      await fixture.cleanup();
    }
  });

  it("wraps up gracefully at maxToolIterations without dangling tool_calls", async () => {
    const fixture = await createTestUserAndRun();
    try {
      const registry = new WorkerToolRegistry(repo);
      registry.register({
        name: "math.ping",
        description: "Returns pong",
        schema: z.object({ step: z.number() }),
        handler: async ({ step }) => ({ ok: true, step }),
      });

      const seenInputs: BaseMessage[][] = [];
      let callCount = 0;
      const loopingModel: AgentChatModel = {
        name: "test-loop",
        async invoke(messages) {
          seenInputs.push([...messages]);
          callCount += 1;
          if (callCount <= 2) {
            return new AIMessage({
              content: "",
              tool_calls: [
                {
                  id: `call_${callCount}`,
                  name: "math.ping",
                  args: { step: callCount },
                },
              ],
            });
          }
          return new AIMessage({
            content: "Completed step 1 and summarized findings.",
          });
        },
      };

      const checkpointer = new MemorySaver();
      const graph = buildAgentGraph({
        repository: repo,
        toolRegistry: registry,
        model: loopingModel,
        checkpointer: checkpointer as unknown as PostgresSaver,
        maxToolIterations: 2,
        getSignal: () => new AbortController().signal,
      });

      const threadConfig = {
        configurable: { thread_id: `test-wrapup-${randomUUID()}` },
      };
      const result = await graph.invoke(
        {
          conversationId: fixture.conversationId,
          runId: fixture.runId,
          userId: fixture.userId,
          messages: [new HumanMessage("Check everything")],
          iteration: 0,
          status: "running",
        },
        threadConfig,
      );

      // Call 1 -> tool executed; Call 2 -> hits limit; Call 3 -> wrap-up summary.
      expect(callCount).toBe(3);
      // Wrap-up prompt must NOT receive the unexecuted AIMessage(tool_calls) from call 2.
      const wrapUpMessages = seenInputs[2] ?? [];
      const hasDanglingToolCall = wrapUpMessages.some(
        (msg) =>
          msg instanceof AIMessage &&
          msg.tool_calls?.some((tc) => tc.id === "call_2"),
      );
      expect(hasDanglingToolCall).toBe(false);

      const finalMsg = result.messages[result.messages.length - 1];
      expect(finalMsg).toBeInstanceOf(AIMessage);
      expect((finalMsg as AIMessage).tool_calls?.length ?? 0).toBe(0);
      expect(String(finalMsg?.content)).toContain(
        "Completed step 1 and summarized findings.",
      );
      expect(String(finalMsg?.content)).toContain("tool iteration limit (2)");
      expect(result.status).toBe("completed");
      const snapshot = await graph.getState(threadConfig);
      expect(snapshot.next).toEqual([]);
    } finally {
      await fixture.cleanup();
    }
  });

  it("stops cleanly on interrupt tool call at maxToolIterations without pausing", async () => {
    const fixture = await createTestUserAndRun();
    try {
      const registry = new WorkerToolRegistry(repo);
      const interruptOnLimitModel: AgentChatModel = {
        name: "test-interrupt-limit",
        async invoke(messages) {
          const last = messages[messages.length - 1];
          if (
            last instanceof HumanMessage &&
            String(last.content).includes("maximum tool iteration limit")
          ) {
            throw new Error("wrap-up unavailable");
          }
          return new AIMessage({
            content: "",
            tool_calls: [
              {
                id: "call_interrupt_1",
                name: "user.ask_question",
                args: { question: "Which one?" },
              },
            ],
          });
        },
      };

      const checkpointer = new MemorySaver();
      const graph = buildAgentGraph({
        repository: repo,
        toolRegistry: registry,
        model: interruptOnLimitModel,
        checkpointer: checkpointer as unknown as PostgresSaver,
        maxToolIterations: 1,
        getSignal: () => new AbortController().signal,
      });

      const threadConfig = {
        configurable: { thread_id: `test-interrupt-limit-${randomUUID()}` },
      };
      const result = await graph.invoke(
        {
          conversationId: fixture.conversationId,
          runId: fixture.runId,
          userId: fixture.userId,
          messages: [new HumanMessage("Do something")],
          iteration: 0,
          status: "running",
        },
        threadConfig,
      );

      const finalMsg = result.messages[result.messages.length - 1];
      expect(finalMsg).toBeInstanceOf(AIMessage);
      expect((finalMsg as AIMessage).tool_calls?.length ?? 0).toBe(0);
      expect(String(finalMsg?.content)).toContain(
        "Stopped after reaching the maximum tool iteration limit (1).",
      );
      expect(result.status).toBe("completed");

      const snapshot = await graph.getState(threadConfig);
      expect(snapshot.next).toEqual([]);

      const interrupts = await pool.query(
        "SELECT id FROM agent_interrupts WHERE run_id = $1",
        [fixture.runId],
      );
      expect(interrupts.rows.length).toBe(0);
    } finally {
      await fixture.cleanup();
    }
  });

  it("resolves sourceId by exact origin for unscoped runs and auto-logs in per new browser session", async () => {
    const fixture = await createTestUserAndRun();
    try {
      const registry = new WorkerToolRegistry(repo);
      const sourceId = randomUUID();
      const sessionA = randomUUID();
      const sessionB = randomUUID();
      const deliveredSessions: string[] = [];
      let step = 0;

      const model: AgentChatModel = {
        name: "test-auto-login",
        async invoke() {
          step += 1;
          if (step === 1) {
            return new AIMessage({
              content: "",
              tool_calls: [
                {
                  id: "call_cred_1",
                  name: "user.request_credential",
                  args: {
                    title: "Login",
                    browserSessionId: sessionA,
                    usernameSelector: "#u",
                    passwordSelector: "#p",
                  },
                },
              ],
            });
          }
          if (step === 2) {
            return new AIMessage({
              content: "",
              tool_calls: [
                {
                  id: "call_cred_2",
                  name: "user.request_credential",
                  args: {
                    title: "Login again",
                    browserSessionId: sessionB,
                    usernameSelector: "#u",
                    passwordSelector: "#p",
                  },
                },
              ],
            });
          }
          return new AIMessage({ content: "Authenticated on both sessions." });
        },
      };

      const graph = buildAgentGraph({
        repository: repo,
        toolRegistry: registry,
        model,
        checkpointer: new MemorySaver() as unknown as PostgresSaver,
        maxToolIterations: 5,
        getSignal: () => new AbortController().signal,
        resolveSourceByUrl: async ({ browserSessionId }) =>
          browserSessionId === sessionA || browserSessionId === sessionB
            ? { id: sourceId }
            : null,
        deliverSavedSourceCredentials: async (params) => {
          deliveredSessions.push(params.browserSessionId);
          expect(params.sourceId).toBe(sourceId);
          return {
            delivered: true,
            outcome: "authentication_success",
            currentUrl: "https://app.example.test/dashboard",
            pageTitle: "Dashboard",
          };
        },
      });

      const result = await graph.invoke(
        {
          conversationId: fixture.conversationId,
          runId: fixture.runId,
          userId: fixture.userId,
          sourceId: null,
          messages: [new HumanMessage("Check tips")],
          iteration: 0,
          status: "running",
        },
        { configurable: { thread_id: `test-autologin-${randomUUID()}` } },
      );

      expect(deliveredSessions).toEqual([sessionA, sessionB]);
      expect(result.sourceId).toBe(sourceId);
      expect(result.autoLoginAttemptedKeys).toEqual([
        `${sessionA}:${sourceId}`,
        `${sessionB}:${sourceId}`,
      ]);
      expect(result.status).toBe("completed");
      const interrupts = await pool.query(
        "SELECT id FROM agent_interrupts WHERE run_id = $1",
        [fixture.runId],
      );
      expect(interrupts.rows.length).toBe(0);
    } finally {
      await fixture.cleanup();
    }
  });

  it("does not create a credential interrupt when auto-login hits a dead browser session", async () => {
    const fixture = await createTestUserAndRun();
    try {
      const registry = new WorkerToolRegistry(repo);
      const sourceId = randomUUID();
      const deadSessionId = randomUUID();
      let step = 0;

      const model: AgentChatModel = {
        name: "test-dead-session",
        async invoke(messages) {
          step += 1;
          if (step === 1) {
            return new AIMessage({
              content: "",
              tool_calls: [
                {
                  id: "call_cred_dead",
                  name: "user.request_credential",
                  args: {
                    title: "Login",
                    browserSessionId: deadSessionId,
                  },
                },
              ],
            });
          }
          const last = messages[messages.length - 1];
          expect(String(last?.content)).toContain("SESSION_UNAVAILABLE");
          return new AIMessage({ content: "Reopening browser session." });
        },
      };

      const graph = buildAgentGraph({
        repository: repo,
        toolRegistry: registry,
        model,
        checkpointer: new MemorySaver() as unknown as PostgresSaver,
        maxToolIterations: 5,
        getSignal: () => new AbortController().signal,
        deliverSavedSourceCredentials: async () => ({
          delivered: false,
          reason: "error",
          statusCode: 502,
          error: `HTTP 502: Browser worker returned 404: Session not found: ${deadSessionId}`,
        }),
      });

      const result = await graph.invoke(
        {
          conversationId: fixture.conversationId,
          runId: fixture.runId,
          userId: fixture.userId,
          sourceId,
          activeBrowserSessionId: deadSessionId,
          messages: [new HumanMessage("Check data")],
          iteration: 0,
          status: "running",
        },
        { configurable: { thread_id: `test-dead-sess-${randomUUID()}` } },
      );

      expect(result.activeBrowserSessionId).toBeNull();
      expect(result.status).toBe("completed");
      const interrupts = await pool.query(
        "SELECT id FROM agent_interrupts WHERE run_id = $1",
        [fixture.runId],
      );
      expect(interrupts.rows.length).toBe(0);
    } finally {
      await fixture.cleanup();
    }
  });

  it("propagates RunCancelledError and marks aborted tool executions cancelled", async () => {
    const fixture = await createTestUserAndRun();
    try {
      const controller = new AbortController();
      const registry = new WorkerToolRegistry(repo);
      registry.register({
        id: "test.abortable",
        name: "test.abortable",
        description: "Aborts when signal fires",
        source: "internal",
        tier: "read",
        timeoutMs: 5_000,
        inputSchema: z.object({}),
        execute: async (_input, ctx) => {
          controller.abort();
          ctx.signal.throwIfAborted();
          return { ok: true };
        },
      });

      const model: AgentChatModel = {
        name: "mock:abort-test",
        invoke: async () =>
          new AIMessage({
            content: "",
            tool_calls: [
              { id: "call_abort_1", name: "test.abortable", args: {} },
            ],
          }),
      };

      const graph = buildAgentGraph({
        repository: repo,
        toolRegistry: registry,
        model,
        checkpointer: new MemorySaver() as unknown as PostgresSaver,
        maxToolIterations: 5,
        getSignal: () => controller.signal,
      });

      await expect(
        graph.invoke(
          {
            conversationId: fixture.conversationId,
            runId: fixture.runId,
            userId: fixture.userId,
            messages: [new HumanMessage("Run abortable tool")],
            iteration: 0,
            status: "running",
          },
          { configurable: { thread_id: `test-abort-${randomUUID()}` } },
        ),
      ).rejects.toBeInstanceOf(RunCancelledError);

      const tools = await pool.query<{ status: string }>(
        "SELECT status FROM tool_executions WHERE run_id = $1",
        [fixture.runId],
      );
      expect(tools.rows[0]?.status).toBe("cancelled");

      const firstCancel = await repo.markRunCancelled(
        fixture.conversationId,
        fixture.runId,
        "test-worker",
      );
      expect(firstCancel.transitioned).toBe(true);
      const secondCancel = await repo.markRunCancelled(
        fixture.conversationId,
        fixture.runId,
        "test-worker",
      );
      expect(secondCancel.transitioned).toBe(false);
    } finally {
      await fixture.cleanup();
    }
  });

  it("finalizes abandoned running runs without touching actively leased runs", async () => {
    const activeFixture = await createTestUserAndRun();
    const expiredFixture = await createTestUserAndRun();
    const cancelledFixture = await createTestUserAndRun();
    const resumeFixture = await createTestUserAndRun();
    const workerService = new AgentWorkerService({
      databaseUrl: DATABASE_URL,
      redisUrl: REDIS_URL,
      agentRunsQueueName: `agent-runs-test-${randomUUID().slice(0, 8)}`,
      openaiModel: "mock-model",
      llmMode: "mock",
      workerId: "recovery-test-worker",
      leaseTtlMs: 30_000,
      concurrency: 1,
      maxToolIterations: 5,
      allowPrivateLlmEndpoints: false,
      nodeEnv: "test",
    });

    try {
      // 1. Actively leased running run must NOT be finalized
      await pool.query(
        `UPDATE agent_runs
         SET status = 'running', lease_owner = 'live-worker', lease_expires_at = NOW() + INTERVAL '30 seconds'
         WHERE id = $1`,
        [activeFixture.runId],
      );
      const activeResult = await repo.failOrCancelAbandonedRun(
        activeFixture.runId,
        { code: "worker_interrupted", message: "Worker stopped" },
      );
      expect(activeResult.transitioned).toBe(false);

      // 2. Expired running run handled via AgentWorkerService.handleJob
      await pool.query(
        `UPDATE conversations SET active_run_id = $1 WHERE id = $2`,
        [expiredFixture.runId, expiredFixture.conversationId],
      );
      await pool.query(
        `UPDATE agent_runs
         SET status = 'running', lease_owner = 'dead-worker', lease_expires_at = NOW() - INTERVAL '5 seconds'
         WHERE id = $1`,
        [expiredFixture.runId],
      );
      await pool.query(
        `INSERT INTO tool_executions (run_id, tool_name, tool_source, idempotency_key, status, started_at)
         VALUES ($1, 'browser.click', 'browser', $2, 'running', NOW())`,
        [expiredFixture.runId, `idem-${randomUUID()}`],
      );
      await pool.query(
        `INSERT INTO agent_interrupts (run_id, conversation_id, user_id, idempotency_key, type, status, title, input_schema, expires_at)
         VALUES ($1, $2, $3, $4, 'approval', 'pending', 'Confirm', '{"fields":[]}'::jsonb, NOW() + INTERVAL '60 seconds')`,
        [
          expiredFixture.runId,
          expiredFixture.conversationId,
          expiredFixture.userId,
          `int-${randomUUID()}`,
        ],
      );

      await workerService.handleJob({
        mock: true,
        kind: "start",
        runId: expiredFixture.runId,
        conversationId: expiredFixture.conversationId,
        userId: expiredFixture.userId,
        graphThreadId: `conv:${expiredFixture.conversationId}`,
      });

      const expRun = await pool.query<{
        status: string;
        lease_owner: string | null;
        lease_expires_at: Date | null;
        error: { code?: string } | null;
      }>(
        "SELECT status, lease_owner, lease_expires_at, error FROM agent_runs WHERE id = $1",
        [expiredFixture.runId],
      );
      expect(expRun.rows[0]?.status).toBe("failed");
      expect(expRun.rows[0]?.lease_owner).toBeNull();
      expect(expRun.rows[0]?.lease_expires_at).toBeNull();
      expect(expRun.rows[0]?.error?.code).toBe("worker_interrupted");

      const expConv = await pool.query<{ active_run_id: string | null }>(
        "SELECT active_run_id FROM conversations WHERE id = $1",
        [expiredFixture.conversationId],
      );
      expect(expConv.rows[0]?.active_run_id).toBeNull();

      const expTool = await pool.query<{ status: string }>(
        "SELECT status FROM tool_executions WHERE run_id = $1",
        [expiredFixture.runId],
      );
      expect(expTool.rows[0]?.status).toBe("failed");

      const expInt = await pool.query<{ status: string }>(
        "SELECT status FROM agent_interrupts WHERE run_id = $1",
        [expiredFixture.runId],
      );
      expect(expInt.rows[0]?.status).toBe("cancelled");

      const expEvents = await pool.query<{
        event_type: string;
        payload: { code?: string; reason?: string };
      }>(
        "SELECT event_type, payload FROM agent_events WHERE run_id = $1 ORDER BY sequence ASC",
        [expiredFixture.runId],
      );
      expect(expEvents.rows.map((e) => e.event_type)).toEqual([
        "interrupt.cancelled",
        "run.failed",
      ]);
      expect(expEvents.rows[1]?.payload.code).toBe("worker_interrupted");

      // 3. Expired running run with cancel_requested_at becomes cancelled
      await pool.query(
        `UPDATE agent_runs
         SET status = 'running',
             lease_owner = 'dead-worker',
             lease_expires_at = NOW() - INTERVAL '5 seconds',
             cancel_requested_at = NOW()
         WHERE id = $1`,
        [cancelledFixture.runId],
      );
      await pool.query(
        `INSERT INTO tool_executions (run_id, tool_name, tool_source, idempotency_key, status, started_at)
         VALUES ($1, 'browser.navigate', 'browser', $2, 'running', NOW())`,
        [cancelledFixture.runId, `idem-${randomUUID()}`],
      );

      const cancelResult = await repo.failOrCancelAbandonedRun(
        cancelledFixture.runId,
        { code: "worker_interrupted", message: "Worker stopped" },
      );
      expect(cancelResult.transitioned).toBe(true);
      expect(cancelResult.status).toBe("cancelled");

      const cancelledTool = await pool.query<{ status: string }>(
        "SELECT status FROM tool_executions WHERE run_id = $1",
        [cancelledFixture.runId],
      );
      expect(cancelledTool.rows[0]?.status).toBe("cancelled");

      // 4. Stalled resume job whose interrupt was already marked completed still finalizes abandoned run
      await pool.query(
        `UPDATE conversations SET active_run_id = $1 WHERE id = $2`,
        [resumeFixture.runId, resumeFixture.conversationId],
      );
      await pool.query(
        `UPDATE agent_runs
         SET status = 'running', lease_owner = 'dead-worker', lease_expires_at = NOW() - INTERVAL '5 seconds'
         WHERE id = $1`,
        [resumeFixture.runId],
      );
      const completedIntId = randomUUID();
      await pool.query(
        `INSERT INTO agent_interrupts (id, run_id, conversation_id, user_id, idempotency_key, type, status, title, input_schema, expires_at)
         VALUES ($1, $2, $3, $4, $5, 'credential', 'completed', 'Login', '{"fields":[]}'::jsonb, NOW() + INTERVAL '60 seconds')`,
        [
          completedIntId,
          resumeFixture.runId,
          resumeFixture.conversationId,
          resumeFixture.userId,
          `int-${randomUUID()}`,
        ],
      );

      await workerService.handleJob({
        mock: true,
        kind: "resume",
        runId: resumeFixture.runId,
        conversationId: resumeFixture.conversationId,
        userId: resumeFixture.userId,
        graphThreadId: `conv:${resumeFixture.conversationId}`,
        interruptId: completedIntId,
      });

      const resRun = await pool.query<{ status: string }>(
        "SELECT status FROM agent_runs WHERE id = $1",
        [resumeFixture.runId],
      );
      expect(resRun.rows[0]?.status).toBe("failed");
    } finally {
      await workerService.stop();
      await activeFixture.cleanup();
      await expiredFixture.cleanup();
      await cancelledFixture.cleanup();
      await resumeFixture.cleanup();
    }
  });

  it("hashes long toolCallIds so tool_executions.idempotency_key stays within varchar(255)", async () => {
    const fixture = await createTestUserAndRun();
    try {
      const registry = new WorkerToolRegistry(repo);
      const longToolCallId = `call_12492566990181884170__thought__${"A".repeat(420)}`;
      let step = 0;

      const model: AgentChatModel = {
        name: "test-long-tool-call-id",
        async invoke() {
          step += 1;
          if (step === 1) {
            return new AIMessage({
              content: "",
              tool_calls: [
                {
                  id: longToolCallId,
                  name: "workspace.get_current_time",
                  args: {},
                },
              ],
            });
          }
          return new AIMessage({ content: "Done." });
        },
      };

      const graph = buildAgentGraph({
        repository: repo,
        toolRegistry: registry,
        model,
        checkpointer: new MemorySaver() as unknown as PostgresSaver,
        maxToolIterations: 5,
        getSignal: () => new AbortController().signal,
      });

      const result = await graph.invoke(
        {
          conversationId: fixture.conversationId,
          runId: fixture.runId,
          userId: fixture.userId,
          messages: [new HumanMessage("Check time")],
          iteration: 0,
          status: "running",
        },
        { configurable: { thread_id: `test-long-id-${randomUUID()}` } },
      );

      expect(result.status).toBe("completed");
      const rows = await pool.query<{
        idempotency_key: string;
        status: string;
      }>(
        "SELECT idempotency_key, status FROM tool_executions WHERE run_id = $1",
        [fixture.runId],
      );
      expect(rows.rows.length).toBe(1);
      expect(rows.rows[0]?.status).toBe("completed");
      expect((rows.rows[0]?.idempotency_key ?? "").length).toBeLessThanOrEqual(
        255,
      );
    } finally {
      await fixture.cleanup();
    }
  });

  it("clears activeBrowserSessionId when a browser tool fails on an errored session", async () => {
    const fixture = await createTestUserAndRun();
    try {
      const staleSessionId = randomUUID();
      const registry = new WorkerToolRegistry(repo).cloneWithExtraTools([
        {
          id: "browser.extract_table",
          name: "browser.extract_table",
          description: "Stub extract_table that simulates HTTP 409 error",
          source: "browser",
          tier: "read",
          timeoutMs: 5_000,
          inputSchema: z.object({}),
          execute: async () => {
            throw new Error(
              'Browser command extract_table failed: HTTP 409 {"message":"Browser session is not accepting commands in status \\"error\\"","error":"Conflict","statusCode":409}',
            );
          },
        },
      ]);

      let step = 0;
      const model: AgentChatModel = {
        name: "test-stale-browser-session",
        async invoke(messages) {
          step += 1;
          if (step === 1) {
            return new AIMessage({
              content: "",
              tool_calls: [
                {
                  id: "call_extract_stale",
                  name: "browser.extract_table",
                  args: {},
                },
              ],
            });
          }
          const last = messages[messages.length - 1];
          expect(String(last?.content)).toContain('"sessionUnavailable":true');
          return new AIMessage({ content: "Need to reopen browser." });
        },
      };

      const graph = buildAgentGraph({
        repository: repo,
        toolRegistry: registry,
        model,
        checkpointer: new MemorySaver() as unknown as PostgresSaver,
        maxToolIterations: 5,
        getSignal: () => new AbortController().signal,
      });

      const result = await graph.invoke(
        {
          conversationId: fixture.conversationId,
          runId: fixture.runId,
          userId: fixture.userId,
          activeBrowserSessionId: staleSessionId,
          messages: [new HumanMessage("Extract table")],
          iteration: 0,
          status: "running",
        },
        { configurable: { thread_id: `test-stale-sess-${randomUUID()}` } },
      );

      expect(result.status).toBe("completed");
      expect(result.activeBrowserSessionId).toBeNull();
    } finally {
      await fixture.cleanup();
    }
  });

  it("workspace.get_source_map fetches the saved source manifest via internal API", async () => {
    const sourceId = randomUUID();
    const userId = randomUUID();
    const originalFetch = globalThis.fetch;
    let requestedUrl = "";
    let requestedSecret = "";

    globalThis.fetch = (async (
      input: RequestInfo | URL,
      init?: RequestInit,
    ) => {
      requestedUrl = String(input);
      requestedSecret = new Headers(init?.headers).get("x-worker-secret") ?? "";
      return new Response(
        JSON.stringify({
          sourceId,
          packId: "web-dynamic",
          version: "1.0.1",
          name: { fa: "فرایتو", en: "Fryto" },
          baseUrl: "https://example.test",
          timezone: "Asia/Tehran",
          defaultCurrency: "TOMAN",
          authType: "user_pass",
          readOnly: true,
          routes: [
            {
              routeId: "transactions",
              pathPattern: "/finance/transactions",
              label: { fa: "تراکنش‌ها", en: "Transactions" },
              queryParams: ["status"],
              requiresAuth: true,
              backingEndpoints: ["/api/v1/entries"],
            },
          ],
          capabilities: [
            {
              capabilityId: "list_entries",
              title: { fa: "ورودی‌ها", en: "Entries" },
              description: "List entries",
              mutating: false,
              httpMethod: "GET",
              endpointPath: "/api/v1/entries",
              itemsPath: "items",
              parameters: [],
              unit: "TOMAN",
              cacheTtlSeconds: 300,
              recommendedWidgets: ["data_table"],
            },
          ],
          docs: [],
          examplePrompts: [],
        }),
        { status: 200, headers: { "content-type": "application/json" } },
      );
    }) as typeof fetch;

    try {
      const tools = createLiveWorkerTools(
        "http://127.0.0.1:10076/api",
        "secret-123",
      );
      const getSourceMapTool = tools.find(
        (tool) => tool.id === "workspace.get_source_map",
      );
      expect(getSourceMapTool).toBeDefined();

      const output = await getSourceMapTool?.execute(
        { sourceId },
        {
          runId: randomUUID(),
          userId,
          signal: new AbortController().signal,
        },
      );

      expect(requestedUrl).toBe(
        `http://127.0.0.1:10076/api/internal/sources/${sourceId}/manifest?userId=${userId}`,
      );
      expect(requestedSecret).toBe("secret-123");
      expect(output?.sourceId).toBe(sourceId);
      expect(output?.version).toBe("1.0.1");
      expect((output?.routes as unknown[])?.length).toBe(1);
      expect((output?.capabilities as unknown[])?.length).toBe(1);
    } finally {
      globalThis.fetch = originalFetch;
    }
  });

  it("forwards normalized MCP JSON Schema and prioritizes connected MCP tools in system prompt", () => {
    const schema = normalizeMcpJsonSchema({
      $schema: "https://json-schema.org/draft/2020-12/schema",
      properties: {
        mode: { type: "string", enum: ["list", "summary", "tips_balances"] },
        site_id: { type: "string" },
      },
      required: ["mode"],
    });
    expect(schema.$schema).toBeUndefined();
    expect(schema.type).toBe("object");
    expect(Object.keys(schema.properties as Record<string, unknown>)).toEqual([
      "mode",
      "site_id",
    ]);

    const registry = new WorkerToolRegistry(repo).cloneWithExtraTools([
      {
        id: "mcp.falak.sales_day_closes",
        name: "mcp.falak.sales_day_closes",
        description: "Read daily sales closes or tip pool balances",
        source: "mcp",
        tier: "read",
        timeoutMs: 20_000,
        inputSchema: z.record(z.string(), z.unknown()),
        rawParameters: schema,
        execute: async () => ({}),
      },
    ]);
    const toolDescriptor = registry
      .toOpenAiTools()
      .find((t) => t.function.name === "mcp.falak.sales_day_closes");
    expect(toolDescriptor?.function.parameters).toEqual(schema);

    const sysMsg = buildSystemMessage(null, [
      {
        fullName: "mcp.falak.sales_day_closes",
        serverId: randomUUID(),
        serverSlug: "falak",
        toolName: "sales_day_closes",
        description: "Read daily sales closes or tip pool balances",
        inputSchema: schema,
        requireApproval: false,
      },
    ]);
    const content = String(sysMsg.content);
    expect(content).toContain("0. CONNECTED MCP FAST PATH");
    expect(content).toContain("mcp.falak.sales_day_closes");
    expect(content).toContain("tip pool balances");
    expect(content).toContain("18. Tool efficiency:");
  });

  it("compacts duplicated MCP content when it matches structuredContent", () => {
    const exact = compactMcpToolOutput({
      untrusted: true,
      source: "mcp",
      server: "falak-mcp",
      tool: "whoami",
      data: {
        isError: false,
        structuredContent: { a: 1, nested: { x: 2, y: 3 } },
        content: [
          {
            type: "text",
            text: JSON.stringify({ nested: { y: 3, x: 2 }, a: 1 }),
          },
        ],
      },
    });
    expect(exact.data).toEqual({
      isError: false,
      structuredContent: { a: 1, nested: { x: 2, y: 3 } },
    });

    const mismatch = compactMcpToolOutput({
      untrusted: true,
      source: "mcp",
      server: "falak-mcp",
      tool: "search",
      data: {
        structuredContent: { total: 5 },
        content: [{ type: "text", text: JSON.stringify({ total: 6 }) }],
      },
    });
    expect((mismatch.data as Record<string, unknown>).content).toBeDefined();

    const multiBlock = compactMcpToolOutput({
      source: "mcp",
      data: {
        structuredContent: { total: 5 },
        content: [
          { type: "text", text: JSON.stringify({ total: 5 }) },
          { type: "text", text: "Extra note" },
        ],
      },
    });
    expect((multiBlock.data as Record<string, unknown>).content).toBeDefined();

    const noStructured = compactMcpToolOutput({
      source: "mcp",
      data: {
        content: [{ type: "text", text: "plain text" }],
      },
    });
    expect(
      (noStructured.data as Record<string, unknown>).content,
    ).toBeDefined();

    const nonMcp = {
      source: "internal",
      data: {
        structuredContent: { a: 1 },
        content: [{ type: "text", text: JSON.stringify({ a: 1 }) }],
      },
    };
    expect(compactMcpToolOutput(nonMcp)).toBe(nonMcp);
  });

  it("streams batched message.delta events and resets preamble on tool calls", async () => {
    const ctx = await createTestUserAndRun();
    try {
      await repo.acquireRunLease(ctx.runId, "stream-test-worker", 30_000);
      let callCount = 0;
      const streamingModel: AgentChatModel = {
        name: "stream-mock",
        async invoke() {
          throw new Error("should use stream");
        },
        async stream(_messages, options) {
          callCount += 1;
          if (callCount === 1) {
            await options?.onTextDelta?.(
              "Checking the latest values right now. Let me fetch the data first. ",
            );
            return new AIMessage({
              content: "",
              tool_calls: [
                {
                  id: "call_calc_stream_1",
                  name: "workspace.calculate",
                  args: { op: "add", a: 10, b: 5 },
                },
              ],
            });
          }
          const partA =
            "The final total computed from the tool output is exactly ";
          const partB =
            "fifteen (15) with all checks verified across the dataset.";
          await options?.onTextDelta?.(partA);
          await options?.onTextDelta?.(partB);
          return new AIMessage({ content: partA + partB });
        },
      };

      const graph = buildAgentGraph({
        repository: repo,
        toolRegistry: new WorkerToolRegistry(repo),
        model: streamingModel,
        checkpointer: new MemorySaver() as unknown as PostgresSaver,
        maxToolIterations: 5,
        getSignal: () => new AbortController().signal,
      });

      await graph.invoke(
        {
          conversationId: ctx.conversationId,
          runId: ctx.runId,
          userId: ctx.userId,
          messages: [new HumanMessage("Add 10 and 5")],
          iteration: 0,
          status: "running",
        },
        { configurable: { thread_id: `stream:${ctx.runId}` } },
      );

      const evRes = await pool.query<{
        event_type: string;
        payload: Record<string, unknown>;
      }>(
        `SELECT event_type, payload FROM agent_events WHERE run_id = $1 ORDER BY sequence ASC`,
        [ctx.runId],
      );
      const msgEvents = evRes.rows.filter((r) =>
        r.event_type.startsWith("message."),
      );
      expect(msgEvents.map((e) => e.event_type)).toEqual([
        "message.started",
        "message.delta",
        "message.completed",
        "message.started",
        "message.delta",
        "message.delta",
        "message.completed",
      ]);
      expect(msgEvents[2]?.payload.length).toBe(0);
      expect(
        `${String(msgEvents[4]?.payload.delta)}${String(msgEvents[5]?.payload.delta)}`,
      ).toBe(
        "The final total computed from the tool output is exactly fifteen (15) with all checks verified across the dataset.",
      );
      expect(msgEvents[6]?.payload.length).toBe(
        "The final total computed from the tool output is exactly fifteen (15) with all checks verified across the dataset."
          .length,
      );
    } finally {
      await ctx.cleanup();
    }
  });

  it("runs contiguous read-only tool calls in parallel while preserving ToolMessage order", async () => {
    const ctx = await createTestUserAndRun();
    try {
      await repo.acquireRunLease(ctx.runId, "parallel-test-worker", 30_000);
      let inFlight = 0;
      let maxInFlight = 0;
      const seenOrder: string[] = [];

      const registry = new WorkerToolRegistry(repo).cloneWithExtraTools([
        {
          id: "test.slow_read",
          name: "test.slow_read",
          description: "Slow read tool for concurrency test",
          source: "mcp",
          tier: "read",
          timeoutMs: 5_000,
          inputSchema: z.object({ id: z.string(), delayMs: z.number() }),
          execute: async (input) => {
            inFlight += 1;
            if (inFlight > maxInFlight) maxInFlight = inFlight;
            await new Promise((resolve) => setTimeout(resolve, input.delayMs));
            inFlight -= 1;
            return { id: input.id };
          },
        },
      ]);

      let turn = 0;
      const model: AgentChatModel = {
        name: "parallel-mock",
        async invoke(messages) {
          turn += 1;
          if (turn === 1) {
            return new AIMessage({
              content: "",
              tool_calls: [
                {
                  id: "c1",
                  name: "test.slow_read",
                  args: { id: "first", delayMs: 80 },
                },
                {
                  id: "c2",
                  name: "test.slow_read",
                  args: { id: "second", delayMs: 20 },
                },
                {
                  id: "c3",
                  name: "test.slow_read",
                  args: { id: "third", delayMs: 50 },
                },
              ],
            });
          }
          for (const msg of messages) {
            if (msg._getType() === "tool") {
              seenOrder.push(String(msg.content));
            }
          }
          return new AIMessage({ content: "Done." });
        },
      };

      const graph = buildAgentGraph({
        repository: repo,
        toolRegistry: registry,
        model,
        checkpointer: new MemorySaver() as unknown as PostgresSaver,
        maxToolIterations: 5,
        getSignal: () => new AbortController().signal,
      });

      await graph.invoke(
        {
          conversationId: ctx.conversationId,
          runId: ctx.runId,
          userId: ctx.userId,
          messages: [new HumanMessage("Fetch three items")],
          iteration: 0,
          status: "running",
        },
        { configurable: { thread_id: `parallel:${ctx.runId}` } },
      );

      expect(maxInFlight).toBe(3);
      expect(seenOrder).toEqual([
        JSON.stringify({ id: "first" }),
        JSON.stringify({ id: "second" }),
        JSON.stringify({ id: "third" }),
      ]);
    } finally {
      await ctx.cleanup();
    }
  });

  it("strips provider thought signatures from event toolCallId values", () => {
    expect(sanitizeEventToolCallId("call_12345")).toBe("call_12345");
    expect(
      sanitizeEventToolCallId(`call_98765__thought__${"A".repeat(2000)}`),
    ).toBe("call_98765");

    const veryLong = `call_${"x".repeat(300)}`;
    const first = sanitizeEventToolCallId(veryLong);
    const second = sanitizeEventToolCallId(veryLong);
    expect(first).toBe(second);
    expect(first.length).toBeLessThanOrEqual(128);
  });
});
