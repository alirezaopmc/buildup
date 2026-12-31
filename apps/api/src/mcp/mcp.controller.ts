import {
  type ConnectMcpServerRequest,
  ConnectMcpServerRequestSchema,
  type CreateMcpServerRequest,
  CreateMcpServerRequestSchema,
  type InvokeMcpToolRequest,
  InvokeMcpToolRequestSchema,
  type McpConnection,
  McpConnectionSchema,
  type McpOAuthClientMetadata,
  McpOAuthClientMetadataSchema,
  type McpServer,
  McpServerSchema,
  type StartMcpOAuthRequest,
  StartMcpOAuthRequestSchema,
  type StartMcpOAuthResponse,
  StartMcpOAuthResponseSchema,
  type ToolPermission,
  ToolPermissionSchema,
  type UpsertToolPermissionRequest,
  UpsertToolPermissionRequestSchema,
} from "@buildup/shared";
import {
  Body,
  Controller,
  Delete,
  Get,
  Header,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Post,
  Put,
  Query,
  Res,
  UseGuards,
} from "@nestjs/common";
import {
  ApiBearerAuth,
  ApiBody,
  ApiConflictResponse,
  ApiCreatedResponse,
  ApiForbiddenResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiParam,
  ApiTags,
  ApiUnauthorizedResponse,
} from "@nestjs/swagger";
import type { Response } from "express";
import { z } from "zod";

import type { AuthenticatedUser } from "../auth/auth.types.js";
import { CurrentUser } from "../auth/decorators/current-user.decorator.js";
import { Public } from "../auth/decorators/public.decorator.js";
import { RateLimitGuard } from "../common/guards/rate-limit.guard.js";
import { ZodValidationPipe } from "../common/pipes/zod-validation.pipe.js";
import { zodToOpenApiSchema } from "../docs/openapi.js";
import { type InvokeMcpToolResult, McpService } from "./mcp.service.js";

const DeleteResultSchema = z.object({
  deleted: z.literal(true),
  id: z.string().uuid(),
});

const InvokeMcpToolResultSchema = z.object({
  untrusted: z.literal(true),
  source: z.literal("mcp"),
  server: z.string(),
  tool: z.string(),
  data: z.record(z.string(), z.unknown()),
});

@ApiTags("MCP")
@ApiBearerAuth("bearer")
@Controller()
export class McpController {
  constructor(private readonly mcpService: McpService) {}

  @Post("mcp/servers")
  @HttpCode(HttpStatus.CREATED)
  @Header("Cache-Control", "no-store")
  @ApiOperation({ summary: "Register a user-scoped or global MCP server" })
  @ApiBody({ schema: zodToOpenApiSchema(CreateMcpServerRequestSchema) })
  @ApiCreatedResponse({ schema: zodToOpenApiSchema(McpServerSchema) })
  @ApiConflictResponse({ description: "MCP server slug already exists" })
  @ApiForbiddenResponse({
    description: "Only administrators can create global MCP servers",
  })
  @ApiUnauthorizedResponse({ description: "Authentication required" })
  createServer(
    @CurrentUser() user: AuthenticatedUser,
    @Body(new ZodValidationPipe(CreateMcpServerRequestSchema))
    body: CreateMcpServerRequest,
  ): Promise<McpServer> {
    return this.mcpService.createServer(user, body);
  }

  @Get("mcp/servers")
  @Header("Cache-Control", "no-store")
  @ApiOperation({ summary: "List MCP servers visible to the current user" })
  @ApiOkResponse({ schema: zodToOpenApiSchema(z.array(McpServerSchema)) })
  @ApiUnauthorizedResponse({ description: "Authentication required" })
  listServers(@CurrentUser() user: AuthenticatedUser): Promise<McpServer[]> {
    return this.mcpService.listServers(user);
  }

