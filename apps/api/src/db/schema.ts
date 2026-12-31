import type {
  InterruptInputSchemaSpec,
  McpDiscoveredTool,
  MessageContentPart,
  StartRunOptions,
} from "@buildup/shared";
import { sql } from "drizzle-orm";
import {
  boolean,
  index,
  integer,
  jsonb,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
  varchar,
} from "drizzle-orm/pg-core";

export const users = pgTable("users", {
  id: uuid("id").defaultRandom().primaryKey(),
  username: varchar("username", { length: 32 }).notNull().unique(),
  email: varchar("email", { length: 255 }).unique(),
  displayName: varchar("display_name", { length: 120 }).notNull(),
  passwordHash: text("password_hash").notNull(),
  role: varchar("role", { length: 20 }).notNull().default("user"),
  locale: varchar("locale", { length: 5 }).notNull().default("fa"),
  isActive: boolean("is_active").notNull().default(true),
  tokenVersion: integer("token_version").notNull().default(0),
  lastLoginAt: timestamp("last_login_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
});

export const refreshTokens = pgTable(
  "refresh_tokens",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    familyId: uuid("family_id").notNull(),
    tokenHash: varchar("token_hash", { length: 64 }).notNull().unique(),
    userAgent: varchar("user_agent", { length: 512 }),
    ipAddress: varchar("ip_address", { length: 64 }),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    revokedAt: timestamp("revoked_at", { withTimezone: true }),
    replacedByTokenId: uuid("replaced_by_token_id"),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    index("refresh_tokens_user_id_idx").on(table.userId),
    index("refresh_tokens_family_id_idx").on(table.familyId),
  ],
);

export const authAuditLogs = pgTable(
  "auth_audit_logs",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    userId: uuid("user_id").references(() => users.id, {
      onDelete: "set null",
    }),
    username: varchar("username", { length: 32 }),
    action: varchar("action", { length: 64 }).notNull(),
    outcome: varchar("outcome", { length: 16 }).notNull(),
    ipAddress: varchar("ip_address", { length: 64 }),
    userAgent: varchar("user_agent", { length: 512 }),
    metadata: jsonb("metadata").$type<Record<string, unknown>>(),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    index("auth_audit_logs_user_id_idx").on(table.userId),
    index("auth_audit_logs_created_at_idx").on(table.createdAt),
  ],
);

// --- Phase 1: Agent Foundation ---

export const conversations = pgTable(
  "conversations",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    title: varchar("title", { length: 200 }).notNull(),
    status: varchar("status", { length: 24 }).notNull().default("active"),
    activeRunId: uuid("active_run_id"),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    index("conversations_user_updated_idx").on(table.userId, table.updatedAt),
  ],
);

export const messages = pgTable(
  "messages",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    conversationId: uuid("conversation_id")
      .notNull()
      .references(() => conversations.id, { onDelete: "cascade" }),
    role: varchar("role", { length: 24 }).notNull(),
    content: jsonb("content").$type<MessageContentPart[]>().notNull(),
    runId: uuid("run_id"),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    index("messages_conversation_created_idx").on(
      table.conversationId,
      table.createdAt,
    ),
  ],
);

export const agentRuns = pgTable(
  "agent_runs",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    conversationId: uuid("conversation_id")
      .notNull()
      .references(() => conversations.id, { onDelete: "cascade" }),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    graphThreadId: varchar("graph_thread_id", { length: 128 }).notNull(),
    status: varchar("status", { length: 32 }).notNull().default("queued"),
    options: jsonb("options").$type<StartRunOptions | null>(),
    leaseOwner: varchar("lease_owner", { length: 128 }),
    leaseExpiresAt: timestamp("lease_expires_at", { withTimezone: true }),
    cancelRequestedAt: timestamp("cancel_requested_at", { withTimezone: true }),
    startedAt: timestamp("started_at", { withTimezone: true }),
    completedAt: timestamp("completed_at", { withTimezone: true }),
    error: jsonb("error").$type<Record<string, unknown> | null>(),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    uniqueIndex("agent_runs_one_active_per_conversation_idx")
      .on(table.conversationId)
      .where(
        sql`${table.status} IN ('queued', 'running', 'waiting_for_user', 'waiting_for_approval', 'waiting_for_browser', 'resuming')`,
      ),
    index("agent_runs_user_created_idx").on(table.userId, table.createdAt),
    index("agent_runs_conversation_created_idx").on(
      table.conversationId,
      table.createdAt,
    ),
  ],
);

