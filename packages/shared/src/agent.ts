import { z } from "zod";

export const QUEUE_NAMES = {
  AGENT_RUNS: "agent-runs-live",
  MOCK_AGENT_RUNS: "agent-runs-mock",
  BROWSER_JOBS: "browser-jobs",
} as const;

export const AgentRunsQueueNameSchema = z
  .string()
  .trim()
  .min(1)
  .max(128)
  .regex(
    /^[a-zA-Z0-9._-]+$/,
    "AGENT_RUNS_QUEUE_NAME may only contain letters, numbers, '.', '_', and '-'",
  );

// Both processes must resolve the same queue, including when an integration
// test provides a custom queue name on a shared Redis instance.
export function agentRuntimeSettings(env: {
  LLM_MODE: "auto" | "openai" | "mock";
  NODE_ENV: string;
  AGENT_RUNS_QUEUE_NAME: string;
}) {
  const mock = env.LLM_MODE === "mock";
  if (mock && env.NODE_ENV !== "test") {
    throw new Error(
      "LLM_MODE=mock requires NODE_ENV=test. Set LLM_MODE=auto for live requests.",
    );
  }
  return {
    llmMode: env.LLM_MODE,
    agentRunsQueueName: !mock
      ? env.AGENT_RUNS_QUEUE_NAME
      : env.AGENT_RUNS_QUEUE_NAME === QUEUE_NAMES.AGENT_RUNS
        ? QUEUE_NAMES.MOCK_AGENT_RUNS
        : `${env.AGENT_RUNS_QUEUE_NAME}-mock`,
  };
}

export const DEFAULT_CONVERSATION_TITLE = "New conversation";
export const DEFAULT_CONVERSATION_TITLES = [
  DEFAULT_CONVERSATION_TITLE,
  "گفت‌وگوی جدید",
] as const;

export function isDefaultConversationTitle(
  title: string | null | undefined,
): boolean {
  const trimmed = title?.trim() ?? "";
  return (
    !trimmed ||
    DEFAULT_CONVERSATION_TITLES.includes(
      trimmed as (typeof DEFAULT_CONVERSATION_TITLES)[number],
    )
  );
}

export const ConversationStatusSchema = z.enum(["active", "archived"]);
export type ConversationStatus = z.infer<typeof ConversationStatusSchema>;

export const ConversationSchema = z.object({
  id: z.string().uuid(),
  userId: z.string().uuid(),
  title: z.string().min(1).max(200),
  status: ConversationStatusSchema,
  activeRunId: z.string().uuid().nullable(),
  createdAt: z.string().min(1),
  updatedAt: z.string().min(1),
});
export type Conversation = z.infer<typeof ConversationSchema>;

export const CreateConversationRequestSchema = z.object({
  title: z.string().trim().min(1).max(200).optional(),
});
export type CreateConversationRequest = z.infer<
  typeof CreateConversationRequestSchema
>;

export const UpdateConversationRequestSchema = z.object({
  title: z.string().trim().min(1).max(200).optional(),
  status: ConversationStatusSchema.optional(),
});
export type UpdateConversationRequest = z.infer<
  typeof UpdateConversationRequestSchema
>;

export const MessageRoleSchema = z.enum([
  "user",
  "assistant",
  "system",
  "tool",
]);
export type MessageRole = z.infer<typeof MessageRoleSchema>;

export const MessageContentPartSchema = z.discriminatedUnion("type", [
  z.object({
    type: z.literal("text"),
    text: z.string(),
  }),
  z.object({
    type: z.literal("tool_activity"),
    toolExecutionId: z.string().min(1),
    toolName: z.string().min(1),
    status: z.string().min(1),
  }),
  z.object({
    type: z.literal("widget"),
    widgetId: z.string().min(1),
    spec: z.record(z.string(), z.unknown()),
  }),
  z.object({
    type: z.literal("browser_ref"),
    sessionId: z.string().min(1),
    url: z.string().optional(),
  }),
  z.object({
    type: z.literal("interrupt_ref"),
    interruptId: z.string().min(1),
    interruptType: z.string().min(1),
    status: z.string().min(1),
  }),
  z.object({
    type: z.literal("page_ref"),
    pageId: z.string().min(1).optional(),
    slug: z.string().min(1),
    title: z.string().min(1),
    widgetCount: z.number().int().min(0).optional(),
  }),
  z.object({
    type: z.literal("source_ref"),
    sourceId: z.string().min(1),
    name: z.string().min(1),
  }),
]);
export type MessageContentPart = z.infer<typeof MessageContentPartSchema>;