  @Delete("mcp/servers/:id")
  @Header("Cache-Control", "no-store")
  @ApiOperation({ summary: "Delete an MCP server" })
  @ApiParam({ name: "id", format: "uuid" })
  @ApiOkResponse({ schema: zodToOpenApiSchema(DeleteResultSchema) })
  @ApiForbiddenResponse({
    description: "Only administrators can delete global MCP servers",
  })
  @ApiNotFoundResponse({ description: "MCP server not found" })
  @ApiUnauthorizedResponse({ description: "Authentication required" })
  deleteServer(
    @CurrentUser() user: AuthenticatedUser,
    @Param("id", new ParseUUIDPipe({ version: "4" })) id: string,
  ): Promise<{ deleted: true; id: string }> {
    return this.mcpService.deleteServer(user, id);
  }

  @Public()
  @Get("mcp/oauth/client-metadata")
  @Header("Cache-Control", "public, max-age=300")
  @ApiOperation({
    summary:
      "Serve Buildup's OAuth 2.1 Client ID Metadata Document for MCP servers",
  })
  @ApiOkResponse({ schema: zodToOpenApiSchema(McpOAuthClientMetadataSchema) })
  getOAuthClientMetadata(): McpOAuthClientMetadata {
    return this.mcpService.getClientMetadata();
  }

  @Public()
  @Get("mcp/oauth/callback")
  @Header("Cache-Control", "no-store")
  @ApiOperation({
    summary: "Handle OAuth 2.1 authorization code callback for MCP servers",
  })
  async oauthCallback(
    @Res() res: Response,
    @Query("code") code?: string,
    @Query("state") state?: string,
    @Query("error") error?: string,
    @Query("error_description") errorDescription?: string,
  ): Promise<void> {
    const redirectUrl = await this.mcpService.handleOAuthCallback({
      code,
      state,
      error,
      errorDescription,
    });
    res.redirect(HttpStatus.FOUND, redirectUrl);
  }

  @Post("mcp/servers/:id/oauth/start")
  @HttpCode(HttpStatus.OK)
  @Header("Cache-Control", "no-store")
  @ApiOperation({
    summary:
      "Start an OAuth 2.1 + PKCE sign-in flow for an MCP server via RFC 9728 discovery",
  })
  @ApiParam({ name: "id", format: "uuid" })
  @ApiBody({ schema: zodToOpenApiSchema(StartMcpOAuthRequestSchema) })
  @ApiOkResponse({ schema: zodToOpenApiSchema(StartMcpOAuthResponseSchema) })
  @ApiNotFoundResponse({ description: "MCP server not found" })
  @ApiUnauthorizedResponse({ description: "Authentication required" })
  startOAuth(
    @CurrentUser() user: AuthenticatedUser,
    @Param("id", new ParseUUIDPipe({ version: "4" })) id: string,
    @Body(new ZodValidationPipe(StartMcpOAuthRequestSchema))
    body: StartMcpOAuthRequest,
  ): Promise<StartMcpOAuthResponse> {
    return this.mcpService.startOAuth(user, id, body);
  }

  @Post("mcp/servers/:id/connect")
  @HttpCode(HttpStatus.OK)
  @Header("Cache-Control", "no-store")
  @ApiOperation({
    summary:
      "Connect the current user to an MCP server and discover permitted tools",
  })
  @ApiParam({ name: "id", format: "uuid" })
  @ApiBody({ schema: zodToOpenApiSchema(ConnectMcpServerRequestSchema) })
  @ApiOkResponse({ schema: zodToOpenApiSchema(McpConnectionSchema) })
  @ApiNotFoundResponse({ description: "MCP server not found" })
  @ApiUnauthorizedResponse({ description: "Authentication required" })
  connectServer(
    @CurrentUser() user: AuthenticatedUser,
    @Param("id", new ParseUUIDPipe({ version: "4" })) id: string,
    @Body(new ZodValidationPipe(ConnectMcpServerRequestSchema))
    body: ConnectMcpServerRequest,
  ): Promise<McpConnection> {
    return this.mcpService.connectServer(user, id, body);
  }

  @Post("mcp/servers/:id/disconnect")
  @HttpCode(HttpStatus.OK)
  @Header("Cache-Control", "no-store")
  @ApiOperation({
    summary:
      "Disconnect the current user from an MCP server and delete stored credentials",
  })
  @ApiParam({ name: "id", format: "uuid" })
  @ApiOkResponse({ schema: zodToOpenApiSchema(McpConnectionSchema) })
  @ApiNotFoundResponse({ description: "MCP connection not found" })
  @ApiUnauthorizedResponse({ description: "Authentication required" })
  disconnectServer(
    @CurrentUser() user: AuthenticatedUser,
    @Param("id", new ParseUUIDPipe({ version: "4" })) id: string,
  ): Promise<McpConnection> {
    return this.mcpService.disconnectServer(user.id, id);
  }