export const toolExecutions = pgTable(
  "tool_executions",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    runId: uuid("run_id")
      .notNull()
      .references(() => agentRuns.id, { onDelete: "cascade" }),
    toolName: varchar("tool_name", { length: 128 }).notNull(),
    toolSource: varchar("tool_source", { length: 24 }).notNull(),
    idempotencyKey: varchar("idempotency_key", { length: 255 })
      .notNull()
      .unique(),
    input: jsonb("input").$type<Record<string, unknown> | null>(),
    output: jsonb("output").$type<Record<string, unknown> | null>(),
    status: varchar("status", { length: 24 }).notNull().default("pending"),
    startedAt: timestamp("started_at", { withTimezone: true }),
    completedAt: timestamp("completed_at", { withTimezone: true }),
    error: jsonb("error").$type<Record<string, unknown> | null>(),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    index("tool_executions_run_created_idx").on(table.runId, table.createdAt),
  ],
);

export const agentEvents = pgTable(
  "agent_events",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    conversationId: uuid("conversation_id")
      .notNull()
      .references(() => conversations.id, { onDelete: "cascade" }),
    runId: uuid("run_id")
      .notNull()
      .references(() => agentRuns.id, { onDelete: "cascade" }),
    sequence: integer("sequence").notNull(),
    eventType: varchar("event_type", { length: 64 }).notNull(),
    payload: jsonb("payload").$type<Record<string, unknown>>().notNull(),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    uniqueIndex("agent_events_run_sequence_idx").on(
      table.runId,
      table.sequence,
    ),
    index("agent_events_conversation_created_idx").on(
      table.conversationId,
      table.createdAt,
    ),
  ],
);

export const outboxEvents = pgTable(
  "outbox_events",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    eventType: varchar("event_type", { length: 64 }).notNull(),
    aggregateType: varchar("aggregate_type", { length: 64 }).notNull(),
    aggregateId: uuid("aggregate_id").notNull(),
    payload: jsonb("payload").$type<Record<string, unknown>>().notNull(),
    status: varchar("status", { length: 24 }).notNull().default("pending"),
    attempts: integer("attempts").notNull().default(0),
    availableAt: timestamp("available_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    processedAt: timestamp("processed_at", { withTimezone: true }),
  },
  (table) => [
    index("outbox_events_status_available_idx").on(
      table.status,
      table.availableAt,
    ),
  ],
);

