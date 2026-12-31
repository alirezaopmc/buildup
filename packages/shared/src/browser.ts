import { z } from "zod";

export const BrowserSessionStatusSchema = z.enum([
  "starting",
  "active",
  "paused",
  "waiting_for_user",
  "closing",
  "closed",
  "error",
  "recovering",
]);
export type BrowserSessionStatus = z.infer<typeof BrowserSessionStatusSchema>;

export const BrowserControlOwnerSchema = z.enum(["agent", "user", "none"]);
export type BrowserControlOwner = z.infer<typeof BrowserControlOwnerSchema>;

export const BrowserWorkerStatusSchema = z.enum([
  "online",
  "draining",
  "offline",
]);
export type BrowserWorkerStatus = z.infer<typeof BrowserWorkerStatusSchema>;

export const BrowserActorSchema = z.enum(["agent", "system", "user"]);
export type BrowserActor = z.infer<typeof BrowserActorSchema>;

export const BrowserActionTypeSchema = z.enum([
  "navigate",
  "click",
  "fill",
  "type",
  "press",
  "scroll",
  "wait",
  "screenshot",
  "get_page_info",
  "get_accessibility_tree",
  "list_pages",
  "switch_page",
  "close_page",
  "request_user_control",
  "list_network_endpoints",
  "extract_table",
  "fetch_json",
]);
export type BrowserActionType = z.infer<typeof BrowserActionTypeSchema>;

export const BrowserArtifactTypeSchema = z.enum([
  "screenshot",
  "recording",
  "download",
  "other",
]);
export type BrowserArtifactType = z.infer<typeof BrowserArtifactTypeSchema>;

export const NavigatePayloadSchema = z.object({
  url: z.string().min(1).max(2048),
  waitUntil: z
    .enum(["load", "domcontentloaded", "networkidle"])
    .optional()
    .default("domcontentloaded"),
  timeoutMs: z.number().int().positive().max(60_000).optional(),
});

export const ClickPayloadSchema = z.object({
  selector: z.string().min(1).max(500).optional(),
  x: z.number().finite().nonnegative().optional(),
  y: z.number().finite().nonnegative().optional(),
  button: z.enum(["left", "right", "middle"]).optional().default("left"),
  timeoutMs: z.number().int().positive().max(30_000).optional(),
});

export const FillPayloadSchema = z.object({
  selector: z.string().min(1).max(500),
  value: z.string().max(10_000),
  timeoutMs: z.number().int().positive().max(30_000).optional(),
});

export const TypePayloadSchema = z.object({
  selector: z.string().min(1).max(500).optional(),
  text: z.string().max(10_000),
  delayMs: z.number().int().nonnegative().max(500).optional(),
});

export const PressPayloadSchema = z.object({
  key: z.string().min(1).max(64),
  selector: z.string().min(1).max(500).optional(),
});

export const ScrollPayloadSchema = z.object({
  deltaX: z.number().finite().optional().default(0),
  deltaY: z.number().finite().optional().default(400),
});

export const WaitPayloadSchema = z.object({
  durationMs: z.number().int().positive().max(30_000).optional(),
  selector: z.string().min(1).max(500).optional(),
  timeoutMs: z.number().int().positive().max(30_000).optional(),
});

export const ScreenshotPayloadSchema = z.object({
  fullPage: z.boolean().optional().default(false),
  format: z.enum(["png", "jpeg"]).optional().default("png"),
  quality: z.number().int().min(10).max(100).optional(),
});

export const SwitchPagePayloadSchema = z.object({
  pageId: z.string().min(1).max(128).optional(),
  createNew: z.boolean().optional().default(false),
  url: z.string().min(1).max(2048).optional(),
});

export const ClosePagePayloadSchema = z.object({
  pageId: z.string().min(1).max(128),
});

export const RequestUserControlPayloadSchema = z.object({
  reason: z.string().max(500).optional(),
});

export const ListNetworkEndpointsPayloadSchema = z.object({
  sameOriginOnly: z.boolean().optional().default(true),
  pathPrefix: z.string().min(1).max(256).optional(),
});

export const ExtractTablePayloadSchema = z.object({
  selector: z.string().min(1).max(500).optional(),
  maxRows: z.number().int().positive().max(500).optional().default(200),
  includeLinks: z.boolean().optional().default(false),
});

export const FetchJsonPayloadSchema = z.object({
  url: z.string().min(1).max(2048),
  query: z
    .record(z.string(), z.union([z.string(), z.number(), z.boolean()]))
    .optional(),
  timeoutMs: z.number().int().positive().max(30_000).optional().default(15_000),
});

