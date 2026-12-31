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
import { buildAgentGraph } from "../src/graph/agent-graph.js";
import type { AgentChatModel } from "../src/llm/model-provider.js";
import {
  fallbackTitleFromMessage,
  generateConversationTitle,
  sanitizeConversationTitle,
} from "../src/llm/model-provider.js";
import { WorkerToolRegistry } from "../src/tools/registry.js";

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
});
