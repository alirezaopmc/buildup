import {
  type BrowserArtifact,
  BrowserArtifactSchema,
  type BrowserCommandResult,
  BrowserCommandResultSchema,
  type BrowserControlTransferResponse,
  BrowserControlTransferResponseSchema,
  type BrowserSession,
  BrowserSessionSchema,
  type CreateBrowserSessionRequest,
  CreateBrowserSessionRequestSchema,
  type ExecuteBrowserCommandRequest,
  ExecuteBrowserCommandRequestSchema,
  type ViewerTicketResponse,
  ViewerTicketResponseSchema,
} from "@buildup/shared";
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
  Query,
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
  ApiQuery,
  ApiServiceUnavailableResponse,
  ApiTags,
} from "@nestjs/swagger";
import { z } from "zod";

import {
  ArtifactsService,
  type SignedArtifactUrlResponse,
} from "../artifacts/artifacts.service.js";
import type { AuthenticatedUser } from "../auth/auth.types.js";
import { CurrentUser } from "../auth/decorators/current-user.decorator.js";
import { ZodValidationPipe } from "../common/pipes/zod-validation.pipe.js";
import { zodToOpenApiSchema } from "../docs/openapi.js";
import {
  type BackupStorageStateResponse,
  SessionManagerService,
} from "./session-manager.service.js";

const OptionalCreateSessionSchema = z.preprocess(
  (value) => value ?? {},
  CreateBrowserSessionRequestSchema,
);

const BackupStateResponseSchema = z.object({
  sessionId: z.string().uuid(),
  backedUp: z.literal(true),
});

const SignedArtifactUrlResponseSchema = z.object({
  artifactId: z.string().uuid(),
  url: z.string().url(),
  expiresInSeconds: z.number().int().positive(),
});

function parseExpiresInSeconds(raw: string | undefined): number {
  if (!raw) {
    return 300;
  }
  const parsed = Number.parseInt(raw.trim(), 10);
  if (!Number.isFinite(parsed) || parsed <= 0) {
    return 300;
  }
  return Math.min(parsed, 3600);
}

@ApiTags("Browser Sessions")
@ApiBearerAuth("bearer")
@Controller()
export class BrowserSessionsController {
  constructor(
    private readonly sessionManager: SessionManagerService,
    private readonly artifactsService: ArtifactsService,
  ) {}

  @Post("conversations/:id/browser-sessions")
  @HttpCode(HttpStatus.CREATED)
  @ApiOperation({
    summary: "Create a managed browser session for a conversation",
  })
  @ApiParam({ name: "id", format: "uuid" })
  @ApiBody({
    required: false,
    schema: zodToOpenApiSchema(CreateBrowserSessionRequestSchema),
  })
  @ApiCreatedResponse({ schema: zodToOpenApiSchema(BrowserSessionSchema) })
  @ApiNotFoundResponse({ description: "Conversation not found" })
  @ApiServiceUnavailableResponse({
    description: "No healthy browser worker available",
  })
  createSession(
    @CurrentUser() user: AuthenticatedUser,
    @Param("id", new ParseUUIDPipe({ version: "4" })) conversationId: string,
    @Body(new ZodValidationPipe(OptionalCreateSessionSchema))
    body: CreateBrowserSessionRequest,
  ): Promise<BrowserSession> {
    return this.sessionManager.createSession(user.id, conversationId, body);
  }

  @Get("conversations/:id/browser-sessions")
  @ApiOperation({
    summary: "List active (non-closed) browser sessions for a conversation",
  })
  @ApiParam({ name: "id", format: "uuid" })
  @ApiOkResponse({
    schema: zodToOpenApiSchema(z.array(BrowserSessionSchema)),
  })
  @ApiNotFoundResponse({ description: "Conversation not found" })
  listConversationSessions(
    @CurrentUser() user: AuthenticatedUser,
    @Param("id", new ParseUUIDPipe({ version: "4" })) conversationId: string,
  ): Promise<BrowserSession[]> {
    return this.sessionManager.listConversationSessions(
      user.id,
      conversationId,
    );
  }

  @Get("browser-sessions/:id")
  @ApiOperation({ summary: "Get browser session status and lease metadata" })
  @ApiParam({ name: "id", format: "uuid" })
  @ApiOkResponse({ schema: zodToOpenApiSchema(BrowserSessionSchema) })
  @ApiNotFoundResponse({ description: "Browser session not found" })
  getSession(
    @CurrentUser() user: AuthenticatedUser,
    @Param("id", new ParseUUIDPipe({ version: "4" })) sessionId: string,
  ): Promise<BrowserSession> {
    return this.sessionManager.getSession(user.id, sessionId);
  }

  @Get("browser-sessions/:id/viewer")
  @Header("Cache-Control", "no-store")
  @ApiOperation({
    summary: "Issue a short-lived viewer ticket for live browser streaming",
  })
  @ApiParam({ name: "id", format: "uuid" })
  @ApiOkResponse({ schema: zodToOpenApiSchema(ViewerTicketResponseSchema) })
  @ApiConflictResponse({
    description: "Browser session is closed, closing, or in error state",
  })
  @ApiNotFoundResponse({ description: "Browser session not found" })
  getViewerTicket(
    @CurrentUser() user: AuthenticatedUser,
    @Param("id", new ParseUUIDPipe({ version: "4" })) sessionId: string,
  ): Promise<ViewerTicketResponse> {
    return this.sessionManager.issueViewerTicket(user.id, sessionId);
  }

