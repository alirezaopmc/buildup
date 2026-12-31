import { z } from "zod";

import { AggregateSpecSchema } from "./aggregation.js";
import {
  CapabilityDefinitionSchema,
  DataModeSchema,
  LocaleSchema,
  LocalizedTextSchema,
  SiteMapRouteSchema,
  SourceAuthTypeSchema,
  SourceDocEntrySchema,
  SourceStatusSchema,
} from "./domain-pack.js";
import { WidgetSpecSchema } from "./widget-spec.js";

export const UserRoleSchema = z.enum(["user", "manager", "admin"]);
export type UserRole = z.infer<typeof UserRoleSchema>;

export const UsernameSchema = z
  .string()
  .trim()
  .toLowerCase()
  .min(3)
  .max(32)
  .regex(
    /^[a-z0-9][a-z0-9_.-]{2,31}$/,
    "Username must start with a letter or digit and contain only lowercase letters, digits, underscores, dots, or hyphens",
  );

export const PasswordSchema = z
  .string()
  .min(8, "Password must be at least 8 characters")
  .max(128, "Password must be at most 128 characters")
  .regex(/[a-z]/, "Must contain a lowercase letter")
  .regex(/[A-Z]/, "Must contain an uppercase letter")
  .regex(/[0-9]/, "Must contain a digit");

export const AuthUserSchema = z.object({
  id: z.string().min(1),
  username: z.string().min(1),
  displayName: z.string().min(1),
  email: z.string().email().nullable(),
  role: UserRoleSchema,
  locale: LocaleSchema.default("fa"),
  isActive: z.boolean(),
  lastLoginAt: z.string().nullable(),
  createdAt: z.string().min(1),
  updatedAt: z.string().min(1),
});
export type AuthUser = z.infer<typeof AuthUserSchema>;

export const AuthTokensSchema = z.object({
  tokenType: z.literal("Bearer"),
  accessToken: z.string().min(1),
  refreshToken: z.string().min(1),
  expiresIn: z.number().int().positive(),
});
export type AuthTokens = z.infer<typeof AuthTokensSchema>;

export const SignupRequestSchema = z.object({
  username: UsernameSchema,
  password: PasswordSchema,
  displayName: z.string().trim().min(1).max(120).optional(),
  email: z.string().trim().toLowerCase().email().optional(),
  locale: LocaleSchema.default("fa"),
});
export type SignupRequest = z.infer<typeof SignupRequestSchema>;

export const LoginRequestSchema = z
  .object({
    username: z.string().trim().toLowerCase().min(1).max(64).optional(),
    email: z.string().trim().toLowerCase().email().optional(),
    password: z.string().min(1).max(128),
  })
  .refine((data) => Boolean(data.username || data.email), {
    message: "Either username or email is required",
    path: ["username"],
  });
export type LoginRequest = z.infer<typeof LoginRequestSchema>;

export const RefreshTokenRequestSchema = z.object({
  refreshToken: z.string().min(1),
});
export type RefreshTokenRequest = z.infer<typeof RefreshTokenRequestSchema>;

export const LogoutRequestSchema = z.object({
  refreshToken: z.string().min(1).optional(),
});
export type LogoutRequest = z.infer<typeof LogoutRequestSchema>;

export const ChangePasswordRequestSchema = z.object({
  currentPassword: z.string().min(1).max(128),
  newPassword: PasswordSchema,
});
export type ChangePasswordRequest = z.infer<typeof ChangePasswordRequestSchema>;

export const UpdateProfileRequestSchema = z.object({
  displayName: z.string().trim().min(1).max(120).optional(),
  email: z.string().trim().toLowerCase().email().nullable().optional(),
  locale: LocaleSchema.optional(),
});
export type UpdateProfileRequest = z.infer<typeof UpdateProfileRequestSchema>;

export const AuthResponseSchema = z.object({
  user: AuthUserSchema,
  tokens: AuthTokensSchema,
});
export type AuthResponse = z.infer<typeof AuthResponseSchema>;

export const AuthSessionSchema = z.object({
  id: z.string().min(1),
  familyId: z.string().min(1),
  userAgent: z.string().nullable(),
  ipAddress: z.string().nullable(),
  createdAt: z.string().min(1),
  expiresAt: z.string().min(1),
});
export type AuthSession = z.infer<typeof AuthSessionSchema>;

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
  lastCheckLatencyMs: z.number().int().min(0).nullable().optional(),
  lastCheckStatusCode: z.number().int().min(100).max(599).nullable().optional(),
  lastError: z.string().nullable().optional(),
  hasCredentials: z.boolean().optional(),
  credentialUsernameHint: z.string().nullable().optional(),
  hasAuthState: z.boolean().optional(),
  authStateUpdatedAt: z.string().nullable().optional(),
});
export type SourceSummary = z.infer<typeof SourceSummarySchema>;

export const SourceCredentialsInputSchema = z.object({
  username: z.string().trim().min(1).max(320),
  password: z.string().min(1).max(1024),
});
export type SourceCredentialsInput = z.infer<
  typeof SourceCredentialsInputSchema
>;

