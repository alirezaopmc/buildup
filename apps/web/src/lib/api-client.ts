import type {
  AgentInterrupt,
  AgentRunDetail,
  AgentRunRequest,
  AgentRunResponse,
  AgentRunStatus,
  AgentThread,
  AgentThreadSummary,
  AuthResponse,
  AuthUser,
  BrowserControlTransferResponse,
  BrowserSession,
  CapabilityQueryRequest,
  CapabilityQueryResponse,
  ConnectMcpServerRequest,
  Conversation,
  CreateBrowserSessionRequest,
  CreateConversationRequest,
  CreateMcpServerRequest,
  CreatePageRequest,
  DashboardPage,
  DashboardWidgetRecord,
  DiscoverLlmModelsRequest,
  DiscoverLlmModelsResponse,
  LoginRequest,
  McpConnection,
  McpServer,
  Message,
  PinWidgetRequest,
  RespondInterruptRequest,
  SaveUserLlmSettingsRequest,
  SecretInterruptResponseRequest,
  SecretInterruptResponseResult,
  SourceManifest,
  SourceSummary,
  StartRunRequest,
  StartRunResponse,
  UpdateWidgetRequest,
  UserLlmSettings,
  ViewerTicketResponse,
} from "@buildup/shared";

export interface SourceDocResponse {
  topic: string;
  title?: { fa: string; en: string } | string;
  content: string;
}

export class ApiError extends Error {
  readonly status: number;
  readonly body?: unknown;

  constructor(message: string, status: number, body?: unknown) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.body = body;
  }
}

function getApiBaseUrl(): string {
  const configured = process.env.NEXT_PUBLIC_API_URL?.trim();
  if (configured && /^https?:\/\//i.test(configured)) {
    const normalized = configured.replace(/\/+$/, "");
    return normalized.endsWith("/api") ? normalized : `${normalized}/api`;
  }
  return "/api";
}

function extractErrorMessage(body: unknown, fallback: string): string {
  if (body && typeof body === "object") {
    const record = body as Record<string, unknown>;
    if (typeof record.message === "string" && record.message.trim()) {
      return record.message;
    }
    if (Array.isArray(record.message)) {
      const joined = record.message
        .filter((item): item is string => typeof item === "string")
        .join(", ");
      if (joined) {
        return joined;
      }
    }
    if (typeof record.error === "string" && record.error.trim()) {
      return record.error;
    }
  }
  return fallback;
}

export async function apiFetch<T>(
  path: string,
  init: RequestInit = {},
): Promise<T> {
  const url = `${getApiBaseUrl()}${path.startsWith("/") ? path : `/${path}`}`;
  const headers = new Headers(init.headers);
  if (!headers.has("Content-Type")) {
    headers.set("Content-Type", "application/json");
  }

  const response = await fetch(url, {
    ...init,
    credentials: "include",
    headers,
  });

  const contentType = response.headers.get("content-type") ?? "";
  const isJson = contentType.includes("application/json");
  const hasBody =
    response.status !== 204 && response.headers.get("content-length") !== "0";

  let parsedBody: unknown;
  if (hasBody && isJson) {
    try {
      parsedBody = await response.json();
    } catch {
      parsedBody = undefined;
    }
  } else if (hasBody) {
    try {
      const text = await response.text();
      parsedBody = text.length > 0 ? text : undefined;
    } catch {
      parsedBody = undefined;
    }
  }

  if (!response.ok) {
    const fallback =
      typeof parsedBody === "string" && parsedBody.trim()
        ? parsedBody
        : response.statusText || `Request failed (${response.status})`;
    throw new ApiError(
      extractErrorMessage(parsedBody, fallback),
      response.status,
      parsedBody,
    );
  }

  return parsedBody as T;
}

export function login(body: LoginRequest): Promise<AuthResponse> {
  return apiFetch<AuthResponse>("/auth/login", {
    method: "POST",
    body: JSON.stringify(body),
  });
}

export function logout(): Promise<void> {
  return apiFetch<void>("/auth/logout", {
    method: "POST",
  });
}

export function getMe(): Promise<AuthUser> {
  return apiFetch<AuthUser>("/auth/me", {
    method: "GET",
  });
}

export function listSources(): Promise<SourceSummary[]> {
  return apiFetch<SourceSummary[]>("/sources", {
    method: "GET",
  });
}

