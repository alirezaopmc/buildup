import { createHash, randomUUID } from "node:crypto";
import {
  InterruptFieldSchema,
  type InterruptInputSchemaSpec,
  type InterruptType,
  redactRecord,
} from "@buildup/shared";
import {
  AIMessage,
  type BaseMessage,
  HumanMessage,
  SystemMessage,
  ToolMessage,
} from "@langchain/core/messages";
import {
  Annotation,
  END,
  interrupt,
  messagesStateReducer,
  START,
  StateGraph,
} from "@langchain/langgraph";
import type { PostgresSaver } from "@langchain/langgraph-checkpoint-postgres";

import { withAbort } from "../common/run-errors.js";
import type { RunRepository } from "../db/run-repository.js";
import type { AgentChatModel } from "../llm/model-provider.js";
import {
  INTERRUPT_TOOL_NAMES,
  type WorkerToolRegistry,
} from "../tools/registry.js";

export const AgentGraphState = Annotation.Root({
  conversationId: Annotation<string>(),
  runId: Annotation<string>(),
  userId: Annotation<string>(),
  messages: Annotation<BaseMessage[]>({
    reducer: messagesStateReducer,
    default: () => [],
  }),
  activeBrowserSessionId: Annotation<string | null>({
    reducer: (_left, right) => right,
    default: () => null,
  }),
  sourceId: Annotation<string | null>({
    reducer: (_left, right) => right,
    default: () => null,
  }),
  autoLoginAttemptedKeys: Annotation<string[]>({
    reducer: (left, right) => {
      const merged = new Set(left);
      for (const key of right) {
        if (key) {
          merged.add(key);
        }
      }
      return [...merged];
    },
    default: () => [],
  }),
  currentGoal: Annotation<string>({
    reducer: (_left, right) => right,
    default: () => "",
  }),
  completedSteps: Annotation<string[]>({
    reducer: (left, right) => left.concat(right),
    default: () => [],
  }),
  pendingInterruptId: Annotation<string | null>({
    reducer: (_left, right) => right,
    default: () => null,
  }),
  iteration: Annotation<number>({
    reducer: (_left, right) => right,
    default: () => 0,
  }),
  status: Annotation<string>({
    reducer: (_left, right) => right,
    default: () => "running",
  }),
});

export type AgentGraphStateType = typeof AgentGraphState.State;

export class RunCancelledError extends Error {
  constructor(message = "Run cancelled") {
    super(message);
    this.name = "RunCancelledError";
  }
}

export type SavedSourceCredentialDeliveryResult =
  | {
      delivered: false;
      reason: "no_credentials" | "error";
      error?: string;
      statusCode?: number;
    }
  | {
      delivered: true;
      outcome:
        | "authentication_success"
        | "authentication_failed"
        | "needs_another_input";
      currentUrl: string | null;
      pageTitle: string | null;
    };

export interface AgentGraphDeps {
  repository: RunRepository;
  toolRegistry: WorkerToolRegistry;
  model: AgentChatModel;
  checkpointer: PostgresSaver;
  maxToolIterations: number;
  getSignal: (runId: string) => AbortSignal;
  resolveSourceByUrl?: (params: {
    userId: string;
    browserSessionId: string;
  }) => Promise<{ id: string } | null>;
  deliverSavedSourceCredentials?: (params: {
    userId: string;
    sourceId: string;
    browserSessionId: string;
    usernameSelector?: string;
    passwordSelector?: string;
    submitSelector?: string;
    signal: AbortSignal;
  }) => Promise<SavedSourceCredentialDeliveryResult>;
  saveSourceAuthState?: (params: {
    userId: string;
    sourceId: string;
    browserSessionId: string;
    signal: AbortSignal;
  }) => Promise<void>;
}

function buildIdempotencyKey(parts: string[], suffix?: string): string {
  const joined = parts.join(":");
  const maxBaseLength = 255 - (suffix ? suffix.length + 1 : 0);
  if (joined.length <= maxBaseLength) {
    return suffix ? `${joined}:${suffix}` : joined;
  }
  const digest = createHash("sha256").update(joined).digest("hex").slice(0, 32);
  const prefix = parts
    .slice(0, 2)
    .join(":")
    .slice(0, Math.max(0, maxBaseLength - digest.length - 1));
  const base = prefix ? `${prefix}:${digest}` : digest;
  return suffix ? `${base}:${suffix}` : base;
}