export const userLlmSettings = pgTable("user_llm_settings", {
  id: uuid("id").defaultRandom().primaryKey(),
  userId: uuid("user_id")
    .notNull()
    .unique()
    .references(() => users.id, { onDelete: "cascade" }),
  baseUrl: varchar("base_url", { length: 500 }).notNull(),
  apiKeyEncrypted: text("api_key_encrypted").notNull(),
  apiKeyHint: varchar("api_key_hint", { length: 32 }).notNull(),
  model: varchar("model", { length: 200 }).notNull(),
  modelsDiscoverySupported: boolean("models_discovery_supported"),
  createdAt: timestamp("created_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
});

// --- Phase 2: Browser Worker Foundation ---

export const browserWorkers = pgTable("browser_workers", {
  id: varchar("id", { length: 128 }).primaryKey(),
  hostname: varchar("hostname", { length: 255 }).notNull(),
  internalUrl: varchar("internal_url", { length: 500 }).notNull(),
  status: varchar("status", { length: 24 }).notNull().default("online"),
  maxSessions: integer("max_sessions").notNull().default(8),
  activeSessions: integer("active_sessions").notNull().default(0),
  lastHeartbeatAt: timestamp("last_heartbeat_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
  createdAt: timestamp("created_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
});

export const browserSessions = pgTable(
  "browser_sessions",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    conversationId: uuid("conversation_id")
      .notNull()
      .references(() => conversations.id, { onDelete: "cascade" }),
    workerId: varchar("worker_id", { length: 128 }).references(
      () => browserWorkers.id,
      { onDelete: "set null" },
    ),
    status: varchar("status", { length: 32 }).notNull().default("starting"),
    controlOwner: varchar("control_owner", { length: 16 })
      .notNull()
      .default("agent"),
    currentUrl: text("current_url"),
    pageTitle: varchar("page_title", { length: 512 }),
    encryptedStorageStateRef: varchar("encrypted_storage_state_ref", {
      length: 512,
    }),
    lastActivityAt: timestamp("last_activity_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    index("browser_sessions_user_id_idx").on(table.userId),
    index("browser_sessions_conversation_id_idx").on(table.conversationId),
    index("browser_sessions_worker_status_idx").on(
      table.workerId,
      table.status,
    ),
  ],
);

export const browserControlLeases = pgTable("browser_control_leases", {
  id: uuid("id").defaultRandom().primaryKey(),
  sessionId: uuid("session_id")
    .notNull()
    .unique()
    .references(() => browserSessions.id, { onDelete: "cascade" }),
  owner: varchar("owner", { length: 16 }).notNull().default("agent"),
  leaseVersion: integer("lease_version").notNull().default(1),
  expiresAt: timestamp("expires_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
});

export const browserActions = pgTable(
  "browser_actions",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    sessionId: uuid("session_id")
      .notNull()
      .references(() => browserSessions.id, { onDelete: "cascade" }),
    runId: uuid("run_id").references(() => agentRuns.id, {
      onDelete: "set null",
    }),
    idempotencyKey: varchar("idempotency_key", { length: 255 }).unique(),
    actor: varchar("actor", { length: 16 }).notNull(),
    actionType: varchar("action_type", { length: 64 }).notNull(),
    input: jsonb("input").$type<Record<string, unknown> | null>(),
    output: jsonb("output").$type<Record<string, unknown> | null>(),
    status: varchar("status", { length: 24 }).notNull().default("pending"),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    index("browser_actions_session_created_idx").on(
      table.sessionId,
      table.createdAt,
    ),
  ],
);

export const browserArtifacts = pgTable(
  "browser_artifacts",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    sessionId: uuid("session_id")
      .notNull()
      .references(() => browserSessions.id, { onDelete: "cascade" }),
    type: varchar("type", { length: 32 }).notNull(),
    objectStorageKey: varchar("object_storage_key", { length: 512 })
      .notNull()
      .unique(),
    contentType: varchar("content_type", { length: 128 }).notNull(),
    size: integer("size").notNull().default(0),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    expiresAt: timestamp("expires_at", { withTimezone: true }),
  },
  (table) => [
    index("browser_artifacts_session_created_idx").on(
      table.sessionId,
      table.createdAt,
    ),
  ],
);

// --- Phase 3 & 4: Durable Interrupts ---

export const agentInterrupts = pgTable(
  "agent_interrupts",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    runId: uuid("run_id")
      .notNull()
      .references(() => agentRuns.id, { onDelete: "cascade" }),
    conversationId: uuid("conversation_id")
      .notNull()
      .references(() => conversations.id, { onDelete: "cascade" }),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    browserSessionId: uuid("browser_session_id").references(
      () => browserSessions.id,
      { onDelete: "set null" },
    ),
    idempotencyKey: varchar("idempotency_key", { length: 255 }).unique(),
    type: varchar("type", { length: 32 }).notNull(),
    status: varchar("status", { length: 24 }).notNull().default("pending"),
    title: varchar("title", { length: 255 }).notNull(),
    description: text("description"),
    inputSchema: jsonb("input_schema")
      .$type<InterruptInputSchemaSpec>()
      .notNull(),
    responseRef: jsonb("response_ref").$type<Record<string, unknown> | null>(),
    resolvedAt: timestamp("resolved_at", { withTimezone: true }),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    index("agent_interrupts_run_created_idx").on(table.runId, table.createdAt),
    index("agent_interrupts_user_status_idx").on(table.userId, table.status),
    index("agent_interrupts_conversation_status_idx").on(
      table.conversationId,
      table.status,
    ),
  ],
);

// --- Phase 6: MCP & Tool Permissions ---

export const mcpServers = pgTable(
  "mcp_servers",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    name: varchar("name", { length: 160 }).notNull(),
    slug: varchar("slug", { length: 64 }).notNull().unique(),
    description: text("description"),
    scope: varchar("scope", { length: 16 }).notNull().default("user"),
    ownerUserId: uuid("owner_user_id").references(() => users.id, {
      onDelete: "cascade",
    }),
    transport: varchar("transport", { length: 24 })
      .notNull()
      .default("streamable_http"),
    url: varchar("url", { length: 500 }).notNull(),
    enabled: boolean("enabled").notNull().default(true),
    allowedTools: jsonb("allowed_tools").$type<string[] | null>(),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    index("mcp_servers_scope_owner_idx").on(table.scope, table.ownerUserId),
  ],
);