export function getSource(sourceId: string): Promise<SourceSummary> {
  return apiFetch<SourceSummary>(`/sources/${encodeURIComponent(sourceId)}`, {
    method: "GET",
  });
}

export function getSourceManifest(sourceId: string): Promise<SourceManifest> {
  return apiFetch<SourceManifest>(
    `/sources/${encodeURIComponent(sourceId)}/manifest`,
    {
      method: "GET",
    },
  );
}

export function getSourceDoc(
  sourceId: string,
  topic: string,
): Promise<SourceDocResponse> {
  return apiFetch<SourceDocResponse>(
    `/sources/${encodeURIComponent(sourceId)}/docs/${encodeURIComponent(topic)}`,
    {
      method: "GET",
    },
  );
}

export function queryCapability(
  sourceId: string,
  capabilityId: string,
  body: CapabilityQueryRequest = { params: {} },
): Promise<CapabilityQueryResponse> {
  return apiFetch<CapabilityQueryResponse>(
    `/sources/${encodeURIComponent(sourceId)}/capabilities/${encodeURIComponent(capabilityId)}/query`,
    {
      method: "POST",
      body: JSON.stringify(body),
    },
  );
}

export function listPages(sourceId?: string): Promise<DashboardPage[]> {
  const query = sourceId ? `?sourceId=${encodeURIComponent(sourceId)}` : "";
  return apiFetch<DashboardPage[]>(`/pages${query}`, {
    method: "GET",
  });
}

export function createPage(body: CreatePageRequest): Promise<DashboardPage> {
  return apiFetch<DashboardPage>("/pages", {
    method: "POST",
    body: JSON.stringify(body),
  });
}

export function getPage(pageId: string): Promise<DashboardPage> {
  return apiFetch<DashboardPage>(`/pages/${encodeURIComponent(pageId)}`, {
    method: "GET",
  });
}

export function deletePage(pageId: string): Promise<void> {
  return apiFetch<void>(`/pages/${encodeURIComponent(pageId)}`, {
    method: "DELETE",
  });
}

export function pinWidget(
  pageId: string,
  body: PinWidgetRequest,
): Promise<DashboardWidgetRecord> {
  return apiFetch<DashboardWidgetRecord>(
    `/pages/${encodeURIComponent(pageId)}/widgets`,
    {
      method: "POST",
      body: JSON.stringify(body),
    },
  );
}

export function updateWidget(
  pageId: string,
  widgetId: string,
  body: UpdateWidgetRequest,
): Promise<DashboardWidgetRecord> {
  return apiFetch<DashboardWidgetRecord>(
    `/pages/${encodeURIComponent(pageId)}/widgets/${encodeURIComponent(widgetId)}`,
    {
      method: "PATCH",
      body: JSON.stringify(body),
    },
  );
}

export function deleteWidget(pageId: string, widgetId: string): Promise<void> {
  return apiFetch<void>(
    `/pages/${encodeURIComponent(pageId)}/widgets/${encodeURIComponent(widgetId)}`,
    {
      method: "DELETE",
    },
  );
}

export function runAgent(body: AgentRunRequest): Promise<AgentRunResponse> {
  return apiFetch<AgentRunResponse>("/agent/run", {
    method: "POST",
    body: JSON.stringify(body),
  });
}

export function listAgentThreads(
  sourceId?: string,
): Promise<AgentThreadSummary[]> {
  const query = sourceId ? `?sourceId=${encodeURIComponent(sourceId)}` : "";
  return apiFetch<AgentThreadSummary[]>(`/agent/threads${query}`, {
    method: "GET",
  });
}

export function getAgentThread(threadId: string): Promise<AgentThread> {
  return apiFetch<AgentThread>(
    `/agent/threads/${encodeURIComponent(threadId)}`,
    {
      method: "GET",
    },
  );
}

export function deleteAgentThread(threadId: string): Promise<void> {
  return apiFetch<void>(`/agent/threads/${encodeURIComponent(threadId)}`, {
    method: "DELETE",
  });
}

export function getLlmSettings(): Promise<UserLlmSettings> {
  return apiFetch<UserLlmSettings>("/llm-settings", {
    method: "GET",
  });
}