export const MessageSchema = z.object({
  id: z.string().uuid(),
  conversationId: z.string().uuid(),
  role: MessageRoleSchema,
  content: z.array(MessageContentPartSchema),
  runId: z.string().uuid().nullable(),
  createdAt: z.string().min(1),
});
export type Message = z.infer<typeof MessageSchema>;

export const AgentRunStatusSchema = z.enum([
  "queued",
  "running",
  "waiting_for_user",
  "waiting_for_approval",
  "waiting_for_browser",
  "resuming",
  "completed",
  "failed",
  "cancelled",
]);
export type AgentRunStatus = z.infer<typeof AgentRunStatusSchema>;

export const ACTIVE_AGENT_RUN_STATUSES = [
  "queued",
  "running",
  "waiting_for_user",
  "waiting_for_approval",
  "waiting_for_browser",
  "resuming",
] as const satisfies readonly AgentRunStatus[];

export const StartRunOptionsSchema = z.object({
  browserMode: z.enum(["none", "autonomous", "interactive"]).optional(),
  model: z.string().trim().min(1).max(128).optional(),
  sourceId: z.string().trim().min(1).max(128).optional(),
});
export type StartRunOptions = z.infer<typeof StartRunOptionsSchema>;

export const StartRunAttachmentSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1).max(255),
  contentType: z.string().min(1).max(128).optional(),
  artifactKey: z.string().min(1).optional(),
});
export type StartRunAttachment = z.infer<typeof StartRunAttachmentSchema>;

export const StartRunRequestSchema = z.object({
  message: z.string().trim().min(1).max(16_000),
  attachments: z.array(StartRunAttachmentSchema).max(20).optional(),
  options: StartRunOptionsSchema.optional(),
});
export type StartRunRequest = z.infer<typeof StartRunRequestSchema>;

export const StartRunResponseSchema = z.object({
  runId: z.string().uuid(),
  conversationId: z.string().uuid(),
  status: AgentRunStatusSchema,
});
export type StartRunResponse = z.infer<typeof StartRunResponseSchema>;

export const AgentRunSchema = z.object({
  id: z.string().uuid(),
  conversationId: z.string().uuid(),
  userId: z.string().uuid(),
  graphThreadId: z.string().min(1),
  status: AgentRunStatusSchema,
  options: StartRunOptionsSchema.nullable(),
  startedAt: z.string().nullable(),
  completedAt: z.string().nullable(),
  cancelRequestedAt: z.string().nullable(),
  error: z.record(z.string(), z.unknown()).nullable(),
  createdAt: z.string().min(1),
  updatedAt: z.string().min(1),
});
export type AgentRun = z.infer<typeof AgentRunSchema>;

export const ToolSourceSchema = z.enum(["internal", "mcp", "browser"]);
export type ToolSource = z.infer<typeof ToolSourceSchema>;

export const ToolActionTierSchema = z.enum([
  "read",
  "interactive",
  "sensitive",
]);
export type ToolActionTier = z.infer<typeof ToolActionTierSchema>;

export const ToolExecutionStatusSchema = z.enum([
  "pending",
  "running",
  "completed",
  "failed",
  "cancelled",
  "skipped",
]);
export type ToolExecutionStatus = z.infer<typeof ToolExecutionStatusSchema>;

export const ToolExecutionSchema = z.object({
  id: z.string().uuid(),
  runId: z.string().uuid(),
  toolName: z.string().min(1),
  toolSource: ToolSourceSchema,
  idempotencyKey: z.string().min(1),
  input: z.record(z.string(), z.unknown()).nullable(),
  output: z.record(z.string(), z.unknown()).nullable(),
  status: ToolExecutionStatusSchema,
  startedAt: z.string().nullable(),
  completedAt: z.string().nullable(),
  error: z.record(z.string(), z.unknown()).nullable(),
  createdAt: z.string().min(1),
});
export type ToolExecution = z.infer<typeof ToolExecutionSchema>;

export const OutboxStatusSchema = z.enum([
  "pending",
  "processing",
  "processed",
  "failed",
  "dead_letter",
]);
export type OutboxStatus = z.infer<typeof OutboxStatusSchema>;

export const AgentRunJobPayloadSchema = z.object({
  runId: z.string().uuid(),
  conversationId: z.string().uuid(),
  userId: z.string().uuid(),
  graphThreadId: z.string().min(1),
  mock: z.boolean().optional(),
  kind: z.enum(["start", "resume"]).default("start"),
  interruptId: z.string().uuid().optional(),
  resumeMeta: z.record(z.string(), z.unknown()).optional(),
});
export type AgentRunJobPayload = z.infer<typeof AgentRunJobPayloadSchema>;

export const AgentRunDetailSchema = AgentRunSchema.extend({
  toolExecutions: z.array(ToolExecutionSchema),
});
export type AgentRunDetail = z.infer<typeof AgentRunDetailSchema>;