/**
 * Strip provider thinking-signature suffixes (e.g. Gemini `__thought__...`)
 * and cap overly long IDs before emitting `toolCallId` into `agent_events` / SSE.
 * Raw `call.id` is still preserved in LangGraph `ToolMessage`s for provider
 * round-tripping.
 */
export function sanitizeEventToolCallId(rawToolCallId: string): string {
  const thoughtIdx = rawToolCallId.indexOf("__thought__");
  const stripped =
    thoughtIdx >= 0 ? rawToolCallId.slice(0, thoughtIdx) : rawToolCallId;
  const base = stripped.length > 0 ? stripped : rawToolCallId;
  if (base.length <= 128) {
    return base;
  }
  const digest = createHash("sha256")
    .update(rawToolCallId)
    .digest("hex")
    .slice(0, 16);
  return `${base.slice(0, 111)}_${digest}`;
}

function isUnavailableBrowserSessionError(message: string): boolean {
  return (
    /not accepting commands in status/i.test(message) ||
    /session not found/i.test(message) ||
    /cannot accept secret fill/i.test(message) ||
    /no assigned worker/i.test(message) ||
    /no active browser session/i.test(message) ||
    /\bHTTP (404|409|410|503)\b/i.test(message) ||
    /econnrefused|fetch failed/i.test(message)
  );
}

function isUnavailableSessionDeliveryError(result: {
  error?: string;
  statusCode?: number;
}): boolean {
  if (
    result.statusCode === 404 ||
    result.statusCode === 409 ||
    result.statusCode === 410 ||
    result.statusCode === 503
  ) {
    return true;
  }
  return isUnavailableBrowserSessionError(result.error ?? "");
}

function messageText(msg: BaseMessage | undefined): string {
  if (!msg) {
    return "";
  }
  if (typeof msg.content === "string") {
    return msg.content;
  }
  return msg.content
    .map((part) => {
      if (typeof part === "string") {
        return part;
      }
      if (part && typeof part === "object" && "text" in part) {
        return String(part.text);
      }
      return "";
    })
    .join("");
}

function asNonEmptyString(value: unknown): string | undefined {
  if (typeof value !== "string") {
    return undefined;
  }
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : undefined;
}

interface MappedInterruptSpec {
  type: InterruptType;
  title: string;
  description: string | null;
  browserSessionId: string | null;
  inputSchema: InterruptInputSchemaSpec;
}

function mapInterruptToolCall(
  toolName: string,
  rawArgs: unknown,
  fallbackBrowserSessionId: string | null,
): MappedInterruptSpec {
  const args =
    typeof rawArgs === "object" && rawArgs !== null
      ? (rawArgs as Record<string, unknown>)
      : {};
  const description = asNonEmptyString(args.description) ?? null;

  switch (toolName) {
    case "user.ask_question": {
      const question = asNonEmptyString(args.question) ?? "Answer";
      return {
        type: "question",
        title: asNonEmptyString(args.title) ?? "Clarification needed",
        description,
        browserSessionId: null,
        inputSchema: {
          fields: [
            {
              name: "answer",
              label: question,
              type: "text",
              required: true,
            },
          ],
        },
      };
    }
    case "user.request_approval": {
      const actionSummary =
        asNonEmptyString(args.actionSummary) ??
        description ??
        asNonEmptyString(args.title) ??
        "Confirm action";
      return {
        type: "approval",
        title: asNonEmptyString(args.title) ?? "Approval required",
        description,
        browserSessionId: null,
        inputSchema: { actionSummary },
      };
    }
    case "user.request_choice": {
      const choices = Array.isArray(args.choices)
        ? args.choices
            .map((choice) => asNonEmptyString(choice))
            .filter((choice): choice is string => Boolean(choice))
        : [];
      return {
        type: "choice",
        title: asNonEmptyString(args.title) ?? "Choose an option",
        description,
        browserSessionId: null,
        inputSchema: { choices },
      };
    }
    case "user.request_form": {
      const parsedFields = Array.isArray(args.fields)
        ? args.fields
            .map((field) => InterruptFieldSchema.safeParse(field))
            .filter((res) => res.success)
            .map((res) => res.data)
        : [];
      return {
        type: "form",
        title: asNonEmptyString(args.title) ?? "Additional details required",
        description,
        browserSessionId: null,
        inputSchema: { fields: parsedFields },
      };
    }
    case "user.request_otp": {
      const selector = asNonEmptyString(args.selector);
      const submitSelector = asNonEmptyString(args.submitSelector);
      const browserSessionId =
        asNonEmptyString(args.browserSessionId) ?? fallbackBrowserSessionId;
      return {
        type: "otp",
        title: asNonEmptyString(args.title) ?? "Enter OTP",
        description,
        browserSessionId,
        inputSchema: {
          fields: [
            {
              name: "otp",
              label: "One-time code",
              type: "otp",
              required: true,
              ...(selector ? { selector } : {}),
            },
          ],
          ...(submitSelector ? { submitSelector } : {}),
        },
      };
    }
    case "user.request_credential": {
      const usernameSelector = asNonEmptyString(args.usernameSelector);
      const passwordSelector = asNonEmptyString(args.passwordSelector);
      const submitSelector = asNonEmptyString(args.submitSelector);
      const browserSessionId =
        asNonEmptyString(args.browserSessionId) ?? fallbackBrowserSessionId;
      return {
        type: "credential",
        title: asNonEmptyString(args.title) ?? "Sign in required",
        description,
        browserSessionId,
        inputSchema: {
          fields: [
            {
              name: "username",
              label: "Username",
              type: "text",
              required: true,
              ...(usernameSelector ? { selector: usernameSelector } : {}),
            },
            {
              name: "password",
              label: "Password",
              type: "password",
              required: true,
              ...(passwordSelector ? { selector: passwordSelector } : {}),
            },
          ],
          ...(submitSelector ? { submitSelector } : {}),
        },
      };
    }
    default:
      throw new Error(`Unsupported interrupt tool: ${toolName}`);
  }
}

