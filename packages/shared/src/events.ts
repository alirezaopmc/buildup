import { z } from "zod";

export const AgentEventTypeSchema = z.enum([
  "run.started",
  "run.completed",
  "run.failed",
  "run.paused",
  "conversation.updated",
  "message.started",
  "message.delta",
  "message.completed",
  "tool.started",
  "tool.progress",
  "tool.completed",
  "tool.failed",
  "interrupt.created",
  "interrupt.resolved",
  "interrupt.cancelled",
  "browser.session.created",
  "browser.session.status",
  "browser.url.changed",
  "browser.screenshot.updated",
  "browser.control.requested",
  "browser.control.granted",
  "browser.control.released",
  "browser.control.failed",
]);
export type AgentEventType = z.infer<typeof AgentEventTypeSchema>;

export const AgentEventRecordSchema = z.object({
  id: z.string().uuid(),
  conversationId: z.string().uuid(),
  runId: z.string().uuid(),
  sequence: z.number().int().positive(),
  eventType: AgentEventTypeSchema,
  payload: z.record(z.string(), z.unknown()),
  createdAt: z.string().min(1),
});
export type AgentEventRecord = z.infer<typeof AgentEventRecordSchema>;

export interface AgUiEnvelope {
  type: string;
  eventId: string;
  sequence: number;
  threadId: string;
  runId: string;
  timestamp: string;
  name?: string;
  messageId?: string;
  role?: string;
  delta?: string;
  toolCallId?: string;
  toolCallName?: string;
  result?: unknown;
  message?: string;
  value?: Record<string, unknown>;
}

export function runEventChannel(runId: string): string {
  return `buildup:run:${runId}:events`;
}

export function runCancelChannel(runId: string): string {
  return `buildup:run:${runId}:cancel`;
}

const SENSITIVE_KEY_PATTERN =
  /(password|passcode|otp|secret|token|cookie|authorization|storagestate|storage_state|credential|apikey|api_key|privatekey|private_key)/i;

const MAX_REDACTION_DEPTH = 10;

export function redactSensitiveData(
  value: unknown,
  depth = 0,
  seen: WeakSet<object> = new WeakSet(),
): unknown {
  if (value === null || value === undefined) {
    return value;
  }
  if (typeof value !== "object") {
    return value;
  }
  if (depth >= MAX_REDACTION_DEPTH) {
    return "[TRUNCATED]";
  }
  if (seen.has(value)) {
    return "[CIRCULAR]";
  }
  seen.add(value);

  if (Array.isArray(value)) {
    return value.map((item) => redactSensitiveData(item, depth + 1, seen));
  }

  const out: Record<string, unknown> = {};
  for (const [key, entry] of Object.entries(value as Record<string, unknown>)) {
    if (SENSITIVE_KEY_PATTERN.test(key)) {
      out[key] = "[REDACTED]";
    } else {
      out[key] = redactSensitiveData(entry, depth + 1, seen);
    }
  }
  return out;
}

export function redactRecord(
  value: Record<string, unknown> | null | undefined,
): Record<string, unknown> {
  if (!value) {
    return {};
  }
  return redactSensitiveData(value) as Record<string, unknown>;
}

export function toAgUiEnvelope(event: AgentEventRecord): AgUiEnvelope {
  const safePayload = redactRecord(event.payload);
  const base: AgUiEnvelope = {
    type: "CUSTOM",
    eventId: event.id,
    sequence: event.sequence,
    threadId: event.conversationId,
    runId: event.runId,
    timestamp: event.createdAt,
  };

  switch (event.eventType) {
    case "run.started":
      return { ...base, type: "RUN_STARTED", value: safePayload };
    case "run.completed":
      return { ...base, type: "RUN_FINISHED", value: safePayload };
    case "run.failed":
      return {
        ...base,
        type: "RUN_ERROR",
        message:
          typeof safePayload.message === "string"
            ? safePayload.message
            : typeof safePayload.reason === "string"
              ? safePayload.reason
              : "Run failed",
        value: safePayload,
      };
    case "message.started":
      return {
        ...base,
        type: "TEXT_MESSAGE_START",
        messageId:
          typeof safePayload.messageId === "string"
            ? safePayload.messageId
            : event.runId,
        role:
          typeof safePayload.role === "string" ? safePayload.role : "assistant",
      };
    case "message.delta":
      return {
        ...base,
        type: "TEXT_MESSAGE_CONTENT",
        messageId:
          typeof safePayload.messageId === "string"
            ? safePayload.messageId
            : event.runId,
        delta: typeof safePayload.delta === "string" ? safePayload.delta : "",
      };
    case "message.completed":
      return {
        ...base,
        type: "TEXT_MESSAGE_END",
        messageId:
          typeof safePayload.messageId === "string"
            ? safePayload.messageId
            : event.runId,
        value: safePayload,
      };
    case "tool.started":
      return {
        ...base,
        type: "TOOL_CALL_START",
        toolCallId:
          typeof safePayload.toolCallId === "string"
            ? safePayload.toolCallId
            : event.id,
        toolCallName:
          typeof safePayload.toolName === "string"
            ? safePayload.toolName
            : "unknown",
        value: safePayload,
      };
    case "tool.completed":
    case "tool.failed":
      return {
        ...base,
        type: "TOOL_CALL_RESULT",
        toolCallId:
          typeof safePayload.toolCallId === "string"
            ? safePayload.toolCallId
            : event.id,
        toolCallName:
          typeof safePayload.toolName === "string"
            ? safePayload.toolName
            : "unknown",
        result: safePayload,
      };
    default:
      return {
        ...base,
        type: "CUSTOM",
        name: event.eventType,
        value: safePayload,
      };
  }
}

export const TERMINAL_AGENT_EVENT_TYPES = new Set<AgentEventType>([
  "run.completed",
  "run.failed",
]);
