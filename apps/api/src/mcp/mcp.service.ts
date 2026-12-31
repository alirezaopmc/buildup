import {
  type ConnectMcpServerRequest,
  type CreateMcpServerRequest,
  type McpAuthType,
  type McpConnection,
  type McpConnectionStatus,
  type McpDiscoveredTool,
  type McpOAuthClientMetadata,
  type McpServer,
  type McpServerScope,
  type McpTransportType,
  type PermittedMcpTool,
  redactRecord,
  type StartMcpOAuthRequest,
  type StartMcpOAuthResponse,
  type ToolPermission,
  type UpsertToolPermissionRequest,
} from "@buildup/shared";
import {
  BadGatewayException,
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  InternalServerErrorException,
  NotFoundException,
} from "@nestjs/common";
import { and, asc, eq, gt, isNull, or } from "drizzle-orm";

import type { AuthenticatedUser } from "../auth/auth.types.js";
import {
  decryptSecret,
  encryptSecret,
  maskApiKeyHint,
} from "../common/crypto.js";
import { logStructured } from "../common/observability/structured-logger.js";
import { validateExternalBaseUrl } from "../common/url-guard.js";
import { AppConfigService } from "../config/config.module.js";
import { DbService } from "../db/db.service.js";
import {
  type McpConnectionRow,
  type McpCredentialRow,
  type McpServerRow,
  mcpConnections,
  mcpCredentials,
  mcpOAuthStates,
  mcpServers,
  type ToolPermissionRow,
  toolPermissions,
} from "../db/schema.js";
import { withMcpClient } from "./mcp-client.util.js";
import {
  buildClientMetadata,
  chooseDefaultScopes,
  discoverOAuthMetadata,
  exchangeAuthorizationCode,
  generateOAuthState,
  generatePkcePair,
  MCP_OAUTH_STATE_TTL_MS,
  refreshOAuthToken,
  revokeOAuthToken,
} from "./mcp-oauth.util.js";

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const HEADER_NAME_PATTERN = /^[A-Za-z0-9-]+$/;

export interface PermissionRule {
  toolPattern: string;
  allowed: boolean;
  requireApproval: boolean;
}

export interface PermissionDecision {
  allowed: boolean;
  requireApproval: boolean;
}

export interface InvokeMcpToolResult {
  untrusted: true;
  source: "mcp";
  server: string;
  tool: string;
  data: Record<string, unknown>;
}

export function matchesToolPattern(pattern: string, fullName: string): boolean {
  if (pattern === "*" || pattern === fullName) {
    return true;
  }
  if (pattern.endsWith("*")) {
    const prefix = pattern.slice(0, -1);
    return fullName.startsWith(prefix);
  }
  return false;
}

export function evaluatePermission(
  perms: PermissionRule[],
  fullName: string,
): PermissionDecision {
  let bestRule: PermissionRule | null = null;
  let bestRank = -1;
  let bestLength = -1;

  for (const rule of perms) {
    if (!matchesToolPattern(rule.toolPattern, fullName)) {
      continue;
    }

    let rank = 0;
    if (rule.toolPattern === fullName) {
      rank = 2;
    } else if (rule.toolPattern !== "*") {
      rank = 1;
    }

    const patternLength = rule.toolPattern.length;
    if (rank > bestRank || (rank === bestRank && patternLength > bestLength)) {
      bestRule = rule;
      bestRank = rank;
      bestLength = patternLength;
    }
  }

  if (!bestRule) {
    return { allowed: true, requireApproval: false };
  }

  return {
    allowed: bestRule.allowed,
    requireApproval: bestRule.requireApproval,
  };
}

