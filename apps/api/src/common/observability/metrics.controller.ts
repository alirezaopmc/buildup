import { Controller, Get, Header, UseGuards } from "@nestjs/common";
import {
  ApiOkResponse,
  ApiOperation,
  ApiTags,
  ApiUnauthorizedResponse,
} from "@nestjs/swagger";
import { z } from "zod";

import { Public } from "../../auth/decorators/public.decorator.js";
import { zodToOpenApiSchema } from "../../docs/openapi.js";
import { InternalWorkerGuard } from "../guards/internal-worker.guard.js";
import {
  MetricsService,
  type ServiceMetricsSnapshot,
} from "./metrics.service.js";

const MetricsSnapshotSchema = z.object({
  uptimeSeconds: z.number().int().nonnegative(),
  postgresOk: z.boolean(),
  redisOk: z.boolean(),
  activeRuns: z.number().int().nonnegative(),
  activeBrowserSessions: z.number().int().nonnegative(),
  onlineBrowserWorkers: z.number().int().nonnegative(),
  pendingOutbox: z.number().int().nonnegative(),
  deadLetterOutbox: z.number().int().nonnegative(),
  pendingInterrupts: z.number().int().nonnegative(),
});

@ApiTags("Internal")
@Public()
@UseGuards(InternalWorkerGuard)
@Controller("internal")
export class MetricsController {
  constructor(private readonly metricsService: MetricsService) {}

  @Get("metrics")
  @Header("Cache-Control", "no-store")
  @ApiOperation({
    summary: "Return operational health and queue metrics for internal probes",
  })
  @ApiOkResponse({ schema: zodToOpenApiSchema(MetricsSnapshotSchema) })
  @ApiUnauthorizedResponse({ description: "Invalid or missing worker secret" })
  getMetrics(): Promise<ServiceMetricsSnapshot> {
    return this.metricsService.getMetrics();
  }
}