export function saveLlmSettings(
  body: SaveUserLlmSettingsRequest,
): Promise<UserLlmSettings> {
  return apiFetch<UserLlmSettings>("/llm-settings", {
    method: "PUT",
    body: JSON.stringify(body),
  });
}

export function deleteLlmSettings(): Promise<{ deleted: true }> {
  return apiFetch<{ deleted: true }>("/llm-settings", {
    method: "DELETE",
  });
}

export function discoverLlmModels(
  body: DiscoverLlmModelsRequest,
): Promise<DiscoverLlmModelsResponse> {
  return apiFetch<DiscoverLlmModelsResponse>("/llm-settings/discover-models", {
    method: "POST",
    body: JSON.stringify(body),
  });
}

export function listConversations(): Promise<Conversation[]> {
  return apiFetch<Conversation[]>("/conversations", {
    method: "GET",
  });
}

export function createConversation(
  body: CreateConversationRequest = {},
): Promise<Conversation> {
  return apiFetch<Conversation>("/conversations", {
    method: "POST",
    body: JSON.stringify(body),
  });
}

export function deleteConversation(conversationId: string): Promise<void> {
  return apiFetch<void>(
    `/conversations/${encodeURIComponent(conversationId)}`,
    {
      method: "DELETE",
    },
  );
}

export function listConversationMessages(
  conversationId: string,
): Promise<Message[]> {
  return apiFetch<Message[]>(
    `/conversations/${encodeURIComponent(conversationId)}/messages`,
    {
      method: "GET",
    },
  );
}

export function startConversationRun(
  conversationId: string,
  body: StartRunRequest,
): Promise<StartRunResponse> {
  return apiFetch<StartRunResponse>(
    `/conversations/${encodeURIComponent(conversationId)}/runs`,
    {
      method: "POST",
      body: JSON.stringify(body),
    },
  );
}

export function getRunDetail(runId: string): Promise<AgentRunDetail> {
  return apiFetch<AgentRunDetail>(`/runs/${encodeURIComponent(runId)}`, {
    method: "GET",
  });
}

export function cancelRun(
  runId: string,
): Promise<{ runId: string; status: AgentRunStatus; cancelRequested: true }> {
  return apiFetch<{
    runId: string;
    status: AgentRunStatus;
    cancelRequested: true;
  }>(`/runs/${encodeURIComponent(runId)}/cancel`, {
    method: "POST",
  });
}

export function getRunEventsUrl(runId: string, afterSequence?: number): string {
  const base = `${getApiBaseUrl()}/runs/${encodeURIComponent(runId)}/events`;
  if (
    typeof afterSequence === "number" &&
    Number.isFinite(afterSequence) &&
    afterSequence > 0
  ) {
    return `${base}?afterSequence=${encodeURIComponent(String(Math.floor(afterSequence)))}`;
  }
  return base;
}

export function listRunInterrupts(runId: string): Promise<AgentInterrupt[]> {
  return apiFetch<AgentInterrupt[]>(
    `/runs/${encodeURIComponent(runId)}/interrupts`,
    {
      method: "GET",
    },
  );
}

export function respondInterrupt(
  interruptId: string,
  body: RespondInterruptRequest,
): Promise<AgentInterrupt> {
  return apiFetch<AgentInterrupt>(
    `/interrupts/${encodeURIComponent(interruptId)}/respond`,
    {
      method: "POST",
      body: JSON.stringify(body),
    },
  );
}

export function respondSecretInterrupt(
  interruptId: string,
  body: SecretInterruptResponseRequest,
): Promise<SecretInterruptResponseResult> {
  return apiFetch<SecretInterruptResponseResult>(
    `/interrupts/${encodeURIComponent(interruptId)}/secret-response`,
    {
      method: "POST",
      body: JSON.stringify(body),
    },
  );
}

export function cancelInterrupt(interruptId: string): Promise<AgentInterrupt> {
  return apiFetch<AgentInterrupt>(
    `/interrupts/${encodeURIComponent(interruptId)}/cancel`,
    {
      method: "POST",
    },
  );
}

export function createBrowserSession(
  conversationId: string,
  body: CreateBrowserSessionRequest = { controlOwner: "agent" },
): Promise<BrowserSession> {
  return apiFetch<BrowserSession>(
    `/conversations/${encodeURIComponent(conversationId)}/browser-sessions`,
    {
      method: "POST",
      body: JSON.stringify(body),
    },
  );
}

