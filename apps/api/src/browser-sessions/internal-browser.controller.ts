import {
  type BrowserCommandResult,
  BrowserCommandResultSchema,
  BrowserControlOwnerSchema,
  type BrowserSession,
  BrowserSessionSchema,
  BrowserSessionStatusSchema,
  type BrowserWorker,
  BrowserWorkerSchema,
  CreateBrowserSessionRequestSchema,
  ExecuteBrowserCommandRequestSchema,
  type WorkerHeartbeatRequest,
  WorkerHeartbeatRequestSchema,
  type WorkerRegisterRequest,
  WorkerRegisterRequestSchema,
} from "@buildup/shared";
import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Post,
  UseGuards,
} from "@nestjs/common";
import {
  ApiBody,
  ApiCreatedResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiParam,
  ApiServiceUnavailableResponse,
  ApiTags,
  ApiUnauthorizedResponse,
} from "@nestjs/swagger";
import { z } from "zod";

import { Public } from "../auth/decorators/public.decorator.js";
import { InternalWorkerGuard } from "../common/guards/internal-worker.guard.js";
import { ZodValidationPipe } from "../common/pipes/zod-validation.pipe.js";
import { zodToOpenApiSchema } from "../docs/openapi.js";
import {
  type GatewayTargetResponse,
  type ReconcileWorkersResponse,
  SessionManagerService,
} from "./session-manager.service.js";

const GatewayTargetResponseSchema = z.object({
  sessionId: z.string().uuid(),
  userId: z.string().uuid(),
  workerId: z.string().min(1),
  workerInternalUrl: z.string().min(1),
  status: BrowserSessionStatusSchema,
  controlOwner: BrowserControlOwnerSchema,
  leaseVersion: z.number().int().positive(),
  currentUrl: z.string().nullable(),
  pageTitle: z.string().nullable(),
});

const ReconcileWorkersResponseSchema = z.object({
  offlineWorkers: z.array(z.string()),
  recoveredSessions: z.array(z.string().uuid()),
  erroredSessions: z.array(z.string().uuid()),
});

const InternalCreateBrowserSessionRequestSchema =
  CreateBrowserSessionRequestSchema.extend({
    userId: z.string().uuid(),
    conversationId: z.string().uuid(),
  });
type InternalCreateBrowserSessionRequest = z.infer<
  typeof InternalCreateBrowserSessionRequestSchema
>;

const InternalExecuteBrowserCommandRequestSchema =
  ExecuteBrowserCommandRequestSchema.extend({
    userId: z.string().uuid(),
  });
type InternalExecuteBrowserCommandRequest = z.infer<
  typeof InternalExecuteBrowserCommandRequestSchema
>;

@ApiTags("Internal")
@Public()
@UseGuards(InternalWorkerGuard)
@Controller("internal")
export class InternalBrowserController {
  constructor(private readonly sessionManager: SessionManagerService) {}

  @Post("browser-workers/register")
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: "Register or refresh a browser worker node" })
  @ApiBody({ schema: zodToOpenApiSchema(WorkerRegisterRequestSchema) })
  @ApiOkResponse({ schema: zodToOpenApiSchema(BrowserWorkerSchema) })
  @ApiUnauthorizedResponse({ description: "Invalid or missing worker secret" })
  registerWorker(
    @Body(new ZodValidationPipe(WorkerRegisterRequestSchema))
    body: WorkerRegisterRequest,
  ): Promise<BrowserWorker> {
    return this.sessionManager.registerWorker(body);
  }

  @Post("browser-workers/:workerId/heartbeat")
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: "Record a heartbeat for a browser worker" })
  @ApiParam({ name: "workerId", type: String })
  @ApiBody({ schema: zodToOpenApiSchema(WorkerHeartbeatRequestSchema) })
  @ApiOkResponse({ schema: zodToOpenApiSchema(BrowserWorkerSchema) })
  @ApiNotFoundResponse({ description: "Browser worker not found" })
  @ApiUnauthorizedResponse({ description: "Invalid or missing worker secret" })
  heartbeatWorker(
    @Param("workerId") workerId: string,
    @Body(new ZodValidationPipe(WorkerHeartbeatRequestSchema))
    body: WorkerHeartbeatRequest,
  ): Promise<BrowserWorker> {
    return this.sessionManager.heartbeatWorker(workerId, body);
  }

  @Post("browser-workers/reconcile")
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary:
      "Mark stale workers offline and recover or fail their active sessions",
  })
  @ApiOkResponse({
    schema: zodToOpenApiSchema(ReconcileWorkersResponseSchema),
  })
  @ApiUnauthorizedResponse({ description: "Invalid or missing worker secret" })
  reconcileWorkers(): Promise<ReconcileWorkersResponse> {
    return this.sessionManager.reconcileStaleWorkers();
  }

  @Post("browser-sessions")
  @HttpCode(HttpStatus.CREATED)
  @ApiOperation({
    summary: "Create a managed browser session on behalf of an agent worker",
  })
  @ApiBody({
    schema: zodToOpenApiSchema(InternalCreateBrowserSessionRequestSchema),
  })
  @ApiCreatedResponse({ schema: zodToOpenApiSchema(BrowserSessionSchema) })
  @ApiUnauthorizedResponse({ description: "Invalid or missing worker secret" })
  createSession(
    @Body(new ZodValidationPipe(InternalCreateBrowserSessionRequestSchema))
    body: InternalCreateBrowserSessionRequest,
  ): Promise<BrowserSession> {
    const { userId, conversationId, ...dto } = body;
    return this.sessionManager.createSession(userId, conversationId, dto);
  }

  @Get("browser-sessions/:sessionId/gateway-target")
  @ApiOperation({
    summary:
      "Resolve browser worker target metadata for the internal browser gateway",
  })
  @ApiParam({ name: "sessionId", format: "uuid" })
  @ApiOkResponse({ schema: zodToOpenApiSchema(GatewayTargetResponseSchema) })
  @ApiNotFoundResponse({ description: "Browser session not found" })
  @ApiServiceUnavailableResponse({
    description: "Browser session has no assigned worker",
  })
  @ApiUnauthorizedResponse({ description: "Invalid or missing worker secret" })
  getGatewayTarget(
    @Param("sessionId", new ParseUUIDPipe({ version: "4" })) sessionId: string,
  ): Promise<GatewayTargetResponse> {
    return this.sessionManager.getGatewayTarget(sessionId);
  }

  @Post("browser-sessions/:sessionId/commands")
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: "Execute a browser command on behalf of an agent worker",
  })
  @ApiParam({ name: "sessionId", format: "uuid" })
  @ApiBody({
    schema: zodToOpenApiSchema(InternalExecuteBrowserCommandRequestSchema),
  })
  @ApiOkResponse({ schema: zodToOpenApiSchema(BrowserCommandResultSchema) })
  @ApiNotFoundResponse({ description: "Browser session not found" })
  @ApiUnauthorizedResponse({ description: "Invalid or missing worker secret" })
  executeCommand(
    @Param("sessionId", new ParseUUIDPipe({ version: "4" })) sessionId: string,
    @Body(new ZodValidationPipe(InternalExecuteBrowserCommandRequestSchema))
    body: InternalExecuteBrowserCommandRequest,
  ): Promise<BrowserCommandResult> {
    const { userId, ...dto } = body;
    return this.sessionManager.executeCommand(userId, sessionId, dto);
  }
}
