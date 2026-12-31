import { randomUUID } from "node:crypto";
import {
  AIMessage,
  type BaseMessage,
  HumanMessage,
  ToolMessage,
} from "@langchain/core/messages";
import { ChatOpenAI } from "@langchain/openai";

import type { AgentWorkerConfig } from "../config/env.js";
import type { ToolBindingDescriptor } from "../tools/registry.js";

export interface AgentChatModel {
  readonly name: string;
  invoke(
    messages: BaseMessage[],
    options?: { signal?: AbortSignal },
  ): Promise<AIMessage>;
}

function getTextContent(message: BaseMessage | undefined): string {
  if (!message) {
    return "";
  }
  if (typeof message.content === "string") {
    return message.content;
  }
  return message.content
    .map((part) => {
      if (typeof part === "string") {
        return part;
      }
      if (part && typeof part === "object" && "text" in part) {
        return String(part.text);
      }
      return "";
    })
    .join(" ");
}

function parseDelayMs(text: string): number {
  const match = /\[delay:(\d{1,5})\]/i.exec(text);
  if (!match?.[1]) {
    return 0;
  }
  return Math.min(10_000, Number.parseInt(match[1], 10));
}

async function sleepWithAbort(ms: number, signal?: AbortSignal): Promise<void> {
  if (ms <= 0) {
    return;
  }
  if (signal?.aborted) {
    throw new Error("Aborted");
  }
  await new Promise<void>((resolve, reject) => {
    const timer = setTimeout(() => {
      signal?.removeEventListener("abort", onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      clearTimeout(timer);
      reject(new Error("Aborted"));
    };
    signal?.addEventListener("abort", onAbort, { once: true });
  });
}

function parseSimpleCalculation(
  text: string,
): { op: "add" | "sub" | "mul" | "div"; a: number; b: number } | null {
  const match = /(\d+(?:\.\d+)?)\s*([+\-*/])\s*(\d+(?:\.\d+)?)/.exec(text);
  if (!match?.[1] || !match[2] || !match[3]) {
    return null;
  }
  const a = Number.parseFloat(match[1]);
  const b = Number.parseFloat(match[3]);
  const opMap: Record<string, "add" | "sub" | "mul" | "div"> = {
    "+": "add",
    "-": "sub",
    "*": "mul",
    "/": "div",
  };
  const op = opMap[match[2]];
  if (!op || !Number.isFinite(a) || !Number.isFinite(b)) {
    return null;
  }
  return { op, a, b };
}

class MockAgentChatModel implements AgentChatModel {
  readonly name = "mock";

  async invoke(
    messages: BaseMessage[],
    options?: { signal?: AbortSignal },
  ): Promise<AIMessage> {
    let lastHumanIndex = -1;
    for (let i = messages.length - 1; i >= 0; i -= 1) {
      if (messages[i] instanceof HumanMessage) {
        lastHumanIndex = i;
        break;
      }
    }

    const prompt = getTextContent(messages[lastHumanIndex]);
    const delayMs = parseDelayMs(prompt);
    if (delayMs > 0 && lastHumanIndex === messages.length - 1) {
      await sleepWithAbort(delayMs, options?.signal);
    }

    const toolMessagesAfterPrompt = messages
      .slice(lastHumanIndex + 1)
      .filter((msg): msg is ToolMessage => msg instanceof ToolMessage);

    const calledNames = new Set(
      toolMessagesAfterPrompt.map((msg) => msg.name ?? ""),
    );
    const lower = prompt.toLowerCase();
    const calc = parseSimpleCalculation(prompt);
    const wantsCalc = Boolean(calc) || /\b(calc|calculate|sum)\b/i.test(lower);
    const wantsTime = /\b(time|clock|date|utc|timestamp)\b/i.test(lower);

    if (wantsCalc && !calledNames.has("workspace.calculate")) {
      const args = calc ?? { op: "add" as const, a: 2, b: 3 };
      return new AIMessage({
        content: "",
        tool_calls: [
          {
            id: `call_calc_${randomUUID().slice(0, 8)}`,
            name: "workspace.calculate",
            args,
          },
        ],
      });
    }

    if (wantsTime && !calledNames.has("workspace.get_current_time")) {
      return new AIMessage({
        content: "",
        tool_calls: [
          {
            id: `call_time_${randomUUID().slice(0, 8)}`,
            name: "workspace.get_current_time",
            args: {},
          },
        ],
      });
    }

    if (toolMessagesAfterPrompt.length > 0) {
      const summaries = toolMessagesAfterPrompt.map((msg) => {
        const content = getTextContent(msg);
        return `${msg.name ?? "tool"}: ${content}`;
      });
      return new AIMessage({
        content: `Completed task using ${toolMessagesAfterPrompt.length} tool call(s). Results -> ${summaries.join(" | ")}`,
      });
    }

    return new AIMessage({
      content: `Mock assistant response: ${prompt.trim()}`,
    });
  }
}

export function createChatModel(
  config: AgentWorkerConfig,
  tools: ToolBindingDescriptor[],
): AgentChatModel {
  const hasRealKey =
    Boolean(config.openaiApiKey) &&
    config.openaiApiKey !== "your-api-key-here" &&
    !config.openaiApiKey?.startsWith("change-me");

  const useOpenAi =
    config.llmMode === "openai" || (config.llmMode === "auto" && hasRealKey);

  if (!useOpenAi) {
    return new MockAgentChatModel();
  }

  const baseModel = new ChatOpenAI({
    model: config.openaiModel,
    apiKey: config.openaiApiKey,
    useResponsesApi: false,
    temperature: 0,
    configuration: config.openaiBaseUrl
      ? { baseURL: config.openaiBaseUrl }
      : undefined,
  });

  const bound = tools.length > 0 ? baseModel.bindTools(tools) : baseModel;

  return {
    name: `openai:${config.openaiModel}`,
    async invoke(messages, options) {
      const response = await bound.invoke(messages, {
        signal: options?.signal,
      });
      if (response instanceof AIMessage) {
        return response;
      }
      return new AIMessage({ content: getTextContent(response) });
    },
  };
}
