import { type PermittedMcpTool, PermittedMcpToolSchema } from "@buildup/shared";
import {
  Body,
  Controller,
  Get,
  Header,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Post,
  UseGuards,
} from "@nestjs/common";
import {
  ApiBody,
  ApiForbiddenResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiParam,
  ApiTags,
  ApiUnauthorizedResponse,
} from "@nestjs/swagger";
import { z } from "zod";

import { Public } from "../auth/decorators/public.decorator.js";
import { InternalWorkerGuard } from "../common/guards/internal-worker.guard.js";
import { ZodValidationPipe } from "../common/pipes/zod-validation.pipe.js";
import { zodToOpenApiSchema } from "../docs/openapi.js";
import { type InvokeMcpToolResult, McpService } from "./mcp.service.js";

const InternalInvokeMcpToolRequestSchema = z.object({
  serverSlugOrId: z.string().trim().min(1).max(128),
  toolName: z.string().trim().min(1).max(128),
  args: z.record(z.string(), z.unknown()).default({}),
});
type InternalInvokeMcpToolRequest = z.infer<
  typeof InternalInvokeMcpToolRequestSchema
>;

const InvokeMcpToolResultSchema = z.object({
  untrusted: z.literal(true),
  source: z.literal("mcp"),
  server: z.string(),
  tool: z.string(),
  data: z.record(z.string(), z.unknown()),
});

@ApiTags("Internal")
@Public()
@UseGuards(InternalWorkerGuard)
@Controller("internal/mcp/users/:userId")
export class InternalMcpController {
  constructor(private readonly mcpService: McpService) {}

  @Get("tools")
  @Header("Cache-Control", "no-store")
  @ApiOperation({
    summary:
      "List permitted MCP tools for a user on behalf of an internal agent worker",
  })
  @ApiParam({ name: "userId", format: "uuid" })
  @ApiOkResponse({
    schema: zodToOpenApiSchema(z.array(PermittedMcpToolSchema)),
  })
  @ApiUnauthorizedResponse({ description: "Invalid or missing worker secret" })
  listUserTools(
    @Param("userId", new ParseUUIDPipe({ version: "4" })) userId: string,
  ): Promise<PermittedMcpTool[]> {
    return this.mcpService.listPermittedToolsForUser(userId);
  }

  @Post("invoke")
  @HttpCode(HttpStatus.OK)
  @Header("Cache-Control", "no-store")
  @ApiOperation({
    summary:
      "Invoke a user-scoped MCP tool on behalf of an internal agent worker",
  })
  @ApiParam({ name: "userId", format: "uuid" })
  @ApiBody({ schema: zodToOpenApiSchema(InternalInvokeMcpToolRequestSchema) })
  @ApiOkResponse({ schema: zodToOpenApiSchema(InvokeMcpToolResultSchema) })
  @ApiForbiddenResponse({
    description: "Tool is not allowed by server allowlist or user permissions",
  })
  @ApiNotFoundResponse({ description: "MCP server or connection not found" })
  @ApiUnauthorizedResponse({ description: "Invalid or missing worker secret" })
  invokeUserTool(
    @Param("userId", new ParseUUIDPipe({ version: "4" })) userId: string,
    @Body(new ZodValidationPipe(InternalInvokeMcpToolRequestSchema))
    body: InternalInvokeMcpToolRequest,
  ): Promise<InvokeMcpToolResult> {
    return this.mcpService.invokeUserTool(
      userId,
      body.serverSlugOrId,
      body.toolName,
      body.args,
    );
  }
}