const STREAM_FLUSH_INTERVAL_MS = 150;
const STREAM_FLUSH_MIN_CHARS = 48;
const MAX_PARALLEL_READ_TOOLS = 6;

function isParallelSafeReadTool(
  toolRegistry: WorkerToolRegistry,
  toolName: string,
): boolean {
  if (toolName === "workspace.add_source" || toolName.startsWith("browser.")) {
    return false;
  }
  const tool = toolRegistry.get(toolName);
  return Boolean(tool && tool.tier === "read" && tool.source !== "browser");
}

function createStreamingEmitter(params: {
  repository: RunRepository;
  conversationId: string;
  runId: string;
  messageId: string;
}) {
  let started = false;
  let buffer = "";
  let lastFlushAt = 0;

  const ensureStarted = async () => {
    if (!started) {
      started = true;
      await params.repository.appendEvent(
        params.conversationId,
        params.runId,
        "message.started",
        { messageId: params.messageId, role: "assistant" },
      );
    }
  };

  const flush = async (force = false) => {
    if (buffer.length === 0) {
      return;
    }
    const now = Date.now();
    if (
      !force &&
      buffer.length < STREAM_FLUSH_MIN_CHARS &&
      now - lastFlushAt < STREAM_FLUSH_INTERVAL_MS
    ) {
      return;
    }
    const delta = buffer;
    buffer = "";
    lastFlushAt = now;
    await ensureStarted();
    await params.repository.appendEvent(
      params.conversationId,
      params.runId,
      "message.delta",
      { messageId: params.messageId, delta },
    );
  };

  return {
    get started() {
      return started;
    },
    async push(delta: string) {
      if (!delta) {
        return;
      }
      buffer += delta;
      await flush(false);
    },
    async flushAll() {
      await flush(true);
    },
    discard() {
      buffer = "";
    },
  };
}