  @Post("browser-sessions/:id/commands")
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: "Execute a browser command on the session" })
  @ApiParam({ name: "id", format: "uuid" })
  @ApiBody({ schema: zodToOpenApiSchema(ExecuteBrowserCommandRequestSchema) })
  @ApiOkResponse({ schema: zodToOpenApiSchema(BrowserCommandResultSchema) })
  @ApiConflictResponse({
    description: "Stale leaseVersion or session not accepting commands",
  })
  @ApiForbiddenResponse({
    description: "Actor does not hold the control lease",
  })
  @ApiNotFoundResponse({ description: "Browser session not found" })
  executeCommand(
    @CurrentUser() user: AuthenticatedUser,
    @Param("id", new ParseUUIDPipe({ version: "4" })) sessionId: string,
    @Body(new ZodValidationPipe(ExecuteBrowserCommandRequestSchema))
    body: ExecuteBrowserCommandRequest,
  ): Promise<BrowserCommandResult> {
    return this.sessionManager.executeCommand(user.id, sessionId, body);
  }

  @Post("browser-sessions/:id/control/acquire")
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: "Transfer browser control lease to the user" })
  @ApiParam({ name: "id", format: "uuid" })
  @ApiOkResponse({
    schema: zodToOpenApiSchema(BrowserControlTransferResponseSchema),
  })
  @ApiNotFoundResponse({ description: "Browser session not found" })
  acquireControl(
    @CurrentUser() user: AuthenticatedUser,
    @Param("id", new ParseUUIDPipe({ version: "4" })) sessionId: string,
  ): Promise<BrowserControlTransferResponse> {
    return this.sessionManager.acquireControl(user.id, sessionId);
  }

  @Post("browser-sessions/:id/control/release")
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: "Release browser control lease back to the agent" })
  @ApiParam({ name: "id", format: "uuid" })
  @ApiOkResponse({
    schema: zodToOpenApiSchema(BrowserControlTransferResponseSchema),
  })
  @ApiNotFoundResponse({ description: "Browser session not found" })
  releaseControl(
    @CurrentUser() user: AuthenticatedUser,
    @Param("id", new ParseUUIDPipe({ version: "4" })) sessionId: string,
  ): Promise<BrowserControlTransferResponse> {
    return this.sessionManager.releaseControl(user.id, sessionId);
  }

  @Post("browser-sessions/:id/backup-state")
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: "Encrypt and back up browser storageState to object storage",
  })
  @ApiParam({ name: "id", format: "uuid" })
  @ApiOkResponse({ schema: zodToOpenApiSchema(BackupStateResponseSchema) })
  @ApiNotFoundResponse({ description: "Browser session not found" })
  backupStorageState(
    @CurrentUser() user: AuthenticatedUser,
    @Param("id", new ParseUUIDPipe({ version: "4" })) sessionId: string,
  ): Promise<BackupStorageStateResponse> {
    return this.sessionManager.backupStorageState(user.id, sessionId);
  }

  @Post("browser-sessions/:id/close")
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: "Close a browser session" })
  @ApiParam({ name: "id", format: "uuid" })
  @ApiOkResponse({ schema: zodToOpenApiSchema(BrowserSessionSchema) })
  @ApiNotFoundResponse({ description: "Browser session not found" })
  closeSession(
    @CurrentUser() user: AuthenticatedUser,
    @Param("id", new ParseUUIDPipe({ version: "4" })) sessionId: string,
  ): Promise<BrowserSession> {
    return this.sessionManager.closeSession(user.id, sessionId);
  }

  @Get("browser-sessions/:id/artifacts")
  @ApiOperation({ summary: "List artifacts captured for a browser session" })
  @ApiParam({ name: "id", format: "uuid" })
  @ApiOkResponse({
    schema: zodToOpenApiSchema(z.array(BrowserArtifactSchema)),
  })
  @ApiNotFoundResponse({ description: "Browser session not found" })
  listArtifacts(
    @CurrentUser() user: AuthenticatedUser,
    @Param("id", new ParseUUIDPipe({ version: "4" })) sessionId: string,
  ): Promise<BrowserArtifact[]> {
    return this.artifactsService.listSessionArtifacts(user.id, sessionId);
  }

  @Get("browser-sessions/:id/artifacts/:artifactId/url")
  @ApiOperation({
    summary: "Generate a short-lived signed download URL for an artifact",
  })
  @ApiParam({ name: "id", format: "uuid" })
  @ApiParam({ name: "artifactId", format: "uuid" })
  @ApiQuery({ name: "expiresInSeconds", required: false, type: Number })
  @ApiOkResponse({
    schema: zodToOpenApiSchema(SignedArtifactUrlResponseSchema),
  })
  @ApiNotFoundResponse({ description: "Browser session or artifact not found" })
  getArtifactUrl(
    @CurrentUser() user: AuthenticatedUser,
    @Param("id", new ParseUUIDPipe({ version: "4" })) sessionId: string,
    @Param("artifactId", new ParseUUIDPipe({ version: "4" }))
    artifactId: string,
    @Query("expiresInSeconds") expiresInSeconds?: string,
  ): Promise<SignedArtifactUrlResponse> {
    return this.artifactsService.getSignedArtifactUrl(
      user.id,
      sessionId,
      artifactId,
      parseExpiresInSeconds(expiresInSeconds),
    );
  }
}