export const CreateDynamicSourceRequestSchema = z.object({
  id: z
    .string()
    .trim()
    .toLowerCase()
    .regex(/^[a-z0-9][a-z0-9_-]{1,63}$/)
    .optional(),
  name: LocalizedTextSchema,
  baseUrl: z.string().url().max(2048),
  authType: SourceAuthTypeSchema.default("user_pass"),
  status: SourceStatusSchema.default("configured"),
  packId: z.string().trim().min(1).max(64).default("web-dynamic"),
  credentials: SourceCredentialsInputSchema.optional(),
});
export type CreateDynamicSourceRequest = z.infer<
  typeof CreateDynamicSourceRequestSchema
>;

export const UpdateSourceRequestSchema = z.object({
  name: LocalizedTextSchema.optional(),
  baseUrl: z.string().url().max(2048).optional(),
  authType: SourceAuthTypeSchema.optional(),
  status: SourceStatusSchema.optional(),
  credentials: SourceCredentialsInputSchema.nullable().optional(),
});
export type UpdateSourceRequest = z.infer<typeof UpdateSourceRequestSchema>;

export const SourceManifestDataSchema = z.object({
  routes: z.array(SiteMapRouteSchema).default([]),
  capabilities: z.array(CapabilityDefinitionSchema).default([]),
  docs: z.array(SourceDocEntrySchema).default([]),
});
export type SourceManifestData = z.infer<typeof SourceManifestDataSchema>;

export const SaveSourceMapRequestSchema = z.object({
  manifestVersion: z.string().trim().min(1).max(32).optional(),
  routes: z.array(SiteMapRouteSchema).max(100).default([]),
  capabilities: z.array(CapabilityDefinitionSchema).max(100).default([]),
  docs: z.array(SourceDocEntrySchema).max(50).default([]),
});
export type SaveSourceMapRequest = z.infer<typeof SaveSourceMapRequestSchema>;

export const SourceQueryPaginationSchema = z.object({
  pageParam: z.string().min(1).max(64).default("page"),
  limitParam: z.string().min(1).max(64).optional(),
  limit: z.number().int().positive().max(500).optional(),
  startPage: z.number().int().positive().default(1),
  maxPages: z.number().int().positive().max(25).default(10),
  itemsPath: z.string().min(1).max(128).optional(),
});
export type SourceQueryPagination = z.infer<typeof SourceQueryPaginationSchema>;

export const SourceQueryRequestSchema = z.object({
  path: z.string().min(1).max(2048),
  query: z
    .record(z.string(), z.union([z.string(), z.number(), z.boolean()]))
    .optional(),
  pagination: SourceQueryPaginationSchema.optional(),
  aggregate: AggregateSpecSchema.optional(),
  timeoutMs: z.number().int().positive().max(30_000).optional().default(15_000),
});
export type SourceQueryRequest = z.infer<typeof SourceQueryRequestSchema>;

export const SourceQueryResponseSchema = z.object({
  ok: z.boolean(),
  status: z.enum([
    "ok",
    "needs_reauth",
    "not_json",
    "http_error",
    "network_error",
  ]),
  httpStatus: z.number().int().nullable(),
  url: z.string(),
  contentType: z.string().nullable(),
  pagesFetched: z.number().int().nonnegative(),
  truncated: z.boolean(),
  itemsPath: z.string().nullable(),
  itemCount: z.number().int().nonnegative().nullable(),
  items: z.array(z.record(z.string(), z.unknown())).optional(),
  data: z.unknown().optional(),
  aggregation: z.record(z.string(), z.unknown()).optional(),
  error: z.string().optional(),
});
export type SourceQueryResponse = z.infer<typeof SourceQueryResponseSchema>;

export const SourceCheckResponseSchema = z.object({
  source: SourceSummarySchema,
  reachable: z.boolean(),
  statusCode: z.number().int().min(100).max(599).nullable(),
  latencyMs: z.number().int().min(0),
  error: z.string().nullable(),
  checkedAt: z.string().min(1),
});
export type SourceCheckResponse = z.infer<typeof SourceCheckResponseSchema>;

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
  sourceId: z.string().min(1).nullable(),
  slug: z.string().min(1),
  title: z.string().min(1),
  layoutOrder: z.number().int().min(0),
  isDefault: z.boolean(),
  widgets: z.array(DashboardWidgetRecordSchema).default([]),
});
export type DashboardPage = z.infer<typeof DashboardPageSchema>;

export const CreatePageRequestSchema = z.object({
  sourceId: z.string().min(1).nullable().optional(),
  title: z.string().min(1).max(120),
  slug: z
    .string()
    .min(1)
    .max(80)
    .regex(/^[a-z0-9-]+$/),
  isDefault: z.boolean().optional(),
});
export type CreatePageRequest = z.infer<typeof CreatePageRequestSchema>;

export const UpdatePageRequestSchema = z.object({
  title: z.string().min(1).max(120).optional(),
  isDefault: z.boolean().optional(),
  sourceId: z.string().min(1).nullable().optional(),
});
export type UpdatePageRequest = z.infer<typeof UpdatePageRequestSchema>;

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
