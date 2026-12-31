import { z } from "zod";

export const InterruptTypeSchema = z.enum([
  "question",
  "form",
  "credential",
  "otp",
  "approval",
  "choice",
  "browser_takeover",
  "browser_resume",
]);
export type InterruptType = z.infer<typeof InterruptTypeSchema>;

export const SECRET_INTERRUPT_TYPES = new Set<InterruptType>([
  "credential",
  "otp",
]);

export const InterruptStatusSchema = z.enum([
  "pending",
  "validating",
  "resolved",
  "resuming",
  "completed",
  "rejected",
  "cancelled",
  "expired",
  "failed",
]);
export type InterruptStatus = z.infer<typeof InterruptStatusSchema>;

export const InterruptFieldTypeSchema = z.enum([
  "text",
  "number",
  "boolean",
  "select",
  "password",
  "otp",
]);
export type InterruptFieldType = z.infer<typeof InterruptFieldTypeSchema>;

export const InterruptFieldSchema = z.object({
  name: z.string().min(1).max(64),
  label: z.string().min(1).max(160),
  type: InterruptFieldTypeSchema,
  required: z.boolean().optional().default(true),
  options: z.array(z.string().min(1)).optional(),
  placeholder: z.string().max(200).optional(),
  selector: z.string().max(500).optional(),
});
export type InterruptField = z.infer<typeof InterruptFieldSchema>;

export const InterruptInputSchemaSpecSchema = z.object({
  fields: z.array(InterruptFieldSchema).optional(),
  choices: z.array(z.string().min(1)).optional(),
  submitSelector: z.string().max(500).optional(),
  actionSummary: z.string().max(500).optional(),
  targetUrl: z.string().max(2048).optional(),
});
export type InterruptInputSchemaSpec = z.infer<
  typeof InterruptInputSchemaSpecSchema
>;

export const AgentInterruptSchema = z.object({
  id: z.string().uuid(),
  runId: z.string().uuid(),
  conversationId: z.string().uuid(),
  userId: z.string().uuid(),
  browserSessionId: z.string().uuid().nullable(),
  type: InterruptTypeSchema,
  status: InterruptStatusSchema,
  title: z.string().min(1).max(255),
  description: z.string().nullable(),
  inputSchema: InterruptInputSchemaSpecSchema,
  responseRef: z.record(z.string(), z.unknown()).nullable(),
  resolvedAt: z.string().nullable(),
  expiresAt: z.string().min(1),
  createdAt: z.string().min(1),
  updatedAt: z.string().min(1),
});
export type AgentInterrupt = z.infer<typeof AgentInterruptSchema>;

export const RespondInterruptRequestSchema = z.object({
  response: z.record(z.string(), z.unknown()),
});
export type RespondInterruptRequest = z.infer<
  typeof RespondInterruptRequestSchema
>;

export const SecretInterruptResponseRequestSchema = z.object({
  fields: z
    .record(z.string().min(1).max(64), z.string().min(1).max(512))
    .refine((obj) => Object.keys(obj).length > 0, {
      message: "At least one secret field is required",
    }),
  submit: z.boolean().optional().default(true),
});
export type SecretInterruptResponseRequest = z.infer<
  typeof SecretInterruptResponseRequestSchema
>;

export const SecretOutcomeSchema = z.enum([
  "authentication_success",
  "authentication_failed",
  "needs_another_input",
]);
export type SecretOutcome = z.infer<typeof SecretOutcomeSchema>;

export const SecretInterruptResponseResultSchema = z.object({
  interruptId: z.string().uuid(),
  runId: z.string().uuid(),
  status: InterruptStatusSchema,
  outcome: SecretOutcomeSchema,
  message: z.string().min(1),
});
export type SecretInterruptResponseResult = z.infer<
  typeof SecretInterruptResponseResultSchema
>;
