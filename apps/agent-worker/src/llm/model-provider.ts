import { randomUUID } from "node:crypto";
import { DEFAULT_CONVERSATION_TITLE } from "@buildup/shared";
import {
  AIMessage,
  type AIMessageChunk,
  type BaseMessage,
  HumanMessage,
  SystemMessage,
  ToolMessage,
} from "@langchain/core/messages";
import { ChatOpenAI } from "@langchain/openai";

import { decryptSecret } from "../common/crypto.js";
import { validateExternalBaseUrl } from "../common/url-guard.js";
import type { AgentWorkerConfig } from "../config/env.js";
import type { UserLlmSettingsRow } from "../db/run-repository.js";
import type { ToolBindingDescriptor } from "../tools/registry.js";

export interface AgentModelInvokeOptions {
  signal?: AbortSignal;
}

export interface AgentModelStreamOptions extends AgentModelInvokeOptions {
  onTextDelta?: (delta: string) => void | Promise<void>;
}

export interface AgentChatModel {
  readonly name: string;
  invoke(
    messages: BaseMessage[],
    options?: AgentModelInvokeOptions,
  ): Promise<AIMessage>;
  stream?(
    messages: BaseMessage[],
    options?: AgentModelStreamOptions,
  ): Promise<AIMessage>;
}

function getDeltaText(message: BaseMessage | undefined): string {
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
    .join("");
}

function normalizeToolCallsMessage(
  response: AIMessage,
  canonicalByWireName: Map<string, string>,
): AIMessage {
  if (Array.isArray(response.tool_calls) && response.tool_calls.length > 0) {
    const normalizedCalls = response.tool_calls.map((call) => ({
      ...call,
      name: canonicalByWireName.get(call.name) ?? call.name,
    }));
    const changed = normalizedCalls.some(
      (call, idx) => call.name !== response.tool_calls?.[idx]?.name,
    );
    if (changed) {
      return new AIMessage({
        content: response.content,
        tool_calls: normalizedCalls,
        invalid_tool_calls: response.invalid_tool_calls,
        additional_kwargs: response.additional_kwargs,
        response_metadata: response.response_metadata,
        ...(response.usage_metadata
          ? { usage_metadata: response.usage_metadata }
          : {}),
        ...(response.id ? { id: response.id } : {}),
      });
    }
  }
  return response;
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

    const hasAskTrigger = lower.includes("[ask:question]");
    const hasApproveTrigger = lower.includes("[approve:action]");
    const otpMatch = /\[otp:([0-9a-f-]+):([^:\]]+):([^\]]+)\]/i.exec(prompt);
    const credMatch =
      /\[cred:([0-9a-f-]+):([^:\]]+):([^:\]]+):([^\]]+)\]/i.exec(prompt);
    const mcpMatch = /\[mcp:([a-z0-9_-]+):([a-z0-9_.-]+)\]/i.exec(prompt);
    const hasInterruptTrigger =
      hasAskTrigger ||
      hasApproveTrigger ||
      Boolean(otpMatch) ||
      Boolean(credMatch);

    if (mcpMatch?.[1] && mcpMatch?.[2]) {
      const mcpToolName = `mcp.${mcpMatch[1].toLowerCase()}.${mcpMatch[2]}`;
      if (!calledNames.has(mcpToolName)) {
        return new AIMessage({
          content: "",
          tool_calls: [
            {
              id: `call_mcp_${randomUUID().slice(0, 8)}`,
              name: mcpToolName,
              args: {},
            },
          ],
        });
      }
    }

    if (hasAskTrigger && !calledNames.has("user.ask_question")) {
      return new AIMessage({
        content: "",
        tool_calls: [
          {
            id: `call_ask_${randomUUID().slice(0, 8)}`,
            name: "user.ask_question",
            args: {
              title: "Clarification needed",
              description: "Which environment should I inspect?",
              question: "Environment",
            },
          },
        ],
      });
    }

    if (hasApproveTrigger && !calledNames.has("user.request_approval")) {
      return new AIMessage({
        content: "",
        tool_calls: [
          {
            id: `call_approve_${randomUUID().slice(0, 8)}`,
            name: "user.request_approval",
            args: {
              title: "Approval required",
              description: "Approve exporting monthly report?",
              actionSummary: "Export monthly report",
            },
          },
        ],
      });
    }

    if (
      otpMatch?.[1] &&
      otpMatch[2] &&
      otpMatch[3] &&
      !calledNames.has("user.request_otp")
    ) {
      return new AIMessage({
        content: "",
        tool_calls: [
          {
            id: `call_otp_${randomUUID().slice(0, 8)}`,
            name: "user.request_otp",
            args: {
              title: "Enter OTP",
              description: "Provide the one-time verification code.",
              browserSessionId: otpMatch[1],
              selector: otpMatch[2],
              submitSelector: otpMatch[3],
            },
          },
        ],
      });
    }

    if (
      credMatch?.[1] &&
      credMatch[2] &&
      credMatch[3] &&
      credMatch[4] &&
      !calledNames.has("user.request_credential")
    ) {
      return new AIMessage({
        content: "",
        tool_calls: [
          {
            id: `call_cred_${randomUUID().slice(0, 8)}`,
            name: "user.request_credential",
            args: {
              title: "Sign in required",
              description: "Enter username and password.",
              browserSessionId: credMatch[1],
              usernameSelector: credMatch[2],
              passwordSelector: credMatch[3],
              submitSelector: credMatch[4],
            },
          },
        ],
      });
    }

    if (!hasInterruptTrigger && !mcpMatch) {
      const calc = parseSimpleCalculation(prompt);
      const wantsCalc =
        Boolean(calc) || /\b(calc|calculate|sum)\b/i.test(lower);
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
      content: "Offline test completed.",
    });
  }
}

