import { z } from "zod";

export const McpTransportTypeSchema = z.enum(["streamable_http", "sse"]);
export type McpTransportType = z.infer<typeof McpTransportTypeSchema>;

export const McpServerScopeSchema = z.enum(["global", "user"]);
export type McpServerScope = z.infer<typeof McpServerScopeSchema>;

export const McpConnectionStatusSchema = z.enum([
  "connected",
  "disconnected",
  "error",
]);
export type McpConnectionStatus = z.infer<typeof McpConnectionStatusSchema>;

export const McpDiscoveredToolSchema = z.object({
  name: z.string().min(1).max(128),
  description: z.string().max(1000).default(""),
  inputSchema: z.record(z.string(), z.unknown()).default({}),
});
export type McpDiscoveredTool = z.infer<typeof McpDiscoveredToolSchema>;

export const McpServerSchema = z.object({
  id: z.string().uuid(),
  name: z.string().min(1).max(160),
  slug: z.string().min(1).max(64),
  description: z.string().nullable(),
  scope: McpServerScopeSchema,
  ownerUserId: z.string().uuid().nullable(),
  transport: McpTransportTypeSchema,
  url: z.string().min(1).max(500),
  enabled: z.boolean(),
  allowedTools: z.array(z.string()).nullable(),
  createdAt: z.string().min(1),
  updatedAt: z.string().min(1),
});
export type McpServer = z.infer<typeof McpServerSchema>;

export const CreateMcpServerRequestSchema = z.object({
  name: z.string().trim().min(1).max(160),
  slug: z
    .string()
    .trim()
    .toLowerCase()
    .min(2)
    .max(64)
    .regex(
      /^[a-z0-9][a-z0-9_-]*$/,
      "Slug must contain lowercase letters, digits, underscores, or hyphens",
    ),
  description: z.string().trim().max(500).optional(),
  scope: McpServerScopeSchema.optional().default("user"),
  transport: McpTransportTypeSchema.optional().default("streamable_http"),
  url: z.string().trim().url().max(500),
  allowedTools: z.array(z.string().trim().min(1).max(128)).max(100).optional(),
  authHeaderName: z.string().trim().min(1).max(100).optional(),
  authToken: z.string().trim().min(1).max(4096).optional(),
});
export type CreateMcpServerRequest = z.infer<
  typeof CreateMcpServerRequestSchema
>;

export const McpConnectionSchema = z.object({
  id: z.string().uuid(),
  serverId: z.string().uuid(),
  serverSlug: z.string().min(1).optional(),
  serverName: z.string().min(1).optional(),
  userId: z.string().uuid(),
  status: McpConnectionStatusSchema,
  hasCredential: z.boolean(),
  tokenHint: z.string().nullable(),
  discoveredTools: z.array(McpDiscoveredToolSchema),
  lastHealthCheckAt: z.string().nullable(),
  lastError: z.string().nullable(),
  createdAt: z.string().min(1),
  updatedAt: z.string().min(1),
});
export type McpConnection = z.infer<typeof McpConnectionSchema>;

export const ConnectMcpServerRequestSchema = z.object({
  authHeaderName: z.string().trim().min(1).max(100).optional(),
  authToken: z.string().trim().min(1).max(4096).optional(),
});
export type ConnectMcpServerRequest = z.infer<
  typeof ConnectMcpServerRequestSchema
>;

export const InvokeMcpToolRequestSchema = z.object({
  args: z.record(z.string(), z.unknown()).default({}),
});
export type InvokeMcpToolRequest = z.infer<typeof InvokeMcpToolRequestSchema>;

export const ToolPermissionSchema = z.object({
  id: z.string().uuid(),
  userId: z.string().uuid(),
  toolPattern: z.string().min(1).max(160),
  allowed: z.boolean(),
  requireApproval: z.boolean(),
  createdAt: z.string().min(1),
  updatedAt: z.string().min(1),
});
export type ToolPermission = z.infer<typeof ToolPermissionSchema>;

export const UpsertToolPermissionRequestSchema = z.object({
  toolPattern: z.string().trim().min(1).max(160),
  allowed: z.boolean(),
  requireApproval: z.boolean().optional().default(false),
});
export type UpsertToolPermissionRequest = z.infer<
  typeof UpsertToolPermissionRequestSchema
>;

export const PermittedMcpToolSchema = z.object({
  fullName: z.string().min(1),
  serverId: z.string().uuid(),
  serverSlug: z.string().min(1),
  toolName: z.string().min(1),
  description: z.string(),
  inputSchema: z.record(z.string(), z.unknown()),
  requireApproval: z.boolean(),
});
export type PermittedMcpTool = z.infer<typeof PermittedMcpToolSchema>;