export function buildAgentGraph(deps: AgentGraphDeps) {
  async function assertNotCancelled(runId: string): Promise<AbortSignal> {
    const signal = deps.getSignal(runId);
    if (signal.aborted || (await deps.repository.isCancelRequested(runId))) {
      throw new RunCancelledError();
    }
    return signal;
  }

  const loadContextNode = async (state: AgentGraphStateType) => {
    await assertNotCancelled(state.runId);
    const lastMessage = state.messages[state.messages.length - 1];
    return {
      currentGoal: messageText(lastMessage).slice(0, 500),
      completedSteps: ["load_context"],
      status: "running",
    };
  };

  function invokeModel(
    messages: BaseMessage[],
    runSignal: AbortSignal,
    onTextDelta?: (delta: string) => void | Promise<void>,
  ) {
    const signal = AbortSignal.any([runSignal, AbortSignal.timeout(90_000)]);
    return withAbort(signal, () =>
      deps.model.stream
        ? deps.model.stream(messages, { signal, onTextDelta })
        : deps.model.invoke(messages, { signal }),
    );
  }

  const agentReasoningNode = async (state: AgentGraphStateType) => {
    const signal = await assertNotCancelled(state.runId);
    // Keep only the latest system prompt at index 0 so older checkpoints never
    // send duplicate SystemMessages to the model.
    const systemMessages = state.messages.filter(
      (msg) => msg instanceof SystemMessage,
    );
    const activeSystem =
      systemMessages.find((msg) => msg.id === "system-instructions") ??
      systemMessages[systemMessages.length - 1];
    const modelMessages = activeSystem
      ? [
          activeSystem,
          ...state.messages.filter((msg) => !(msg instanceof SystemMessage)),
        ]
      : state.messages;

    const streamMessageId = randomUUID();
    const streamer = createStreamingEmitter({
      repository: deps.repository,
      conversationId: state.conversationId,
      runId: state.runId,
      messageId: streamMessageId,
    });
    const response = await invokeModel(modelMessages, signal, (delta) =>
      streamer.push(delta),
    );
    await assertNotCancelled(state.runId);
    const nextIteration = state.iteration + 1;
    const hasToolCalls =
      Array.isArray(response.tool_calls) && response.tool_calls.length > 0;

    const hitIterationLimit =
      hasToolCalls && nextIteration >= deps.maxToolIterations;

    let outgoingMessage: AIMessage = response;
    if (hasToolCalls && !hitIterationLimit && streamer.started) {
      // Clear any streamed preamble text if the model subsequently emitted tool calls.
      streamer.discard();
      await deps.repository.appendEvent(
        state.conversationId,
        state.runId,
        "message.completed",
        { messageId: streamMessageId, length: 0 },
      );
    }

    if (!hasToolCalls || hitIterationLimit) {
      let text = messageText(response);
      let usedStreamer = streamer;
      if (hitIterationLimit) {
        if (streamer.started) {
          streamer.discard();
          await deps.repository.appendEvent(
            state.conversationId,
            state.runId,
            "message.completed",
            { messageId: streamMessageId, length: 0 },
          );
        }
        const fallbackText = `Stopped after reaching the maximum tool iteration limit (${deps.maxToolIterations}). Please review the completed tool steps above or send a follow-up message to continue.`;
        text = fallbackText;
        const wrapUpMessageId = randomUUID();
        const wrapUpStreamer = createStreamingEmitter({
          repository: deps.repository,
          conversationId: state.conversationId,
          runId: state.runId,
          messageId: wrapUpMessageId,
        });
        try {
          const wrapUpResponse = await invokeModel(
            [
              ...modelMessages,
              new HumanMessage(
                `You have reached the maximum tool iteration limit (${deps.maxToolIterations}) for this turn. Do not call any tools. In the same language as the user's messages, provide a concise final response summarizing what you accomplished and found so far, clearly list any remaining steps that were not completed, and let the user know they can send a follow-up message to continue.`,
              ),
            ],
            signal,
            (delta) => wrapUpStreamer.push(delta),
          );
          const wrapUpHasToolCalls =
            Array.isArray(wrapUpResponse.tool_calls) &&
            wrapUpResponse.tool_calls.length > 0;
          const wrapUpText = messageText(wrapUpResponse).trim();
          if (!wrapUpHasToolCalls && wrapUpText.length > 0) {
            const suffix = `\n\n---\n_Reached the tool iteration limit (${deps.maxToolIterations}) for this turn. Send a follow-up message to continue._`;
            text = `${wrapUpText}${suffix}`;
            if (wrapUpStreamer.started) {
              await wrapUpStreamer.push(suffix);
            }
            usedStreamer = wrapUpStreamer;
          } else if (wrapUpStreamer.started) {
            wrapUpStreamer.discard();
            await deps.repository.appendEvent(
              state.conversationId,
              state.runId,
              "message.completed",
              { messageId: wrapUpMessageId, length: 0 },
            );
          }
        } catch (err) {
          if (signal.aborted || err instanceof RunCancelledError) {
            throw new RunCancelledError();
          }
          if (wrapUpStreamer.started) {
            wrapUpStreamer.discard();
            await deps.repository.appendEvent(
              state.conversationId,
              state.runId,
              "message.completed",
              { messageId: wrapUpMessageId, length: 0 },
            );
          }
          // Keep explicit fallbackText if the wrap-up summary call fails.
        }
        // Persist a text-only AIMessage without unexecuted tool_calls so
        // follow-up turns in this checkpoint never fail provider validation.
        outgoingMessage = new AIMessage({ content: text });
      }
      if (
        !text.trim() ||
        /^mock (?:assistant|agent) response\s*:/i.test(text.trim())
      ) {
        throw new Error("INVALID_MODEL_RESPONSE");
      }
      await assertNotCancelled(state.runId);
      const messageId = await deps.repository.saveAssistantMessage(
        state.conversationId,
        state.runId,
        text,
      );
      if (usedStreamer.started) {
        await usedStreamer.flushAll();
        await deps.repository.appendEvent(
          state.conversationId,
          state.runId,
          "message.completed",
          { messageId, length: text.length },
        );
      } else {
        await deps.repository.appendEvent(
          state.conversationId,
          state.runId,
          "message.started",
          { messageId, role: "assistant" },
        );
        if (text.length > 0) {
          await deps.repository.appendEvent(
            state.conversationId,
            state.runId,
            "message.delta",
            { messageId, delta: text },
          );
        }
        await deps.repository.appendEvent(
          state.conversationId,
          state.runId,
          "message.completed",
          { messageId, length: text.length },
        );
      }
    }

    return {
      messages: [outgoingMessage],
      iteration: nextIteration,
      completedSteps: hitIterationLimit
        ? [`reasoning_${nextIteration}`, "iteration_limit_wrap_up"]
        : [`reasoning_${nextIteration}`],
      status: hasToolCalls && !hitIterationLimit ? "running" : "completed",
    };
  };

  const executeToolsNode = async (state: AgentGraphStateType) => {
    const signal = await assertNotCancelled(state.runId);
    const lastMessage = state.messages[state.messages.length - 1];
    if (
      !(lastMessage instanceof AIMessage) ||
      !lastMessage.tool_calls?.length
    ) {
      return { completedSteps: ["execute_tools_empty"] };
    }

    let nextBrowserSessionId = state.activeBrowserSessionId;
    let nextSourceId = state.sourceId;
    const toolMessages: ToolMessage[] = [];

    const executeSingleToolCall = async (
      call: NonNullable<AIMessage["tool_calls"]>[number],
    ): Promise<ToolMessage> => {
      await assertNotCancelled(state.runId);
      const toolCallId = call.id ?? `call_${randomUUID().slice(0, 8)}`;
      const eventToolCallId = sanitizeEventToolCallId(toolCallId);
      const idempotencyKey = buildIdempotencyKey([
        state.runId,
        String(state.iteration),
        toolCallId,
        call.name,
      ]);

      await deps.repository.appendEvent(
        state.conversationId,
        state.runId,
        "tool.started",
        {
          toolCallId: eventToolCallId,
          toolName: call.name,
          idempotencyKey,
        },
      );

      try {
        const res = await deps.toolRegistry.executeIdempotent({
          runId: state.runId,
          conversationId: state.conversationId,
          activeBrowserSessionId: nextBrowserSessionId,
          sourceId: nextSourceId,
          userId: state.userId,
          toolName: call.name,
          idempotencyKey,
          rawArgs: call.args ?? {},
          signal,
        });

        if (
          call.name === "workspace.add_source" &&
          res.output.source &&
          typeof res.output.source === "object"
        ) {
          const addedSource = res.output.source as Record<string, unknown>;
          if (
            typeof addedSource.id === "string" &&
            addedSource.id.trim().length > 0
          ) {
            nextSourceId = addedSource.id.trim();
          }
        }

        if (
          call.name === "browser.open" &&
          typeof res.output.sessionId === "string" &&
          res.output.sessionId.length > 0
        ) {
          nextBrowserSessionId = res.output.sessionId;
          await deps.repository.appendEvent(
            state.conversationId,
            state.runId,
            "browser.session.created",
            {
              sessionId: res.output.sessionId,
              currentUrl: res.output.currentUrl ?? null,
              pageTitle: res.output.pageTitle ?? null,
            },
          );
        } else if (
          call.name === "browser.navigate" ||
          call.name === "browser.click" ||
          call.name === "browser.switch_page"
        ) {
          const eventSessionId =
            typeof res.output.sessionId === "string" &&
            res.output.sessionId.length > 0
              ? res.output.sessionId
              : nextBrowserSessionId;
          if (eventSessionId) {
            await deps.repository.appendEvent(
              state.conversationId,
              state.runId,
              "browser.url.changed",
              {
                sessionId: eventSessionId,
                currentUrl: res.output.currentUrl ?? null,
                pageTitle: res.output.pageTitle ?? null,
              },
            );
          }
        }

        await deps.repository.appendEvent(
          state.conversationId,
          state.runId,
          "tool.completed",
          {
            toolCallId: eventToolCallId,
            toolName: call.name,
            executionId: res.executionId,
            replayed: res.replayed,
            output: res.output,
          },
        );

        return new ToolMessage({
          tool_call_id: toolCallId,
          name: call.name,
          content: JSON.stringify(res.output),
        });
      } catch (err) {
        if (
          err instanceof RunCancelledError ||
          signal.aborted ||
          (await deps.repository.isCancelRequested(state.runId))
        ) {
          throw new RunCancelledError();
        }
        const errMessage = err instanceof Error ? err.message : String(err);
        const clearStaleSession =
          call.name.startsWith("browser.") &&
          call.name !== "browser.open" &&
          isUnavailableBrowserSessionError(errMessage);
        if (clearStaleSession) {
          nextBrowserSessionId = null;
        }
        await deps.repository.appendEvent(
          state.conversationId,
          state.runId,
          "tool.failed",
          {
            toolCallId: eventToolCallId,
            toolName: call.name,
            error: errMessage,
          },
        );
        return new ToolMessage({
          tool_call_id: toolCallId,
          name: call.name,
          content: JSON.stringify(
            clearStaleSession
              ? {
                  error: errMessage,
                  sessionUnavailable: true,
                  hint: "The active browser session is no longer usable. Call browser.open to start a fresh session.",
                }
              : { error: errMessage },
          ),
        });
      }
    };

    const calls = lastMessage.tool_calls;
    let idx = 0;
    while (idx < calls.length) {
      await assertNotCancelled(state.runId);
      const call = calls[idx];
      if (!call) {
        idx += 1;
        continue;
      }
      if (!isParallelSafeReadTool(deps.toolRegistry, call.name)) {
        toolMessages.push(await executeSingleToolCall(call));
        idx += 1;
        continue;
      }
      const parallelBatch: NonNullable<AIMessage["tool_calls"]>[number][] = [
        call,
      ];
      let nextIdx = idx + 1;
      while (
        nextIdx < calls.length &&
        parallelBatch.length < MAX_PARALLEL_READ_TOOLS
      ) {
        const candidate = calls[nextIdx];
        if (
          !candidate ||
          !isParallelSafeReadTool(deps.toolRegistry, candidate.name)
        ) {
          break;
        }
        parallelBatch.push(candidate);
        nextIdx += 1;
      }
      if (parallelBatch.length === 1) {
        toolMessages.push(await executeSingleToolCall(call));
      } else {
        const results = await Promise.all(
          parallelBatch.map((batchCall) => executeSingleToolCall(batchCall)),
        );
        toolMessages.push(...results);
      }
      idx = nextIdx;
    }

    return {
      messages: toolMessages,
      activeBrowserSessionId: nextBrowserSessionId,
      sourceId: nextSourceId,
      completedSteps: [`tools_${state.iteration}`],
    };
  };

  const requestUserInputNode = async (state: AgentGraphStateType) => {
    const signal = await assertNotCancelled(state.runId);
    const lastMessage = state.messages[state.messages.length - 1];
    if (
      !(lastMessage instanceof AIMessage) ||
      !lastMessage.tool_calls?.length
    ) {
      return { completedSteps: ["request_user_input_empty"] };
    }

    const call = lastMessage.tool_calls.find((tc) =>
      INTERRUPT_TOOL_NAMES.has(tc.name),
    );
    if (!call) {
      return { completedSteps: ["request_user_input_empty"] };
    }

    const toolCallId = call.id ?? `call_interrupt_${state.iteration}`;
    const eventToolCallId = sanitizeEventToolCallId(toolCallId);
    const idempotencyKey = buildIdempotencyKey([
      state.runId,
      String(state.iteration),
      toolCallId,
    ]);
    const autoLoginIdempotencyKey = buildIdempotencyKey(
      [state.runId, String(state.iteration), toolCallId],
      "auto_login",
    );
    const mapped = mapInterruptToolCall(
      call.name,
      call.args,
      state.activeBrowserSessionId,
    );

    let effectiveSourceId = state.sourceId;
    const attemptedKeysToAdd: string[] = [];
    if (
      call.name === "user.request_credential" &&
      !effectiveSourceId &&
      mapped.browserSessionId &&
      deps.resolveSourceByUrl
    ) {
      const resolved = await deps
        .resolveSourceByUrl({
          userId: state.userId,
          browserSessionId: mapped.browserSessionId,
        })
        .catch(() => null);
      if (resolved?.id) {
        effectiveSourceId = resolved.id;
      }
    }

    const attemptKey =
      mapped.browserSessionId && effectiveSourceId
        ? `${mapped.browserSessionId}:${effectiveSourceId}`
        : null;

    if (
      call.name === "user.request_credential" &&
      effectiveSourceId &&
      mapped.browserSessionId &&
      attemptKey &&
      !state.autoLoginAttemptedKeys.includes(attemptKey) &&
      deps.deliverSavedSourceCredentials
    ) {
      attemptedKeysToAdd.push(attemptKey);
      const callArgs =
        typeof call.args === "object" && call.args !== null
          ? (call.args as Record<string, unknown>)
          : {};
      await deps.repository.appendEvent(
        state.conversationId,
        state.runId,
        "tool.started",
        {
          toolCallId: eventToolCallId,
          toolName: "source.auto_login",
          idempotencyKey: autoLoginIdempotencyKey,
        },
      );
      const delivery = await deps.deliverSavedSourceCredentials({
        userId: state.userId,
        sourceId: effectiveSourceId,
        browserSessionId: mapped.browserSessionId,
        usernameSelector: asNonEmptyString(callArgs.usernameSelector),
        passwordSelector: asNonEmptyString(callArgs.passwordSelector),
        submitSelector: asNonEmptyString(callArgs.submitSelector),
        signal,
      });

      if (delivery.delivered && delivery.outcome === "authentication_success") {
        const output = {
          usedSavedCredentials: true,
          outcome: delivery.outcome,
          currentUrl: delivery.currentUrl,
          pageTitle: delivery.pageTitle,
          note: "Saved source credentials were submitted securely to the browser session without exposing them to the model. Verify authentication with browser.get_page_info and browser.get_accessibility_tree.",
        };
        await deps.repository.appendEvent(
          state.conversationId,
          state.runId,
          "tool.completed",
          {
            toolCallId: eventToolCallId,
            toolName: "source.auto_login",
            output,
          },
        );
        return {
          messages: [
            new ToolMessage({
              tool_call_id: toolCallId,
              name: call.name,
              content: JSON.stringify(output),
            }),
          ],
          sourceId: effectiveSourceId,
          autoLoginAttemptedKeys: attemptedKeysToAdd,
          pendingInterruptId: null,
          status: "running",
          completedSteps: ["source_auto_login_ok"],
        };
      }

      if (delivery.delivered && delivery.outcome === "needs_another_input") {
        const output = {
          usedSavedCredentials: true,
          outcome: delivery.outcome,
          currentUrl: delivery.currentUrl,
          pageTitle: delivery.pageTitle,
          note: "Saved source credentials were submitted, and the site requests an additional verification step (such as OTP). Inspect the page and call user.request_otp if needed.",
        };
        await deps.repository.appendEvent(
          state.conversationId,
          state.runId,
          "tool.completed",
          {
            toolCallId: eventToolCallId,
            toolName: "source.auto_login",
            output,
          },
        );
        return {
          messages: [
            new ToolMessage({
              tool_call_id: toolCallId,
              name: call.name,
              content: JSON.stringify(output),
            }),
          ],
          sourceId: effectiveSourceId,
          autoLoginAttemptedKeys: attemptedKeysToAdd,
          pendingInterruptId: null,
          status: "running",
          completedSteps: ["source_auto_login_otp"],
        };
      }

      if (delivery.delivered && delivery.outcome === "authentication_failed") {
        await deps.repository.appendEvent(
          state.conversationId,
          state.runId,
          "tool.failed",
          {
            toolCallId: eventToolCallId,
            toolName: "source.auto_login",
            error: "Saved source credentials were rejected by the login form.",
          },
        );
        mapped.description = mapped.description
          ? `${mapped.description} (Saved credentials failed — please enter updated credentials.)`
          : "Saved credentials failed — please enter updated credentials.";
      } else if (!delivery.delivered && delivery.reason === "error") {
        await deps.repository.appendEvent(
          state.conversationId,
          state.runId,
          "tool.failed",
          {
            toolCallId: eventToolCallId,
            toolName: "source.auto_login",
            error: delivery.error ?? "Auto-login delivery failed",
          },
        );
        if (isUnavailableSessionDeliveryError(delivery)) {
          return {
            messages: [
              new ToolMessage({
                tool_call_id: toolCallId,
                name: call.name,
                content: JSON.stringify({
                  usedSavedCredentials: false,
                  error: "SESSION_UNAVAILABLE",
                  note: "The active browser session is no longer available. Call browser.open with the target URL to start a fresh browser session; saved source credentials will be submitted automatically when needed.",
                }),
              }),
            ],
            sourceId: effectiveSourceId,
            activeBrowserSessionId: null,
            autoLoginAttemptedKeys: attemptedKeysToAdd,
            pendingInterruptId: null,
            status: "running",
            completedSteps: ["source_auto_login_session_unavailable"],
          };
        }
      } else {
        await deps.repository.appendEvent(
          state.conversationId,
          state.runId,
          "tool.completed",
          {
            toolCallId: eventToolCallId,
            toolName: "source.auto_login",
            output: { usedSavedCredentials: false, reason: "no_credentials" },
          },
        );
      }
    }

    await assertNotCancelled(state.runId);
    const { interrupt: dbInterrupt, created } =
      await deps.repository.findOrCreatePendingInterrupt({
        runId: state.runId,
        conversationId: state.conversationId,
        userId: state.userId,
        browserSessionId: mapped.browserSessionId,
        idempotencyKey,
        type: mapped.type,
        title: mapped.title,
        description: mapped.description,
        inputSchema: mapped.inputSchema,
      });

    if (created) {
      await deps.repository.appendEvent(
        state.conversationId,
        state.runId,
        "interrupt.created",
        {
          interruptId: dbInterrupt.id,
          type: dbInterrupt.type,
          title: dbInterrupt.title,
          browserSessionId: dbInterrupt.browser_session_id,
        },
      );
      await deps.repository.appendEvent(
        state.conversationId,
        state.runId,
        "run.paused",
        {
          interruptId: dbInterrupt.id,
          type: dbInterrupt.type,
        },
      );
    }

    const resumePayload = interrupt({
      interruptId: dbInterrupt.id,
      type: dbInterrupt.type,
      title: dbInterrupt.title,
    });

    await deps.repository.markInterruptCompleted(dbInterrupt.id);

    const safeResume = redactRecord(
      typeof resumePayload === "object" && resumePayload !== null
        ? (resumePayload as Record<string, unknown>)
        : { value: resumePayload },
    );

    if (
      deps.saveSourceAuthState &&
      effectiveSourceId &&
      mapped.browserSessionId &&
      (mapped.type === "credential" || mapped.type === "otp") &&
      safeResume.outcome === "authentication_success"
    ) {
      await deps
        .saveSourceAuthState({
          userId: state.userId,
          sourceId: effectiveSourceId,
          browserSessionId: mapped.browserSessionId,
          signal,
        })
        .catch(() => undefined);
    }

    return {
      messages: [
        new ToolMessage({
          tool_call_id: toolCallId,
          name: call.name,
          content: JSON.stringify(safeResume),
        }),
      ],
      sourceId: effectiveSourceId,
      autoLoginAttemptedKeys: attemptedKeysToAdd,
      pendingInterruptId: null,
      status: "running",
      completedSteps: [`interrupt_${dbInterrupt.id}`],
    };
  };

  const routeAfterReasoning = (state: AgentGraphStateType) => {
    if (state.iteration >= deps.maxToolIterations) {
      return END;
    }
    const lastMessage = state.messages[state.messages.length - 1];
    if (
      lastMessage instanceof AIMessage &&
      Array.isArray(lastMessage.tool_calls) &&
      lastMessage.tool_calls.length > 0
    ) {
      if (
        lastMessage.tool_calls.some((call) =>
          INTERRUPT_TOOL_NAMES.has(call.name),
        )
      ) {
        return "request_user_input";
      }
      return "execute_tools";
    }
    return END;
  };

  return new StateGraph(AgentGraphState)
    .addNode("load_context", loadContextNode)
    .addNode("agent_reasoning", agentReasoningNode)
    .addNode("execute_tools", executeToolsNode)
    .addNode("request_user_input", requestUserInputNode)
    .addEdge(START, "load_context")
    .addEdge("load_context", "agent_reasoning")
    .addConditionalEdges("agent_reasoning", routeAfterReasoning, [
      "request_user_input",
      "execute_tools",
      END,
    ])
    .addEdge("execute_tools", "agent_reasoning")
    .addEdge("request_user_input", "agent_reasoning")
    .compile({ checkpointer: deps.checkpointer });
}