export function listConversationBrowserSessions(
  conversationId: string,
): Promise<BrowserSession[]> {
  return apiFetch<BrowserSession[]>(
    `/conversations/${encodeURIComponent(conversationId)}/browser-sessions`,
    {
      method: "GET",
    },
  );
}

export function getBrowserSession(sessionId: string): Promise<BrowserSession> {
  return apiFetch<BrowserSession>(
    `/browser-sessions/${encodeURIComponent(sessionId)}`,
    {
      method: "GET",
    },
  );
}

export function acquireBrowserControl(
  sessionId: string,
): Promise<BrowserControlTransferResponse> {
  return apiFetch<BrowserControlTransferResponse>(
    `/browser-sessions/${encodeURIComponent(sessionId)}/control/acquire`,
    {
      method: "POST",
    },
  );
}

export function releaseBrowserControl(
  sessionId: string,
): Promise<BrowserControlTransferResponse> {
  return apiFetch<BrowserControlTransferResponse>(
    `/browser-sessions/${encodeURIComponent(sessionId)}/control/release`,
    {
      method: "POST",
    },
  );
}

export function closeBrowserSession(
  sessionId: string,
): Promise<BrowserSession> {
  return apiFetch<BrowserSession>(
    `/browser-sessions/${encodeURIComponent(sessionId)}/close`,
    {
      method: "POST",
    },
  );
}

export function getBrowserViewerTicket(
  sessionId: string,
): Promise<ViewerTicketResponse> {
  return apiFetch<ViewerTicketResponse>(
    `/browser-sessions/${encodeURIComponent(sessionId)}/viewer`,
    {
      method: "GET",
    },
  );
}

export function listMcpServers(): Promise<McpServer[]> {
  return apiFetch<McpServer[]>("/mcp/servers", {
    method: "GET",
  });
}

export function createMcpServer(
  body: CreateMcpServerRequest,
): Promise<McpServer> {
  return apiFetch<McpServer>("/mcp/servers", {
    method: "POST",
    body: JSON.stringify(body),
  });
}

export function deleteMcpServer(
  serverId: string,
): Promise<{ deleted: true; id: string }> {
  return apiFetch<{ deleted: true; id: string }>(
    `/mcp/servers/${encodeURIComponent(serverId)}`,
    {
      method: "DELETE",
    },
  );
}

export function connectMcpServer(
  serverId: string,
  body: ConnectMcpServerRequest = {},
): Promise<McpConnection> {
  return apiFetch<McpConnection>(
    `/mcp/servers/${encodeURIComponent(serverId)}/connect`,
    {
      method: "POST",
      body: JSON.stringify(body),
    },
  );
}

export function disconnectMcpServer(serverId: string): Promise<McpConnection> {
  return apiFetch<McpConnection>(
    `/mcp/servers/${encodeURIComponent(serverId)}/disconnect`,
    {
      method: "POST",
    },
  );
}

export function listMcpConnections(): Promise<McpConnection[]> {
  return apiFetch<McpConnection[]>("/mcp/connections", {
    method: "GET",
  });
}

export const apiClient = {
  login,
  logout,
  getMe,
  listSources,
  getSource,
  getSourceManifest,
  getSourceDoc,
  queryCapability,
  listPages,
  createPage,
  getPage,
  deletePage,
  pinWidget,
  updateWidget,
  deleteWidget,
  runAgent,
  listAgentThreads,
  getAgentThread,
  deleteAgentThread,
  getLlmSettings,
  saveLlmSettings,
  deleteLlmSettings,
  discoverLlmModels,
  listConversations,
  createConversation,
  deleteConversation,
  listConversationMessages,
  startConversationRun,
  getRunDetail,
  cancelRun,
  getRunEventsUrl,
  listRunInterrupts,
  respondInterrupt,
  respondSecretInterrupt,
  cancelInterrupt,
  createBrowserSession,
  listConversationBrowserSessions,
  getBrowserSession,
  acquireBrowserControl,
  releaseBrowserControl,
  closeBrowserSession,
  getBrowserViewerTicket,
  listMcpServers,
  createMcpServer,
  deleteMcpServer,
  connectMcpServer,
  disconnectMcpServer,
  listMcpConnections,
};