function toMcpServer(row: McpServerRow): McpServer {
  return {
    id: row.id,
    name: row.name,
    slug: row.slug,
    description: row.description,
    scope: row.scope as McpServerScope,
    ownerUserId: row.ownerUserId,
    transport: row.transport as McpTransportType,
    url: row.url,
    enabled: row.enabled,
    allowedTools: row.allowedTools,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

function toMcpConnection(
  row: McpConnectionRow,
  meta?: {
    serverSlug?: string;
    serverName?: string;
    authType?: McpAuthType;
    tokenHint?: string | null;
    tokenExpiresAt?: Date | string | null;
    oauthScopes?: string[] | null;
    hasCredential?: boolean;
  },
): McpConnection {
  const tokenExpiresAt =
    meta?.tokenExpiresAt instanceof Date
      ? meta.tokenExpiresAt.toISOString()
      : (meta?.tokenExpiresAt ?? null);
  return {
    id: row.id,
    serverId: row.serverId,
    ...(meta?.serverSlug ? { serverSlug: meta.serverSlug } : {}),
    ...(meta?.serverName ? { serverName: meta.serverName } : {}),
    userId: row.userId,
    status: row.status as McpConnectionStatus,
    ...(meta?.authType ? { authType: meta.authType } : {}),
    hasCredential: meta?.hasCredential ?? Boolean(meta?.tokenHint),
    tokenHint: meta?.tokenHint ?? null,
    ...(meta?.tokenExpiresAt !== undefined ? { tokenExpiresAt } : {}),
    ...(meta?.oauthScopes !== undefined
      ? { oauthScopes: meta.oauthScopes }
      : {}),
    discoveredTools: row.discoveredTools ?? [],
    lastHealthCheckAt: row.lastHealthCheckAt?.toISOString() ?? null,
    lastError: row.lastError,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

function toToolPermission(row: ToolPermissionRow): ToolPermission {
  return {
    id: row.id,
    userId: row.userId,
    toolPattern: row.toolPattern,
    allowed: row.allowed,
    requireApproval: row.requireApproval,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

function isPgUniqueViolation(err: unknown): boolean {
  if (!err || typeof err !== "object") {
    return false;
  }
  const record = err as { code?: unknown; cause?: { code?: unknown } };
  return record.code === "23505" || record.cause?.code === "23505";
}

function sanitizeHeaderName(raw: string | undefined): string {
  const headerName = (raw ?? "Authorization").trim();
  if (!HEADER_NAME_PATTERN.test(headerName)) {
    throw new BadRequestException("Invalid authentication header name");
  }
  return headerName;
}

function buildAuthHeaders(
  headerName: string,
  token: string,
): Record<string, string> {
  const value =
    headerName.toLowerCase() === "authorization" &&
    !token.toLowerCase().startsWith("bearer ")
      ? `Bearer ${token}`
      : token;
  return { [headerName]: value };
}

function sanitizeMcpError(err: unknown, secretToken?: string): string {
  let message = err instanceof Error ? err.message : String(err);
  if (secretToken && secretToken.length > 0) {
    message = message.replaceAll(secretToken, "[REDACTED]");
  }
  message = message.replace(/Bearer\s+\S+/gi, "Bearer [REDACTED]");
  return message.slice(0, 500);
}

function filterAndSanitizeTools(
  rawTools: Array<{
    name: string;
    description?: string;
    inputSchema?: unknown;
  }>,
  allowedTools: string[] | null,
): McpDiscoveredTool[] {
  const allowSet =
    allowedTools && allowedTools.length > 0 ? new Set(allowedTools) : null;

  const discovered: McpDiscoveredTool[] = [];
  for (const tool of rawTools) {
    if (allowSet && !allowSet.has(tool.name)) {
      continue;
    }
    const inputSchema =
      tool.inputSchema &&
      typeof tool.inputSchema === "object" &&
      !Array.isArray(tool.inputSchema)
        ? (tool.inputSchema as Record<string, unknown>)
        : {};
    discovered.push({
      name: tool.name.slice(0, 128),
      description: (tool.description ?? "").slice(0, 1000),
      inputSchema,
    });
  }
  return discovered;
}

@Injectable()
export class McpService {
  constructor(
    private readonly dbService: DbService,
    private readonly configService: AppConfigService,
  ) {}

  private requireEncryptionKey(): string {
    const key = this.configService.secretsEncryptionKey?.trim();
    if (!key) {
      throw new InternalServerErrorException(
        "SECRETS_ENCRYPTION_KEY is not configured",
      );
    }
    return key;
  }

  private async validateServerUrl(rawUrl: string): Promise<string> {
    try {
      return await validateExternalBaseUrl(rawUrl, {
        allowPrivate: this.configService.allowPrivateMcpUrls,
      });
    } catch (err) {
      throw new BadRequestException(
        err instanceof Error ? err.message : "Invalid MCP server URL",
      );
    }
  }

  private async findVisibleServer(
    userId: string,
    serverId: string,
  ): Promise<McpServerRow> {
    const [server] = await this.dbService.db
      .select()
      .from(mcpServers)
      .where(
        and(
          eq(mcpServers.id, serverId),
          or(
            eq(mcpServers.scope, "global"),
            eq(mcpServers.ownerUserId, userId),
          ),
        ),
      )
      .limit(1);

    if (!server) {
      throw new NotFoundException("MCP server not found");
    }
    return server;
  }

  private async findVisibleServerByIdOrSlug(
    userId: string,
    serverIdOrSlug: string,
  ): Promise<McpServerRow> {
    const identifierCondition = UUID_PATTERN.test(serverIdOrSlug)
      ? eq(mcpServers.id, serverIdOrSlug)
      : eq(mcpServers.slug, serverIdOrSlug);

    const [server] = await this.dbService.db
      .select()
      .from(mcpServers)
      .where(
        and(
          identifierCondition,
          or(
            eq(mcpServers.scope, "global"),
            eq(mcpServers.ownerUserId, userId),
          ),
        ),
      )
      .limit(1);

    if (!server) {
      throw new NotFoundException("MCP server not found");
    }
    return server;
  }

  private async loadCredential(
    connectionId: string,
    userId: string,
  ): Promise<McpCredentialRow | null> {
    const [credential] = await this.dbService.db
      .select()
      .from(mcpCredentials)
      .where(
        and(
          eq(mcpCredentials.connectionId, connectionId),
          eq(mcpCredentials.userId, userId),
        ),
      )
      .limit(1);
    return credential ?? null;
  }

  async createServer(
    user: AuthenticatedUser,
    dto: CreateMcpServerRequest,
  ): Promise<McpServer> {
    if (dto.scope === "global" && user.role !== "admin") {
      throw new ForbiddenException(
        "Only administrators can create global MCP servers",
      );
    }

    const normalizedUrl = await this.validateServerUrl(dto.url);
    const hasAuthToken = Boolean(dto.authToken);
    const authHeaderName = hasAuthToken
      ? sanitizeHeaderName(dto.authHeaderName)
      : "Authorization";
    const encryptedToken = hasAuthToken
      ? encryptSecret(dto.authToken as string, this.requireEncryptionKey())
      : null;
    const tokenHint = hasAuthToken
      ? maskApiKeyHint(dto.authToken as string)
      : null;

    let server: McpServerRow;
    try {
      server = await this.dbService.db.transaction(async (tx) => {
        const [inserted] = await tx
          .insert(mcpServers)
          .values({
            name: dto.name,
            slug: dto.slug,
            description: dto.description ?? null,
            scope: dto.scope,
            ownerUserId: dto.scope === "global" ? null : user.id,
            transport: dto.transport,
            url: normalizedUrl,
            enabled: true,
            allowedTools: dto.allowedTools ?? null,
          })
          .returning();

        if (!inserted) {
          throw new InternalServerErrorException("Failed to create MCP server");
        }

        if (encryptedToken && tokenHint) {
          const [connection] = await tx
            .insert(mcpConnections)
            .values({
              serverId: inserted.id,
              userId: user.id,
              status: "disconnected",
              discoveredTools: [],
            })
            .returning();

          if (!connection) {
            throw new InternalServerErrorException(
              "Failed to initialize MCP connection",
            );
          }

          await tx.insert(mcpCredentials).values({
            connectionId: connection.id,
            userId: user.id,
            authHeaderName,
            encryptedToken,
            tokenHint,
          });
        }

        return inserted;
      });
    } catch (err) {
      if (isPgUniqueViolation(err)) {
        throw new ConflictException(
          `MCP server slug "${dto.slug}" is already in use`,
        );
      }
      throw err;
    }

    logStructured("info", "mcp.server.created", {
      serverId: server.id,
      slug: server.slug,
      scope: server.scope,
      transport: server.transport,
      userId: user.id,
      hasCredential: hasAuthToken,
    });

    return toMcpServer(server);
  }

  async listServers(user: AuthenticatedUser): Promise<McpServer[]> {
    const rows = await this.dbService.db
      .select()
      .from(mcpServers)
      .where(
        or(eq(mcpServers.scope, "global"), eq(mcpServers.ownerUserId, user.id)),
      )
      .orderBy(asc(mcpServers.createdAt));

    return rows.map(toMcpServer);
  }

  async deleteServer(
    user: AuthenticatedUser,
    serverId: string,
  ): Promise<{ deleted: true; id: string }> {
    const [server] = await this.dbService.db
      .select()
      .from(mcpServers)
      .where(eq(mcpServers.id, serverId))
      .limit(1);

    if (!server) {
      throw new NotFoundException("MCP server not found");
    }

    if (server.scope === "global") {
      if (user.role !== "admin") {
        throw new ForbiddenException(
          "Only administrators can delete global MCP servers",
        );
      }
    } else if (server.ownerUserId !== user.id) {
      throw new NotFoundException("MCP server not found");
    }

    await this.dbService.db
      .delete(mcpServers)
      .where(eq(mcpServers.id, serverId));

    logStructured("info", "mcp.server.deleted", {
      serverId,
      slug: server.slug,
      userId: user.id,
    });

    return { deleted: true, id: serverId };
  }

  private buildSettingsRedirectUrl(
    locale: string,
    params: Record<string, string>,
  ): string {
    const safeLocale = locale === "en" ? "en" : "fa";
    const url = new URL(
      `${this.configService.publicAppUrl}/${safeLocale}/workspace/settings`,
    );
    url.searchParams.set("mcp", "1");
    for (const [k, v] of Object.entries(params)) {
      url.searchParams.set(k, v);
    }
    return url.toString();
  }

  private async resolveFreshAuthHeaders(
    connectionId: string,
    userId: string,
    serverId: string,
  ): Promise<{
    rawToken?: string;
    headers?: Record<string, string>;
    credential?: McpCredentialRow;
    authType?: McpAuthType;
    tokenHint: string | null;
    tokenExpiresAt: Date | null;
    oauthScopes: string[] | null;
    hasCredential: boolean;
  }> {
    const existingCred = await this.loadCredential(connectionId, userId);
    if (!existingCred) {
      return {
        tokenHint: null,
        tokenExpiresAt: null,
        oauthScopes: null,
        hasCredential: false,
      };
    }

    const encKey = this.requireEncryptionKey();
    const authType =
      existingCred.authType === "oauth" ? "oauth" : ("token" as McpAuthType);
    const headerName = sanitizeHeaderName(existingCred.authHeaderName);
    let accessToken = decryptSecret(existingCred.encryptedToken, encKey);
    let tokenHint = existingCred.tokenHint;
    let tokenExpiresAt = existingCred.tokenExpiresAt;
    let oauthScopes = existingCred.oauthScopes;

    const refreshBufferMs = 60_000;
    const isExpiring =
      authType === "oauth" &&
      tokenExpiresAt !== null &&
      tokenExpiresAt.getTime() <= Date.now() + refreshBufferMs;

    if (
      isExpiring &&
      existingCred.encryptedRefreshToken &&
      existingCred.oauthTokenEndpoint
    ) {
      const refreshToken = decryptSecret(
        existingCred.encryptedRefreshToken,
        encKey,
      );
      const clientId =
        existingCred.oauthClientId ??
        buildClientMetadata(this.configService.publicAppUrl).client_id;
      try {
        const refreshed = await refreshOAuthToken({
          tokenEndpoint: existingCred.oauthTokenEndpoint,
          refreshToken,
          clientId,
          resource: existingCred.oauthResource,
          allowPrivate: this.configService.allowPrivateMcpUrls,
        });
        accessToken = refreshed.accessToken;
        tokenHint = maskApiKeyHint(accessToken);
        tokenExpiresAt = refreshed.expiresIn
          ? new Date(Date.now() + refreshed.expiresIn * 1000)
          : null;
        oauthScopes = refreshed.scopes ?? existingCred.oauthScopes;
        const encryptedToken = encryptSecret(accessToken, encKey);
        const encryptedRefreshToken = refreshed.refreshToken
          ? encryptSecret(refreshed.refreshToken, encKey)
          : existingCred.encryptedRefreshToken;
        const now = new Date();
        await this.dbService.db
          .update(mcpCredentials)
          .set({
            encryptedToken,
            encryptedRefreshToken,
            tokenHint,
            tokenExpiresAt,
            oauthScopes,
            updatedAt: now,
          })
          .where(
            and(
              eq(mcpCredentials.id, existingCred.id),
              eq(mcpCredentials.userId, userId),
            ),
          );
        logStructured("info", "mcp.oauth.token_refreshed", {
          serverId,
          userId,
          connectionId,
        });
      } catch (err) {
        const safeError = sanitizeMcpError(err, refreshToken);
        await this.dbService.db
          .update(mcpConnections)
          .set({
            status: "error",
            lastError: "OAuth session expired; reconnect required.",
            updatedAt: new Date(),
          })
          .where(
            and(
              eq(mcpConnections.id, connectionId),
              eq(mcpConnections.userId, userId),
            ),
          );
        logStructured("warn", "mcp.oauth.refresh_failed", {
          serverId,
          userId,
          connectionId,
          error: safeError,
        });
        throw new BadGatewayException(
          "OAuth session expired; please reconnect this MCP server.",
        );
      }
    }

    return {
      rawToken: accessToken,
      headers: buildAuthHeaders(headerName, accessToken),
      credential: existingCred,
      authType,
      tokenHint,
      tokenExpiresAt,
      oauthScopes,
      hasCredential: true,
    };
  }

  getClientMetadata(): McpOAuthClientMetadata {
    return buildClientMetadata(this.configService.publicAppUrl);
  }

  async startOAuth(
    user: AuthenticatedUser,
    serverId: string,
    dto: StartMcpOAuthRequest,
  ): Promise<StartMcpOAuthResponse> {
    const server = await this.findVisibleServer(user.id, serverId);
    const encKey = this.requireEncryptionKey();

    let metadata: Awaited<ReturnType<typeof discoverOAuthMetadata>>;
    try {
      metadata = await discoverOAuthMetadata(server.url, {
        allowPrivate: this.configService.allowPrivateMcpUrls,
      });
    } catch (err) {
      throw new BadGatewayException(
        err instanceof Error
          ? err.message
          : "Failed to discover OAuth metadata for MCP server",
      );
    }

    const clientMetadata = buildClientMetadata(this.configService.publicAppUrl);
    const redirectUri = clientMetadata.redirect_uris[0] as string;
    const scopes = chooseDefaultScopes(metadata.scopesSupported, dto.scopes);
    const pkce = generatePkcePair();
    const state = generateOAuthState();
    const expiresAt = new Date(Date.now() + MCP_OAUTH_STATE_TTL_MS);

    await this.dbService.db.insert(mcpOAuthStates).values({
      state,
      userId: user.id,
      serverId: server.id,
      locale: dto.locale === "en" ? "en" : "fa",
      codeVerifierEncrypted: encryptSecret(pkce.codeVerifier, encKey),
      authorizationServer: metadata.authorizationServer,
      tokenEndpoint: metadata.tokenEndpoint,
      revocationEndpoint: metadata.revocationEndpoint,
      resource: metadata.resource,
      clientId: clientMetadata.client_id,
      redirectUri,
      scopes,
      expiresAt,
    });

    const authUrl = new URL(metadata.authorizationEndpoint);
    authUrl.searchParams.set("response_type", "code");
    authUrl.searchParams.set("client_id", clientMetadata.client_id);
    authUrl.searchParams.set("redirect_uri", redirectUri);
    authUrl.searchParams.set("code_challenge", pkce.codeChallenge);
    authUrl.searchParams.set("code_challenge_method", pkce.codeChallengeMethod);
    authUrl.searchParams.set("state", state);
    authUrl.searchParams.set("resource", metadata.resource);
    if (scopes.length > 0) {
      authUrl.searchParams.set("scope", scopes.join(" "));
    }

    logStructured("info", "mcp.oauth.started", {
      serverId: server.id,
      serverSlug: server.slug,
      userId: user.id,
      authorizationServer: metadata.authorizationServer,
    });

    return {
      authorizationUrl: authUrl.toString(),
      expiresAt: expiresAt.toISOString(),
      scopes,
    };
  }

  async handleOAuthCallback(query: {
    code?: string;
    state?: string;
    error?: string;
    errorDescription?: string;
  }): Promise<string> {
    const rawState = query.state?.trim();
    if (!rawState) {
      return this.buildSettingsRedirectUrl("fa", {
        mcpOAuth: "error",
        reason: "missing_state",
      });
    }

    const now = new Date();
    const [oauthState] = await this.dbService.db
      .update(mcpOAuthStates)
      .set({ consumedAt: now })
      .where(
        and(
          eq(mcpOAuthStates.state, rawState),
          isNull(mcpOAuthStates.consumedAt),
          gt(mcpOAuthStates.expiresAt, now),
        ),
      )
      .returning();

    if (!oauthState) {
      return this.buildSettingsRedirectUrl("fa", {
        mcpOAuth: "error",
        reason: "invalid_or_expired_state",
      });
    }

    const locale = oauthState.locale === "en" ? "en" : "fa";
    if (query.error) {
      return this.buildSettingsRedirectUrl(locale, {
        mcpOAuth: "error",
        reason: query.error.slice(0, 64),
      });
    }

    const code = query.code?.trim();
    if (!code) {
      return this.buildSettingsRedirectUrl(locale, {
        mcpOAuth: "error",
        reason: "missing_code",
      });
    }

    let server: McpServerRow;
    try {
      server = await this.findVisibleServer(
        oauthState.userId,
        oauthState.serverId,
      );
    } catch {
      return this.buildSettingsRedirectUrl(locale, {
        mcpOAuth: "error",
        reason: "server_not_found",
      });
    }

    const encKey = this.requireEncryptionKey();
    const codeVerifier = decryptSecret(
      oauthState.codeVerifierEncrypted,
      encKey,
    );

    let tokens: Awaited<ReturnType<typeof exchangeAuthorizationCode>>;
    try {
      tokens = await exchangeAuthorizationCode({
        tokenEndpoint: oauthState.tokenEndpoint,
        code,
        codeVerifier,
        redirectUri: oauthState.redirectUri,
        clientId: oauthState.clientId,
        resource: oauthState.resource,
        allowPrivate: this.configService.allowPrivateMcpUrls,
      });
    } catch (err) {
      const safeError = sanitizeMcpError(err);
      logStructured("warn", "mcp.oauth.exchange_failed", {
        serverId: server.id,
        serverSlug: server.slug,
        userId: oauthState.userId,
        error: safeError,
      });
      return this.buildSettingsRedirectUrl(locale, {
        mcpOAuth: "error",
        server: server.slug,
        reason: "token_exchange_failed",
      });
    }

    const [connection] = await this.dbService.db
      .insert(mcpConnections)
      .values({
        serverId: server.id,
        userId: oauthState.userId,
        status: "disconnected",
        discoveredTools: [],
        createdAt: now,
        updatedAt: now,
      })
      .onConflictDoUpdate({
        target: [mcpConnections.serverId, mcpConnections.userId],
        set: { updatedAt: now },
      })
      .returning();

    if (!connection) {
      return this.buildSettingsRedirectUrl(locale, {
        mcpOAuth: "error",
        server: server.slug,
        reason: "connection_failed",
      });
    }

    const encryptedToken = encryptSecret(tokens.accessToken, encKey);
    const encryptedRefreshToken = tokens.refreshToken
      ? encryptSecret(tokens.refreshToken, encKey)
      : null;
    const tokenHint = maskApiKeyHint(tokens.accessToken);
    const tokenExpiresAt = tokens.expiresIn
      ? new Date(Date.now() + tokens.expiresIn * 1000)
      : null;
    const oauthScopes = tokens.scopes ?? oauthState.scopes;

    await this.dbService.db
      .insert(mcpCredentials)
      .values({
        connectionId: connection.id,
        userId: oauthState.userId,
        authType: "oauth",
        authHeaderName: "Authorization",
        encryptedToken,
        encryptedRefreshToken,
        tokenExpiresAt,
        oauthTokenEndpoint: oauthState.tokenEndpoint,
        oauthRevocationEndpoint: oauthState.revocationEndpoint,
        oauthResource: oauthState.resource,
        oauthClientId: oauthState.clientId,
        oauthScopes,
        tokenHint,
        createdAt: now,
        updatedAt: now,
      })
      .onConflictDoUpdate({
        target: mcpCredentials.connectionId,
        set: {
          authType: "oauth",
          authHeaderName: "Authorization",
          encryptedToken,
          encryptedRefreshToken,
          tokenExpiresAt,
          oauthTokenEndpoint: oauthState.tokenEndpoint,
          oauthRevocationEndpoint: oauthState.revocationEndpoint,
          oauthResource: oauthState.resource,
          oauthClientId: oauthState.clientId,
          oauthScopes,
          tokenHint,
          updatedAt: now,
        },
      });

    try {
      const listResult = await withMcpClient(
        {
          url: server.url,
          transport: server.transport as McpTransportType,
          headers: buildAuthHeaders("Authorization", tokens.accessToken),
          allowPrivate: this.configService.allowPrivateMcpUrls,
        },
        (client) => client.listTools(),
      );
      const discoveredTools = filterAndSanitizeTools(
        listResult.tools ?? [],
        server.allowedTools,
      );
      const checkedAt = new Date();
      await this.dbService.db
        .update(mcpConnections)
        .set({
          status: "connected",
          discoveredTools,
          lastHealthCheckAt: checkedAt,
          lastError: null,
          updatedAt: checkedAt,
        })
        .where(eq(mcpConnections.id, connection.id));

      logStructured("info", "mcp.oauth.connected", {
        serverId: server.id,
        serverSlug: server.slug,
        userId: oauthState.userId,
        toolCount: discoveredTools.length,
      });

      return this.buildSettingsRedirectUrl(locale, {
        mcpOAuth: "connected",
        server: server.slug,
      });
    } catch (err) {
      const safeError = sanitizeMcpError(err, tokens.accessToken);
      await this.dbService.db
        .update(mcpConnections)
        .set({
          status: "error",
          lastHealthCheckAt: new Date(),
          lastError: safeError,
          updatedAt: new Date(),
        })
        .where(eq(mcpConnections.id, connection.id));
      return this.buildSettingsRedirectUrl(locale, {
        mcpOAuth: "error",
        server: server.slug,
        reason: "tool_discovery_failed",
      });
    }
  }

  async connectServer(
    user: AuthenticatedUser,
    serverId: string,
    dto: ConnectMcpServerRequest,
  ): Promise<McpConnection> {
    const server = await this.findVisibleServer(user.id, serverId);
    const now = new Date();

    const [connection] = await this.dbService.db
      .insert(mcpConnections)
      .values({
        serverId: server.id,
        userId: user.id,
        status: "disconnected",
        discoveredTools: [],
        createdAt: now,
        updatedAt: now,
      })
      .onConflictDoUpdate({
        target: [mcpConnections.serverId, mcpConnections.userId],
        set: { updatedAt: now },
      })
      .returning();

    if (!connection) {
      throw new InternalServerErrorException("Failed to upsert MCP connection");
    }

    let rawToken: string | undefined;
    let authType: McpAuthType | undefined;
    let tokenHint: string | null = null;
    let tokenExpiresAt: Date | null = null;
    let oauthScopes: string[] | null = null;
    let hasCredential = false;
    let headers: Record<string, string> | undefined;

    if (dto.authToken) {
      const authHeaderName = sanitizeHeaderName(dto.authHeaderName);
      rawToken = dto.authToken;
      authType = "token";
      const encryptedToken = encryptSecret(
        rawToken,
        this.requireEncryptionKey(),
      );
      tokenHint = maskApiKeyHint(rawToken);
      hasCredential = true;
      headers = buildAuthHeaders(authHeaderName, rawToken);

      await this.dbService.db
        .insert(mcpCredentials)
        .values({
          connectionId: connection.id,
          userId: user.id,
          authType: "token",
          authHeaderName,
          encryptedToken,
          encryptedRefreshToken: null,
          tokenExpiresAt: null,
          oauthTokenEndpoint: null,
          oauthRevocationEndpoint: null,
          oauthResource: null,
          oauthClientId: null,
          oauthScopes: null,
          tokenHint,
          createdAt: now,
          updatedAt: now,
        })
        .onConflictDoUpdate({
          target: mcpCredentials.connectionId,
          set: {
            authType: "token",
            authHeaderName,
            encryptedToken,
            encryptedRefreshToken: null,
            tokenExpiresAt: null,
            oauthTokenEndpoint: null,
            oauthRevocationEndpoint: null,
            oauthResource: null,
            oauthClientId: null,
            oauthScopes: null,
            tokenHint,
            updatedAt: now,
          },
        });
    } else {
      const resolved = await this.resolveFreshAuthHeaders(
        connection.id,
        user.id,
        server.id,
      );
      rawToken = resolved.rawToken;
      headers = resolved.headers;
      authType = resolved.authType;
      tokenHint = resolved.tokenHint;
      tokenExpiresAt = resolved.tokenExpiresAt;
      oauthScopes = resolved.oauthScopes;
      hasCredential = resolved.hasCredential;
    }

    try {
      const listResult = await withMcpClient(
        {
          url: server.url,
          transport: server.transport as McpTransportType,
          headers,
          allowPrivate: this.configService.allowPrivateMcpUrls,
        },
        (client) => client.listTools(),
      );

      const discoveredTools = filterAndSanitizeTools(
        listResult.tools ?? [],
        server.allowedTools,
      );

      const checkedAt = new Date();
      const [updated] = await this.dbService.db
        .update(mcpConnections)
        .set({
          status: "connected",
          discoveredTools,
          lastHealthCheckAt: checkedAt,
          lastError: null,
          updatedAt: checkedAt,
        })
        .where(
          and(
            eq(mcpConnections.id, connection.id),
            eq(mcpConnections.userId, user.id),
          ),
        )
        .returning();

      logStructured("info", "mcp.connection.connected", {
        serverId: server.id,
        serverSlug: server.slug,
        userId: user.id,
        toolCount: discoveredTools.length,
      });

      return toMcpConnection(updated ?? connection, {
        serverSlug: server.slug,
        serverName: server.name,
        ...(authType ? { authType } : {}),
        hasCredential,
        tokenHint,
        tokenExpiresAt,
        oauthScopes,
      });
    } catch (err) {
      let safeError = sanitizeMcpError(err, rawToken);
      if (
        !hasCredential &&
        (/\b401\b/.test(safeError) || /unauthorized/i.test(safeError))
      ) {
        const hasOAuth = await discoverOAuthMetadata(server.url, {
          allowPrivate: this.configService.allowPrivateMcpUrls,
        })
          .then(() => true)
          .catch(() => false);
        if (hasOAuth) {
          safeError =
            "OAUTH_REQUIRED: This server requires OAuth sign-in. Use Sign in with OAuth.";
        }
      }
      const checkedAt = new Date();

      await this.dbService.db
        .update(mcpConnections)
        .set({
          status: "error",
          lastHealthCheckAt: checkedAt,
          lastError: safeError,
          updatedAt: checkedAt,
        })
        .where(
          and(
            eq(mcpConnections.id, connection.id),
            eq(mcpConnections.userId, user.id),
          ),
        );

      logStructured("warn", "mcp.connection.failed", {
        serverId: server.id,
        serverSlug: server.slug,
        userId: user.id,
        error: safeError,
      });

      throw new BadGatewayException(
        `Failed to connect to MCP server "${server.slug}": ${safeError}`,
      );
    }
  }

  async disconnectServer(
    userId: string,
    serverId: string,
  ): Promise<McpConnection> {
    const [row] = await this.dbService.db
      .select({
        connection: mcpConnections,
        serverSlug: mcpServers.slug,
        serverName: mcpServers.name,
      })
      .from(mcpConnections)
      .innerJoin(mcpServers, eq(mcpServers.id, mcpConnections.serverId))
      .where(
        and(
          eq(mcpConnections.serverId, serverId),
          eq(mcpConnections.userId, userId),
        ),
      )
      .limit(1);

    if (!row) {
      throw new NotFoundException("MCP connection not found");
    }

    const existingCred = await this.loadCredential(row.connection.id, userId);
    if (
      existingCred?.authType === "oauth" &&
      existingCred.oauthRevocationEndpoint
    ) {
      const encKey = this.requireEncryptionKey();
      const clientId =
        existingCred.oauthClientId ??
        buildClientMetadata(this.configService.publicAppUrl).client_id;
      const tokenToRevoke = existingCred.encryptedRefreshToken
        ? decryptSecret(existingCred.encryptedRefreshToken, encKey)
        : decryptSecret(existingCred.encryptedToken, encKey);
      await revokeOAuthToken({
        revocationEndpoint: existingCred.oauthRevocationEndpoint,
        token: tokenToRevoke,
        clientId,
        tokenTypeHint: existingCred.encryptedRefreshToken
          ? "refresh_token"
          : "access_token",
        allowPrivate: this.configService.allowPrivateMcpUrls,
      });
    }

    const now = new Date();
    const updated = await this.dbService.db.transaction(async (tx) => {
      await tx
        .delete(mcpCredentials)
        .where(
          and(
            eq(mcpCredentials.connectionId, row.connection.id),
            eq(mcpCredentials.userId, userId),
          ),
        );

      const [updatedConn] = await tx
        .update(mcpConnections)
        .set({
          status: "disconnected",
          lastError: null,
          updatedAt: now,
        })
        .where(
          and(
            eq(mcpConnections.id, row.connection.id),
            eq(mcpConnections.userId, userId),
          ),
        )
        .returning();

      return updatedConn;
    });

    logStructured("info", "mcp.connection.disconnected", {
      serverId,
      serverSlug: row.serverSlug,
      userId,
    });

    return toMcpConnection(updated ?? row.connection, {
      serverSlug: row.serverSlug,
      serverName: row.serverName,
      hasCredential: false,
      tokenHint: null,
    });
  }

  async listConnections(userId: string): Promise<McpConnection[]> {
    const rows = await this.dbService.db
      .select({
        connection: mcpConnections,
        serverSlug: mcpServers.slug,
        serverName: mcpServers.name,
        credentialId: mcpCredentials.id,
        authType: mcpCredentials.authType,
        tokenHint: mcpCredentials.tokenHint,
        tokenExpiresAt: mcpCredentials.tokenExpiresAt,
        oauthScopes: mcpCredentials.oauthScopes,
      })
      .from(mcpConnections)
      .innerJoin(mcpServers, eq(mcpServers.id, mcpConnections.serverId))
      .leftJoin(
        mcpCredentials,
        and(
          eq(mcpCredentials.connectionId, mcpConnections.id),
          eq(mcpCredentials.userId, userId),
        ),
      )
      .where(eq(mcpConnections.userId, userId))
      .orderBy(asc(mcpConnections.createdAt));

    return rows.map((row) =>
      toMcpConnection(row.connection, {
        serverSlug: row.serverSlug,
        serverName: row.serverName,
        ...(row.authType === "oauth" || row.authType === "token"
          ? { authType: row.authType }
          : {}),
        hasCredential: Boolean(row.credentialId),
        tokenHint: row.tokenHint,
        tokenExpiresAt: row.tokenExpiresAt,
        oauthScopes: row.oauthScopes,
      }),
    );
  }

  async listPermissions(userId: string): Promise<ToolPermission[]> {
    const rows = await this.dbService.db
      .select()
      .from(toolPermissions)
      .where(eq(toolPermissions.userId, userId))
      .orderBy(asc(toolPermissions.createdAt));

    return rows.map(toToolPermission);
  }

  async upsertPermission(
    userId: string,
    dto: UpsertToolPermissionRequest,
  ): Promise<ToolPermission> {
    const now = new Date();
    const [row] = await this.dbService.db
      .insert(toolPermissions)
      .values({
        userId,
        toolPattern: dto.toolPattern,
        allowed: dto.allowed,
        requireApproval: dto.requireApproval,
        createdAt: now,
        updatedAt: now,
      })
      .onConflictDoUpdate({
        target: [toolPermissions.userId, toolPermissions.toolPattern],
        set: {
          allowed: dto.allowed,
          requireApproval: dto.requireApproval,
          updatedAt: now,
        },
      })
      .returning();

    if (!row) {
      throw new InternalServerErrorException(
        "Failed to save tool permission rule",
      );
    }

    return toToolPermission(row);
  }

  async deletePermission(
    userId: string,
    id: string,
  ): Promise<{ deleted: true; id: string }> {
    const [deleted] = await this.dbService.db
      .delete(toolPermissions)
      .where(
        and(eq(toolPermissions.id, id), eq(toolPermissions.userId, userId)),
      )
      .returning({ id: toolPermissions.id });

    if (!deleted) {
      throw new NotFoundException("Tool permission rule not found");
    }

    return { deleted: true, id: deleted.id };
  }

  async listPermittedToolsForUser(userId: string): Promise<PermittedMcpTool[]> {
    const [rows, perms] = await Promise.all([
      this.dbService.db
        .select({
          connection: mcpConnections,
          server: mcpServers,
        })
        .from(mcpConnections)
        .innerJoin(mcpServers, eq(mcpServers.id, mcpConnections.serverId))
        .where(
          and(
            eq(mcpConnections.userId, userId),
            eq(mcpConnections.status, "connected"),
            eq(mcpServers.enabled, true),
            or(
              eq(mcpServers.scope, "global"),
              eq(mcpServers.ownerUserId, userId),
            ),
          ),
        )
        .orderBy(asc(mcpServers.slug)),
      this.dbService.db
        .select({
          toolPattern: toolPermissions.toolPattern,
          allowed: toolPermissions.allowed,
          requireApproval: toolPermissions.requireApproval,
        })
        .from(toolPermissions)
        .where(eq(toolPermissions.userId, userId)),
    ]);

    const permitted: PermittedMcpTool[] = [];
    for (const { connection, server } of rows) {
      const allowSet =
        server.allowedTools && server.allowedTools.length > 0
          ? new Set(server.allowedTools)
          : null;

      for (const tool of connection.discoveredTools ?? []) {
        if (allowSet && !allowSet.has(tool.name)) {
          continue;
        }
        const fullName = `mcp.${server.slug}.${tool.name}`;
        const decision = evaluatePermission(perms, fullName);
        if (!decision.allowed) {
          continue;
        }
        permitted.push({
          fullName,
          serverId: server.id,
          serverSlug: server.slug,
          toolName: tool.name,
          description: tool.description,
          inputSchema: tool.inputSchema,
          requireApproval: decision.requireApproval,
        });
      }
    }

    return permitted;
  }

  async invokeUserTool(
    userId: string,
    serverIdOrSlug: string,
    toolName: string,
    args: Record<string, unknown>,
  ): Promise<InvokeMcpToolResult> {
    const server = await this.findVisibleServerByIdOrSlug(
      userId,
      serverIdOrSlug,
    );

    if (!server.enabled) {
      throw new ForbiddenException(`MCP server "${server.slug}" is disabled`);
    }

    const [connection] = await this.dbService.db
      .select()
      .from(mcpConnections)
      .where(
        and(
          eq(mcpConnections.serverId, server.id),
          eq(mcpConnections.userId, userId),
          eq(mcpConnections.status, "connected"),
        ),
      )
      .limit(1);

    if (!connection) {
      throw new NotFoundException(
        `No active MCP connection found for server "${server.slug}"`,
      );
    }

    if (
      server.allowedTools &&
      server.allowedTools.length > 0 &&
      !server.allowedTools.includes(toolName)
    ) {
      throw new ForbiddenException(
        `Tool "${toolName}" is not allowed on MCP server "${server.slug}"`,
      );
    }

    const perms = await this.dbService.db
      .select({
        toolPattern: toolPermissions.toolPattern,
        allowed: toolPermissions.allowed,
        requireApproval: toolPermissions.requireApproval,
      })
      .from(toolPermissions)
      .where(eq(toolPermissions.userId, userId));

    const fullName = `mcp.${server.slug}.${toolName}`;
    const decision = evaluatePermission(perms, fullName);
    if (!decision.allowed) {
      throw new ForbiddenException(
        `Tool "${fullName}" is denied by user permission rules`,
      );
    }

    const { rawToken, headers } = await this.resolveFreshAuthHeaders(
      connection.id,
      userId,
      server.id,
    );

    const startedAt = Date.now();
    try {
      const result = await withMcpClient(
        {
          url: server.url,
          transport: server.transport as McpTransportType,
          headers,
          allowPrivate: this.configService.allowPrivateMcpUrls,
        },
        (client) =>
          client.callTool({
            name: toolName,
            arguments: args,
          }),
      );

      const redactedResult =
        result && typeof result === "object" && !Array.isArray(result)
          ? redactRecord(result as Record<string, unknown>)
          : { value: result };

      logStructured("info", "mcp.tool.invoked", {
        userId,
        serverId: server.id,
        serverSlug: server.slug,
        toolName,
        durationMs: Date.now() - startedAt,
      });

      return {
        untrusted: true,
        source: "mcp",
        server: server.slug,
        tool: toolName,
        data: redactedResult,
      };
    } catch (err) {
      const safeError = sanitizeMcpError(err, rawToken);
      logStructured("warn", "mcp.tool.failed", {
        userId,
        serverId: server.id,
        serverSlug: server.slug,
        toolName,
        durationMs: Date.now() - startedAt,
        error: safeError,
      });
      throw new BadGatewayException(
        `MCP tool invocation failed for "${fullName}": ${safeError}`,
      );
    }
  }
}
