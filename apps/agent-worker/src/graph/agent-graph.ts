import { randomUUID } from "node:crypto";
import {
  AIMessage,
  type BaseMessage,
  ToolMessage,
} from "@langchain/core/messages";
import {
  Annotation,
  END,
  messagesStateReducer,
  START,
  StateGraph,
} from "@langchain/langgraph";
import type { PostgresSaver } from "@langchain/langgraph-checkpoint-postgres";

import type { RunRepository } from "../db/run-repository.js";
import type { AgentChatModel } from "../llm/model-provider.js";
import type { WorkerToolRegistry } from "../tools/registry.js";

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

export interface AgentGraphDeps {
  repository: RunRepository;
  toolRegistry: WorkerToolRegistry;
  model: AgentChatModel;
  checkpointer: PostgresSaver;
  maxToolIterations: number;
  getSignal: (runId: string) => AbortSignal;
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
    const response = await deps.model.invoke(state.messages, { signal });
    const nextIteration = state.iteration + 1;
    const hasToolCalls =
      Array.isArray(response.tool_calls) && response.tool_calls.length > 0;

    if (!hasToolCalls) {
      const text = messageText(response);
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
      messages: [response],
      iteration: nextIteration,
      completedSteps: [`reasoning_${nextIteration}`],
      status: hasToolCalls ? "running" : "completed",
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
          userId: state.userId,
          toolName: call.name,
          idempotencyKey,
          rawArgs: call.args ?? {},
          signal,
        });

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
      completedSteps: [`tools_${state.iteration}`],
    };
  };

  const routeAfterReasoning = (state: AgentGraphStateType) => {
    const lastMessage = state.messages[state.messages.length - 1];
    const hasToolCalls =
      lastMessage instanceof AIMessage &&
      Array.isArray(lastMessage.tool_calls) &&
      lastMessage.tool_calls.length > 0;
    if (hasToolCalls && state.iteration < deps.maxToolIterations) {
      return "execute_tools";
    }
    return END;
  };

  return new StateGraph(AgentGraphState)
    .addNode("load_context", loadContextNode)
    .addNode("agent_reasoning", agentReasoningNode)
    .addNode("execute_tools", executeToolsNode)
    .addEdge(START, "load_context")
    .addEdge("load_context", "agent_reasoning")
    .addConditionalEdges("agent_reasoning", routeAfterReasoning, [
      "execute_tools",
      END,
    ])
    .addEdge("execute_tools", "agent_reasoning")
    .compile({ checkpointer: deps.checkpointer });
}