const TITLE_SYSTEM_PROMPT = [
  "Generate a concise, descriptive conversation title based on the user's first message.",
  "Rules:",
  "- Return ONLY the title text, with no quotes, no prefix (like 'Title:'), no explanation, and no trailing punctuation.",
  "- Use the same language as the user's message.",
  "- Keep it short: 3 to 6 words (maximum 60 characters).",
].join("\n");

const MAX_GENERATED_TITLE_LENGTH = 80;
const FALLBACK_TITLE_LENGTH = 60;

export function fallbackTitleFromMessage(message: string): string {
  const normalized = message.replace(/\s+/g, " ").trim();
  if (!normalized) {
    return DEFAULT_CONVERSATION_TITLE;
  }
  if (normalized.length <= FALLBACK_TITLE_LENGTH) {
    return normalized;
  }
  const sliced = normalized.slice(0, FALLBACK_TITLE_LENGTH);
  const lastSpace = sliced.lastIndexOf(" ");
  const result = (lastSpace > 20 ? sliced.slice(0, lastSpace) : sliced).trim();
  return result || DEFAULT_CONVERSATION_TITLE;
}

export function sanitizeConversationTitle(
  raw: string,
  fallback: string,
): string {
  const firstLine =
    raw
      .split(/\r?\n/)
      .map((line) => line.trim())
      .find((line) => line.length > 0) ?? "";
  let cleaned = firstLine.replace(/\s+/g, " ").trim();
  cleaned = cleaned.replace(/^["'`«»“”]+|["'`«»“”]+$/g, "").trim();
  cleaned = cleaned.replace(/^(?:title|عنوان)\s*[:：]\s*/i, "").trim();
  cleaned = cleaned.replace(/[.!?؟،,:;]+$/g, "").trim();
  cleaned = cleaned.replace(/^["'`«»“”]+|["'`«»“”]+$/g, "").trim();
  cleaned = cleaned.replace(/[.!?؟،,:;]+$/g, "").trim();
  if (!cleaned) {
    return fallback;
  }
  if (cleaned.length <= MAX_GENERATED_TITLE_LENGTH) {
    return cleaned;
  }
  const sliced = cleaned.slice(0, MAX_GENERATED_TITLE_LENGTH);
  const lastSpace = sliced.lastIndexOf(" ");
  const truncated = (
    lastSpace > 20 ? sliced.slice(0, lastSpace) : sliced
  ).trim();
  return truncated || fallback;
}

async function resolveLlmCredentials(
  config: AgentWorkerConfig,
  userSettings: UserLlmSettingsRow | null,
): Promise<{ safeBaseUrl: string; apiKey: string; modelName: string }> {
  let rawBaseUrl: string;
  let apiKey: string;
  let modelName: string;

  if (userSettings) {
    if (!config.secretsEncryptionKey) {
      throw new Error(
        "SECRETS_ENCRYPTION_KEY is not configured in agent-worker.",
      );
    }
    rawBaseUrl = userSettings.base_url;
    apiKey = decryptSecret(
      userSettings.api_key_encrypted,
      config.secretsEncryptionKey,
    );
    modelName = userSettings.model;
  } else if (
    config.llmMode === "auto" &&
    config.openaiBaseUrl &&
    config.openaiApiKey &&
    config.openaiModel
  ) {
    rawBaseUrl = config.openaiBaseUrl;
    apiKey = config.openaiApiKey;
    modelName = config.openaiModel;
  } else {
    throw new Error(
      "LLM_CONFIG_REQUIRED: User has not configured an OpenAI-compatible LLM API URL, API key, and model.",
    );
  }

  const safeBaseUrl = await validateExternalBaseUrl(rawBaseUrl, {
    allowPrivate: config.allowPrivateLlmEndpoints,
  });

  return { safeBaseUrl, apiKey, modelName };
}

export async function generateConversationTitle(
  config: AgentWorkerConfig,
  userSettings: UserLlmSettingsRow | null,
  firstUserMessage: string,
  options?: { signal?: AbortSignal },
): Promise<string> {
  const fallback = fallbackTitleFromMessage(firstUserMessage);
  const trimmedInput = firstUserMessage.trim().slice(0, 2000);
  if (!trimmedInput) {
    return fallback;
  }

  if (config.llmMode === "mock") {
    return fallback;
  }

  let apiKey = "";
  try {
    const resolved = await resolveLlmCredentials(config, userSettings);
    apiKey = resolved.apiKey;
    const model = new ChatOpenAI({
      model: resolved.modelName,
      apiKey: resolved.apiKey,
      useResponsesApi: false,
      temperature: 0,
      configuration: { baseURL: resolved.safeBaseUrl },
    });
    const response = await model.invoke(
      [new SystemMessage(TITLE_SYSTEM_PROMPT), new HumanMessage(trimmedInput)],
      { signal: options?.signal },
    );
    return sanitizeConversationTitle(getTextContent(response), fallback);
  } catch (err) {
    if (err instanceof Error && apiKey && err.message.includes(apiKey)) {
      throw new Error(err.message.split(apiKey).join("[REDACTED]"));
    }
    throw err;
  }
}

export async function createChatModelForUser(
  config: AgentWorkerConfig,
  userSettings: UserLlmSettingsRow | null,
  tools: ToolBindingDescriptor[],
): Promise<AgentChatModel> {
  if (config.llmMode === "mock") {
    return new MockAgentChatModel();
  }

  const { safeBaseUrl, apiKey, modelName } = await resolveLlmCredentials(
    config,
    userSettings,
  );

  const baseModel = new ChatOpenAI({
    model: modelName,
    apiKey,
    useResponsesApi: false,
    temperature: 0,
    maxRetries: 0,
    timeout: 90_000,
    configuration: { baseURL: safeBaseUrl },
  });

  const canonicalByWireName = new Map<string, string>();
  const wireTools = tools.map((tool) => {
    const canonicalName = tool.function.name;
    const wireName = canonicalName.includes(".")
      ? canonicalName.replaceAll(".", "__")
      : canonicalName;
    canonicalByWireName.set(wireName, canonicalName);
    if (wireName === canonicalName) {
      return tool;
    }
    return {
      ...tool,
      function: {
        ...tool.function,
        name: wireName,
      },
    };
  });

  const bound =
    wireTools.length > 0 ? baseModel.bindTools(wireTools) : baseModel;

  const redactError = (err: unknown): never => {
    if (err instanceof Error && apiKey && err.message.includes(apiKey)) {
      throw new Error(err.message.split(apiKey).join("[REDACTED]"));
    }
    throw err;
  };

  return {
    name: `openai:${modelName}`,
    async invoke(messages, options) {
      try {
        const response = await bound.invoke(messages, {
          signal: options?.signal,
        });
        if (response instanceof AIMessage) {
          return normalizeToolCallsMessage(response, canonicalByWireName);
        }
        return new AIMessage({ content: getTextContent(response) });
      } catch (err) {
        return redactError(err);
      }
    },
    async stream(messages, options) {
      try {
        const stream = await bound.stream(messages, {
          signal: options?.signal,
        });
        let accumulated: AIMessageChunk | null = null;
        let sawToolCalls = false;
        for await (const chunk of stream) {
          if (options?.signal?.aborted) {
            throw new Error("Aborted");
          }
          const aiChunk = chunk;
          accumulated = accumulated ? accumulated.concat(aiChunk) : aiChunk;
          if (
            (Array.isArray(aiChunk.tool_call_chunks) &&
              aiChunk.tool_call_chunks.length > 0) ||
            (Array.isArray(aiChunk.tool_calls) &&
              aiChunk.tool_calls.length > 0) ||
            (Array.isArray(accumulated.tool_calls) &&
              accumulated.tool_calls.length > 0)
          ) {
            sawToolCalls = true;
          }
          if (!sawToolCalls && options?.onTextDelta) {
            const delta = getDeltaText(aiChunk);
            if (delta.length > 0) {
              await options.onTextDelta(delta);
            }
          }
        }
        if (!accumulated) {
          return new AIMessage({ content: "" });
        }
        const message = new AIMessage({
          content: accumulated.content,
          tool_calls: accumulated.tool_calls,
          invalid_tool_calls: accumulated.invalid_tool_calls,
          additional_kwargs: accumulated.additional_kwargs,
          response_metadata: accumulated.response_metadata,
          ...(accumulated.usage_metadata
            ? { usage_metadata: accumulated.usage_metadata }
            : {}),
          ...(accumulated.id ? { id: accumulated.id } : {}),
        });
        return normalizeToolCallsMessage(message, canonicalByWireName);
      } catch (err) {
        return redactError(err);
      }
    },
  };
}
