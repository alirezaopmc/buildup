import {
  type ConnectMcpServerRequest,
  type CreateMcpServerRequest,
  type McpConnection,
  type McpConnectionStatus,
  type McpDiscoveredTool,
  type McpServer,
  type McpServerScope,
  type McpTransportType,
  type PermittedMcpTool,
  redactRecord,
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
import { and, asc, eq, or } from "drizzle-orm";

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
  mcpServers,
  type ToolPermissionRow,
  toolPermissions,
} from "../db/schema.js";
import { withMcpClient } from "./mcp-client.util.js";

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
    tokenHint?: string | null;
    hasCredential?: boolean;
  },
): McpConnection {
  return {
    id: row.id,
    serverId: row.serverId,
    ...(meta?.serverSlug ? { serverSlug: meta.serverSlug } : {}),
    ...(meta?.serverName ? { serverName: meta.serverName } : {}),
    userId: row.userId,
    status: row.status as McpConnectionStatus,
    hasCredential: meta?.hasCredential ?? Boolean(meta?.tokenHint),
    tokenHint: meta?.tokenHint ?? null,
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
    let authHeaderName = "Authorization";
    let tokenHint: string | null = null;
    let hasCredential = false;

    if (dto.authToken) {
      authHeaderName = sanitizeHeaderName(dto.authHeaderName);
      rawToken = dto.authToken;
      const encryptedToken = encryptSecret(
        rawToken,
        this.requireEncryptionKey(),
      );
      tokenHint = maskApiKeyHint(rawToken);
      hasCredential = true;

      await this.dbService.db
        .insert(mcpCredentials)
        .values({
          connectionId: connection.id,
          userId: user.id,
          authHeaderName,
          encryptedToken,
          tokenHint,
          createdAt: now,
          updatedAt: now,
        })
        .onConflictDoUpdate({
          target: mcpCredentials.connectionId,
          set: {
            authHeaderName,
            encryptedToken,
            tokenHint,
            updatedAt: now,
          },
        });
    } else {
      const existingCred = await this.loadCredential(connection.id, user.id);
      if (existingCred) {
        authHeaderName = sanitizeHeaderName(existingCred.authHeaderName);
        rawToken = decryptSecret(
          existingCred.encryptedToken,
          this.requireEncryptionKey(),
        );
        tokenHint = existingCred.tokenHint;
        hasCredential = true;
      }
    }

    const headers = rawToken
      ? buildAuthHeaders(authHeaderName, rawToken)
      : undefined;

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
        hasCredential,
        tokenHint,
      });
    } catch (err) {
      const safeError = sanitizeMcpError(err, rawToken);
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
        tokenHint: mcpCredentials.tokenHint,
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
        hasCredential: Boolean(row.credentialId),
        tokenHint: row.tokenHint,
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

    const credential = await this.loadCredential(connection.id, userId);
    let rawToken: string | undefined;
    let headers: Record<string, string> | undefined;

    if (credential) {
      const headerName = sanitizeHeaderName(credential.authHeaderName);
      rawToken = decryptSecret(
        credential.encryptedToken,
        this.requireEncryptionKey(),
      );
      headers = buildAuthHeaders(headerName, rawToken);
    }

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