export const mcpConnections = pgTable(
  "mcp_connections",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    serverId: uuid("server_id")
      .notNull()
      .references(() => mcpServers.id, { onDelete: "cascade" }),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    status: varchar("status", { length: 24 }).notNull().default("disconnected"),
    discoveredTools: jsonb("discovered_tools")
      .$type<McpDiscoveredTool[]>()
      .notNull()
      .default([]),
    lastHealthCheckAt: timestamp("last_health_check_at", {
      withTimezone: true,
    }),
    lastError: text("last_error"),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    uniqueIndex("mcp_connections_server_user_idx").on(
      table.serverId,
      table.userId,
    ),
    index("mcp_connections_user_idx").on(table.userId),
  ],
);

export const mcpCredentials = pgTable("mcp_credentials", {
  id: uuid("id").defaultRandom().primaryKey(),
  connectionId: uuid("connection_id")
    .notNull()
    .unique()
    .references(() => mcpConnections.id, { onDelete: "cascade" }),
  userId: uuid("user_id")
    .notNull()
    .references(() => users.id, { onDelete: "cascade" }),
  authHeaderName: varchar("auth_header_name", { length: 100 })
    .notNull()
    .default("Authorization"),
  encryptedToken: text("encrypted_token").notNull(),
  tokenHint: varchar("token_hint", { length: 32 }).notNull(),
  createdAt: timestamp("created_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
});

export const toolPermissions = pgTable(
  "tool_permissions",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    toolPattern: varchar("tool_pattern", { length: 160 }).notNull(),
    allowed: boolean("allowed").notNull().default(true),
    requireApproval: boolean("require_approval").notNull().default(false),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    uniqueIndex("tool_permissions_user_pattern_idx").on(
      table.userId,
      table.toolPattern,
    ),
  ],
);

export type UserRow = typeof users.$inferSelect;
export type NewUserRow = typeof users.$inferInsert;
export type RefreshTokenRow = typeof refreshTokens.$inferSelect;
export type AuthAuditLogRow = typeof authAuditLogs.$inferSelect;
export type ConversationRow = typeof conversations.$inferSelect;
export type MessageRow = typeof messages.$inferSelect;
export type AgentRunRow = typeof agentRuns.$inferSelect;
export type ToolExecutionRow = typeof toolExecutions.$inferSelect;
export type AgentEventRow = typeof agentEvents.$inferSelect;
export type OutboxEventRow = typeof outboxEvents.$inferSelect;
export type UserLlmSettingsRow = typeof userLlmSettings.$inferSelect;
export type BrowserWorkerRow = typeof browserWorkers.$inferSelect;
export type BrowserSessionRow = typeof browserSessions.$inferSelect;
export type BrowserControlLeaseRow = typeof browserControlLeases.$inferSelect;
export type BrowserActionRow = typeof browserActions.$inferSelect;
export type BrowserArtifactRow = typeof browserArtifacts.$inferSelect;
export type AgentInterruptRow = typeof agentInterrupts.$inferSelect;
export type McpServerRow = typeof mcpServers.$inferSelect;
export type McpConnectionRow = typeof mcpConnections.$inferSelect;
export type McpCredentialRow = typeof mcpCredentials.$inferSelect;
export type ToolPermissionRow = typeof toolPermissions.$inferSelect;
