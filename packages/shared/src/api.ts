import { z } from "zod";

import {
  DataModeSchema,
  LocaleSchema,
  LocalizedTextSchema,
  SourceAuthTypeSchema,
  SourceStatusSchema,
} from "./domain-pack.js";
import { WidgetSpecSchema } from "./widget-spec.js";

export const AuthUserSchema = z.object({
  id: z.string().min(1),
  email: z.string().email(),
  displayName: z.string().min(1),
  role: z.enum(["manager", "admin"]),
  locale: LocaleSchema.default("fa"),
});
export type AuthUser = z.infer<typeof AuthUserSchema>;

export const LoginRequestSchema = z.object({
  email: z.string().email(),
  password: z.string().min(1),
});
export type LoginRequest = z.infer<typeof LoginRequestSchema>;

export const SourceSummarySchema = z.object({
  id: z.string().min(1),
  packId: z.string().min(1),
  name: LocalizedTextSchema,
  baseUrl: z.string().url(),
  authType: SourceAuthTypeSchema,
  status: SourceStatusSchema,
  readOnly: z.literal(true),
  manifestVersion: z.string().min(1),
  capabilityCount: z.number().int().min(0),
  routeCount: z.number().int().min(0),
  lastSyncedAt: z.string().nullable(),
});
export type SourceSummary = z.infer<typeof SourceSummarySchema>;

export const CapabilityQueryRequestSchema = z.object({
  params: z.record(z.string(), z.unknown()).default({}),
});
export type CapabilityQueryRequest = z.infer<
  typeof CapabilityQueryRequestSchema
>;

export const CapabilityQueryResponseSchema = z.object({
  sourceId: z.string().min(1),
  capabilityId: z.string().min(1),
  dataMode: DataModeSchema,
  asOf: z.string().min(1),
  payload: z.unknown(),
});
export type CapabilityQueryResponse = z.infer<
  typeof CapabilityQueryResponseSchema
>;

export const AgentRunRequestSchema = z.object({
  sourceId: z.string().min(1),
  pageId: z.string().min(1).optional(),
  threadId: z.string().min(1).optional(),
  prompt: z.string().min(1).max(2000),
  locale: LocaleSchema.default("fa"),
});
export type AgentRunRequest = z.infer<typeof AgentRunRequestSchema>;

export const AgentToolTraceSchema = z.object({
  toolName: z.string().min(1),
  args: z.record(z.string(), z.unknown()),
  dataMode: DataModeSchema.optional(),
  durationMs: z.number().nonnegative(),
});
export type AgentToolTrace = z.infer<typeof AgentToolTraceSchema>;

export const AgentRunResponseSchema = z.object({
  threadId: z.string().min(1),
  message: z.string().min(1),
  model: z.string().min(1),
  widgets: z.array(WidgetSpecSchema),
  toolTraces: z.array(AgentToolTraceSchema),
  refused: z.boolean().default(false),
});
export type AgentRunResponse = z.infer<typeof AgentRunResponseSchema>;

export const AgentThreadMessageSchema = z.object({
  id: z.string().min(1),
  role: z.enum(["user", "assistant"]),
  text: z.string(),
  model: z.string().optional(),
  widgets: z.array(WidgetSpecSchema).optional(),
  toolTraces: z.array(AgentToolTraceSchema).optional(),
  refused: z.boolean().optional(),
  createdAt: z.string().min(1),
});
export type AgentThreadMessage = z.infer<typeof AgentThreadMessageSchema>;

export const AgentThreadSummarySchema = z.object({
  id: z.string().min(1),
  sourceId: z.string().min(1),
  pageId: z.string().min(1).optional(),
  title: z.string().min(1),
  messageCount: z.number().int().min(0),
  createdAt: z.string().min(1),
  updatedAt: z.string().min(1),
});
export type AgentThreadSummary = z.infer<typeof AgentThreadSummarySchema>;

export const AgentThreadSchema = AgentThreadSummarySchema.extend({
  messages: z.array(AgentThreadMessageSchema),
});
export type AgentThread = z.infer<typeof AgentThreadSchema>;

export const DashboardWidgetRecordSchema = z.object({
  id: z.string().min(1),
  pageId: z.string().min(1),
  position: z.number().int().min(0),
  spec: WidgetSpecSchema,
  queryParams: z.record(z.string(), z.unknown()).default({}),
  updatedAt: z.string().min(1),
});
export type DashboardWidgetRecord = z.infer<typeof DashboardWidgetRecordSchema>;

export const DashboardPageSchema = z.object({
  id: z.string().min(1),
  sourceId: z.string().min(1),
  slug: z.string().min(1),
  title: z.string().min(1),
  layoutOrder: z.number().int().min(0),
  isDefault: z.boolean(),
  widgets: z.array(DashboardWidgetRecordSchema).default([]),
});
export type DashboardPage = z.infer<typeof DashboardPageSchema>;

export const CreatePageRequestSchema = z.object({
  sourceId: z.string().min(1),
  title: z.string().min(1).max(120),
  slug: z
    .string()
    .min(1)
    .max(80)
    .regex(/^[a-z0-9-]+$/),
});
export type CreatePageRequest = z.infer<typeof CreatePageRequestSchema>;

export const PinWidgetRequestSchema = z.object({
  spec: WidgetSpecSchema,
  queryParams: z.record(z.string(), z.unknown()).default({}),
  position: z.number().int().min(0).optional(),
});
export type PinWidgetRequest = z.infer<typeof PinWidgetRequestSchema>;

export const UpdateWidgetRequestSchema = z.object({
  position: z.number().int().min(0).optional(),
  spec: WidgetSpecSchema.optional(),
  queryParams: z.record(z.string(), z.unknown()).optional(),
});
export type UpdateWidgetRequest = z.infer<typeof UpdateWidgetRequestSchema>;
