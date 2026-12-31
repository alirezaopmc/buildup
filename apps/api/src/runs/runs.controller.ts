import {
  type AgentRunDetail,
  AgentRunDetailSchema,
  toAgUiEnvelope,
} from "@buildup/shared";
import {
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
  Req,
  Res,
} from "@nestjs/common";
import {
  ApiBearerAuth,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiParam,
  ApiQuery,
  ApiTags,
} from "@nestjs/swagger";
import type { Request, Response } from "express";

import type { AuthenticatedUser } from "../auth/auth.types.js";
import { CurrentUser } from "../auth/decorators/current-user.decorator.js";
import { zodToOpenApiSchema } from "../docs/openapi.js";
import { EventsService } from "../events/events.service.js";
import { RunsService } from "./runs.service.js";

function parseAfterSequence(
  req: Request,
  afterSequenceQuery: string | undefined,
): number {
  const lastEventId = req.headers["last-event-id"];
  const rawHeader = Array.isArray(lastEventId) ? lastEventId[0] : lastEventId;
  const candidate = afterSequenceQuery ?? rawHeader;
  if (!candidate) {
    return 0;
  }
  const parsed = Number.parseInt(candidate.trim(), 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : 0;
}

@ApiTags("Runs")
@ApiBearerAuth("bearer")
@Controller("runs")
export class RunsController {
  constructor(
    private readonly runsService: RunsService,
    private readonly eventsService: EventsService,
  ) {}

  @Get(":id")
  @ApiOperation({ summary: "Get run status and redacted tool executions" })
  @ApiParam({ name: "id", format: "uuid" })
  @ApiOkResponse({ schema: zodToOpenApiSchema(AgentRunDetailSchema) })
  @ApiNotFoundResponse({ description: "Run not found" })
  getRun(
    @CurrentUser() user: AuthenticatedUser,
    @Param("id", new ParseUUIDPipe({ version: "4" })) id: string,
  ): Promise<AgentRunDetail> {
    return this.runsService.getRunDetail(user.id, id);
  }

  @Post(":id/cancel")
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: "Request cooperative cancellation of an agent run" })
  @ApiParam({ name: "id", format: "uuid" })
  @ApiNotFoundResponse({ description: "Run not found" })
  cancelRun(
    @CurrentUser() user: AuthenticatedUser,
    @Param("id", new ParseUUIDPipe({ version: "4" })) id: string,
  ) {
    return this.runsService.cancelRun(user.id, id);
  }

  @Get(":id/events")
  @ApiOperation({
    summary:
      "Stream AG-UI-compatible run events over SSE with durable replay support",
  })
  @ApiParam({ name: "id", format: "uuid" })
  @ApiQuery({
    name: "afterSequence",
    required: false,
    description:
      "Replay events with sequence greater than this value (also honors Last-Event-ID header)",
  })
  @ApiNotFoundResponse({ description: "Run not found" })
  async streamEvents(
    @CurrentUser() user: AuthenticatedUser,
    @Param("id", new ParseUUIDPipe({ version: "4" })) id: string,
    @Query("afterSequence") afterSequenceQuery: string | undefined,
    @Req() req: Request,
    @Res() res: Response,
  ): Promise<void> {
    await this.runsService.assertOwnedRun(user.id, id);
    const afterSequence = parseAfterSequence(req, afterSequenceQuery);

    res.setHeader("Content-Type", "text/event-stream; charset=utf-8");
    res.setHeader("Cache-Control", "no-cache, no-transform");
    res.setHeader("Connection", "keep-alive");
    res.setHeader("X-Accel-Buffering", "no");
    res.flushHeaders?.();

    const abortController = new AbortController();
    let keepalive: NodeJS.Timeout | null = null;
    let ended = false;

    const closeStream = () => {
      if (ended) {
        return;
      }
      ended = true;
      if (keepalive) {
        clearInterval(keepalive);
        keepalive = null;
      }
      abortController.abort();
      if (!res.writableEnded) {
        res.end();
      }
    };

    req.on("close", closeStream);
    keepalive = setInterval(() => {
      if (!ended && !res.writableEnded) {
        res.write(": keepalive\n\n");
      }
    }, 15_000);
    keepalive.unref?.();

    try {
      await this.eventsService.subscribeRunEvents(
        id,
        afterSequence,
        (event) => {
          if (ended || res.writableEnded) {
            return;
          }
          const envelope = toAgUiEnvelope(event);
          res.write(`id: ${event.sequence}\n`);
          res.write(`event: ${envelope.type}\n`);
          res.write(`data: ${JSON.stringify(envelope)}\n\n`);
        },
        closeStream,
        abortController.signal,
      );
    } catch {
      closeStream();
    }
  }
}