export const BrowserCommandSchema = z.object({
  sessionId: z.string().uuid(),
  commandId: z.string().min(1).max(128),
  actor: BrowserActorSchema,
  action: BrowserActionTypeSchema,
  payload: z.record(z.string(), z.unknown()).default({}),
  idempotencyKey: z.string().min(1).max(255).optional(),
  leaseVersion: z.number().int().positive(),
  runId: z.string().uuid().optional(),
});
export type BrowserCommand = z.infer<typeof BrowserCommandSchema>;

export const ExecuteBrowserCommandRequestSchema = z.object({
  commandId: z.string().min(1).max(128).optional(),
  actor: BrowserActorSchema.default("agent"),
  action: BrowserActionTypeSchema,
  payload: z.record(z.string(), z.unknown()).default({}),
  idempotencyKey: z.string().min(1).max(255).optional(),
  leaseVersion: z.number().int().positive(),
  runId: z.string().uuid().optional(),
});
export type ExecuteBrowserCommandRequest = z.infer<
  typeof ExecuteBrowserCommandRequestSchema
>;

export const BrowserCommandResultSchema = z.object({
  commandId: z.string().min(1),
  sessionId: z.string().uuid(),
  status: z.enum(["completed", "failed", "rejected"]),
  result: z.record(z.string(), z.unknown()).optional(),
  error: z.string().optional(),
  currentUrl: z.string().nullable().optional(),
  pageTitle: z.string().nullable().optional(),
  screenshotBase64: z.string().optional(),
  artifactId: z.string().uuid().optional(),
  artifactUrl: z.string().optional(),
});
export type BrowserCommandResult = z.infer<typeof BrowserCommandResultSchema>;

export const CreateBrowserSessionRequestSchema = z.object({
  initialUrl: z.string().min(1).max(2048).optional(),
  sourceId: z.string().min(1).max(64).optional(),
  ttlSeconds: z.number().int().min(60).max(86_400).optional(),
  controlOwner: BrowserControlOwnerSchema.optional().default("agent"),
});
export type CreateBrowserSessionRequest = z.infer<
  typeof CreateBrowserSessionRequestSchema
>;

export const BrowserSessionSchema = z.object({
  id: z.string().uuid(),
  userId: z.string().uuid(),
  conversationId: z.string().uuid(),
  workerId: z.string().nullable(),
  status: BrowserSessionStatusSchema,
  controlOwner: BrowserControlOwnerSchema,
  leaseVersion: z.number().int().positive(),
  currentUrl: z.string().nullable(),
  pageTitle: z.string().nullable(),
  hasStorageStateBackup: z.boolean(),
  lastActivityAt: z.string().min(1),
  expiresAt: z.string().min(1),
  createdAt: z.string().min(1),
  updatedAt: z.string().min(1),
});
export type BrowserSession = z.infer<typeof BrowserSessionSchema>;

export const BrowserArtifactSchema = z.object({
  id: z.string().uuid(),
  sessionId: z.string().uuid(),
  type: BrowserArtifactTypeSchema,
  objectStorageKey: z.string().min(1),
  contentType: z.string().min(1),
  size: z.number().int().nonnegative(),
  createdAt: z.string().min(1),
  expiresAt: z.string().nullable(),
});
export type BrowserArtifact = z.infer<typeof BrowserArtifactSchema>;

export const WorkerRegisterRequestSchema = z.object({
  id: z.string().min(1).max(128),
  hostname: z.string().min(1).max(255),
  internalUrl: z.string().url().max(500),
  maxSessions: z.number().int().positive().max(100),
  activeSessions: z.number().int().nonnegative().default(0),
});
export type WorkerRegisterRequest = z.infer<typeof WorkerRegisterRequestSchema>;

export const WorkerHeartbeatRequestSchema = z.object({
  status: BrowserWorkerStatusSchema.optional().default("online"),
  activeSessions: z.number().int().nonnegative(),
});
export type WorkerHeartbeatRequest = z.infer<
  typeof WorkerHeartbeatRequestSchema
>;

export const BrowserWorkerSchema = z.object({
  id: z.string().min(1),
  hostname: z.string().min(1),
  internalUrl: z.string().min(1),
  status: BrowserWorkerStatusSchema,
  maxSessions: z.number().int().positive(),
  activeSessions: z.number().int().nonnegative(),
  lastHeartbeatAt: z.string().min(1),
  createdAt: z.string().min(1),
  updatedAt: z.string().min(1),
});
export type BrowserWorker = z.infer<typeof BrowserWorkerSchema>;

export const BrowserControlTransferResponseSchema = z.object({
  sessionId: z.string().uuid(),
  controlOwner: BrowserControlOwnerSchema,
  leaseVersion: z.number().int().positive(),
  status: BrowserSessionStatusSchema,
  currentUrl: z.string().nullable().optional(),
  pageTitle: z.string().nullable().optional(),
  reinspected: z.boolean().optional(),
});
export type BrowserControlTransferResponse = z.infer<
  typeof BrowserControlTransferResponseSchema
>;