  @Get("mcp/connections")
  @Header("Cache-Control", "no-store")
  @ApiOperation({ summary: "List the current user's MCP connections" })
  @ApiOkResponse({ schema: zodToOpenApiSchema(z.array(McpConnectionSchema)) })
  @ApiUnauthorizedResponse({ description: "Authentication required" })
  listConnections(
    @CurrentUser() user: AuthenticatedUser,
  ): Promise<McpConnection[]> {
    return this.mcpService.listConnections(user.id);
  }

  @Post("mcp/servers/:id/tools/:toolName/invoke")
  @UseGuards(RateLimitGuard)
  @HttpCode(HttpStatus.OK)
  @Header("Cache-Control", "no-store")
  @ApiOperation({
    summary: "Invoke a tool on a connected MCP server for the current user",
  })
  @ApiParam({ name: "id", format: "uuid" })
  @ApiParam({ name: "toolName", type: String })
  @ApiBody({ schema: zodToOpenApiSchema(InvokeMcpToolRequestSchema) })
  @ApiOkResponse({ schema: zodToOpenApiSchema(InvokeMcpToolResultSchema) })
  @ApiForbiddenResponse({
    description: "Tool is not allowed by server allowlist or user permissions",
  })
  @ApiNotFoundResponse({ description: "MCP server or connection not found" })
  @ApiUnauthorizedResponse({ description: "Authentication required" })
  invokeTool(
    @CurrentUser() user: AuthenticatedUser,
    @Param("id", new ParseUUIDPipe({ version: "4" })) id: string,
    @Param("toolName") toolName: string,
    @Body(new ZodValidationPipe(InvokeMcpToolRequestSchema))
    body: InvokeMcpToolRequest,
  ): Promise<InvokeMcpToolResult> {
    return this.mcpService.invokeUserTool(user.id, id, toolName, body.args);
  }

  @Get("tool-permissions")
  @Header("Cache-Control", "no-store")
  @ApiOperation({ summary: "List the current user's tool permission rules" })
  @ApiOkResponse({ schema: zodToOpenApiSchema(z.array(ToolPermissionSchema)) })
  @ApiUnauthorizedResponse({ description: "Authentication required" })
  listPermissions(
    @CurrentUser() user: AuthenticatedUser,
  ): Promise<ToolPermission[]> {
    return this.mcpService.listPermissions(user.id);
  }

  @Put("tool-permissions")
  @Header("Cache-Control", "no-store")
  @ApiOperation({
    summary: "Create or update a tool permission rule for the current user",
  })
  @ApiBody({ schema: zodToOpenApiSchema(UpsertToolPermissionRequestSchema) })
  @ApiOkResponse({ schema: zodToOpenApiSchema(ToolPermissionSchema) })
  @ApiUnauthorizedResponse({ description: "Authentication required" })
  upsertPermission(
    @CurrentUser() user: AuthenticatedUser,
    @Body(new ZodValidationPipe(UpsertToolPermissionRequestSchema))
    body: UpsertToolPermissionRequest,
  ): Promise<ToolPermission> {
    return this.mcpService.upsertPermission(user.id, body);
  }

  @Delete("tool-permissions/:id")
  @Header("Cache-Control", "no-store")
  @ApiOperation({ summary: "Delete a tool permission rule" })
  @ApiParam({ name: "id", format: "uuid" })
  @ApiOkResponse({ schema: zodToOpenApiSchema(DeleteResultSchema) })
  @ApiNotFoundResponse({ description: "Tool permission rule not found" })
  @ApiUnauthorizedResponse({ description: "Authentication required" })
  deletePermission(
    @CurrentUser() user: AuthenticatedUser,
    @Param("id", new ParseUUIDPipe({ version: "4" })) id: string,
  ): Promise<{ deleted: true; id: string }> {
    return this.mcpService.deletePermission(user.id, id);
  }
}
