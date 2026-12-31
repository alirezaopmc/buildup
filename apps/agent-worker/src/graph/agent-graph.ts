import { randomUUID } from "node:crypto";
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
  autoLoginAttempted: Annotation<boolean>({
    reducer: (_left, right) => right,
    default: () => false,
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
  deliverSavedSourceCredentials?: (params: {
    userId: string;
    sourceId: string;
    browserSessionId: string;
    usernameSelector?: string;
    passwordSelector?: string;
    submitSelector?: string;
    signal: AbortSignal;
  }) => Promise<SavedSourceCredentialDeliveryResult>;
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
    const response = await deps.model.invoke(modelMessages, { signal });
    const nextIteration = state.iteration + 1;
    const hasToolCalls =
      Array.isArray(response.tool_calls) && response.tool_calls.length > 0;

    const hitIterationLimit =
      hasToolCalls && nextIteration >= deps.maxToolIterations;

    let outgoingMessage: AIMessage = response;

    if (!hasToolCalls || hitIterationLimit) {
      let text = messageText(response);
      if (hitIterationLimit) {
        const fallbackText = `Stopped after reaching the maximum tool iteration limit (${deps.maxToolIterations}). Please review the completed tool steps above or send a follow-up message to continue.`;
        text = fallbackText;
        try {
          const wrapUpResponse = await deps.model.invoke(
            [
              ...modelMessages,
              new HumanMessage(
                `You have reached the maximum tool iteration limit (${deps.maxToolIterations}) for this turn. Do not call any tools. In the same language as the user's messages, provide a concise final response summarizing what you accomplished and found so far, clearly list any remaining steps that were not completed, and let the user know they can send a follow-up message to continue.`,
              ),
            ],
            { signal },
          );
          const wrapUpHasToolCalls =
            Array.isArray(wrapUpResponse.tool_calls) &&
            wrapUpResponse.tool_calls.length > 0;
          const wrapUpText = messageText(wrapUpResponse).trim();
          if (!wrapUpHasToolCalls && wrapUpText.length > 0) {
            text = `${wrapUpText}\n\n---\n_Reached the tool iteration limit (${deps.maxToolIterations}) for this turn. Send a follow-up message to continue._`;
          }
        } catch (err) {
          if (signal.aborted || err instanceof RunCancelledError) {
            throw new RunCancelledError();
          }
          // Keep explicit fallbackText if the wrap-up summary call fails.
        }
        // Persist a text-only AIMessage without unexecuted tool_calls so
        // follow-up turns in this checkpoint never fail provider validation.
        outgoingMessage = new AIMessage({ content: text });
      }
      const messageId = await deps.repository.saveAssistantMessage(
        state.conversationId,
        state.runId,
        text,
      );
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
    const toolMessages: ToolMessage[] = [];
    for (let idx = 0; idx < lastMessage.tool_calls.length; idx += 1) {
      await assertNotCancelled(state.runId);
      const call = lastMessage.tool_calls[idx];
      if (!call) {
        continue;
      }
      const toolCallId = call.id ?? `call_${randomUUID().slice(0, 8)}`;
      const idempotencyKey = `${state.runId}:${state.iteration}:${toolCallId}:${call.name}`;

      await deps.repository.appendEvent(
        state.conversationId,
        state.runId,
        "tool.started",
        {
          toolCallId,
          toolName: call.name,
          idempotencyKey,
        },
      );

      try {
        const res = await deps.toolRegistry.executeIdempotent({
          runId: state.runId,
          conversationId: state.conversationId,
          activeBrowserSessionId: nextBrowserSessionId,
          userId: state.userId,
          toolName: call.name,
          idempotencyKey,
          rawArgs: call.args ?? {},
          signal,
        });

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
            toolCallId,
            toolName: call.name,
            executionId: res.executionId,
            replayed: res.replayed,
            output: res.output,
          },
        );

        toolMessages.push(
          new ToolMessage({
            tool_call_id: toolCallId,
            name: call.name,
            content: JSON.stringify(res.output),
          }),
        );
      } catch (err) {
        const errMessage = err instanceof Error ? err.message : String(err);
        await deps.repository.appendEvent(
          state.conversationId,
          state.runId,
          "tool.failed",
          {
            toolCallId,
            toolName: call.name,
            error: errMessage,
          },
        );
        toolMessages.push(
          new ToolMessage({
            tool_call_id: toolCallId,
            name: call.name,
            content: JSON.stringify({ error: errMessage }),
          }),
        );
      }
    }

    return {
      messages: toolMessages,
      activeBrowserSessionId: nextBrowserSessionId,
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
    const idempotencyKey = `${state.runId}:${state.iteration}:${toolCallId}`;
    const mapped = mapInterruptToolCall(
      call.name,
      call.args,
      state.activeBrowserSessionId,
    );

    let autoLoginAttempted = state.autoLoginAttempted;
    if (
      call.name === "user.request_credential" &&
      state.sourceId &&
      !state.autoLoginAttempted &&
      mapped.browserSessionId &&
      deps.deliverSavedSourceCredentials
    ) {
      autoLoginAttempted = true;
      const callArgs =
        typeof call.args === "object" && call.args !== null
          ? (call.args as Record<string, unknown>)
          : {};
      await deps.repository.appendEvent(
        state.conversationId,
        state.runId,
        "tool.started",
        {
          toolCallId,
          toolName: "source.auto_login",
          idempotencyKey: `${idempotencyKey}:auto_login`,
        },
      );
      const delivery = await deps.deliverSavedSourceCredentials({
        userId: state.userId,
        sourceId: state.sourceId,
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
            toolCallId,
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
          autoLoginAttempted: true,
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
            toolCallId,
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
          autoLoginAttempted: true,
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
            toolCallId,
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
            toolCallId,
            toolName: "source.auto_login",
            error: delivery.error ?? "Auto-login delivery failed",
          },
        );
      } else {
        await deps.repository.appendEvent(
          state.conversationId,
          state.runId,
          "tool.completed",
          {
            toolCallId,
            toolName: "source.auto_login",
            output: { usedSavedCredentials: false, reason: "no_credentials" },
          },
        );
      }
    }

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

    return {
      messages: [
        new ToolMessage({
          tool_call_id: toolCallId,
          name: call.name,
          content: JSON.stringify(safeResume),
        }),
      ],
      autoLoginAttempted,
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
