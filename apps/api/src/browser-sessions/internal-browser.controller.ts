import {
  type BrowserWorker,
  BrowserWorkerSchema,
  type WorkerHeartbeatRequest,
  WorkerHeartbeatRequestSchema,
  type WorkerRegisterRequest,
  WorkerRegisterRequestSchema,
} from "@buildup/shared";
import {
  Body,
  Controller,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  UseGuards,
} from "@nestjs/common";
import {
  ApiBody,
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
import {
  type ReconcileWorkersResponse,
  SessionManagerService,
} from "./session-manager.service.js";

const ReconcileWorkersResponseSchema = z.object({
  offlineWorkers: z.array(z.string()),
  recoveredSessions: z.array(z.string().uuid()),
  erroredSessions: z.array(z.string().uuid()),
});

@ApiTags("Internal")
@Public()
@UseGuards(InternalWorkerGuard)
@Controller("internal/browser-workers")
export class InternalBrowserController {
  constructor(private readonly sessionManager: SessionManagerService) {}

  @Post("register")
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

  @Post(":workerId/heartbeat")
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

  @Post("reconcile")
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
}
