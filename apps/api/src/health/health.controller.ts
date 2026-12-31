import type { HealthResponse } from "@buildup/shared";
import { Controller, Get } from "@nestjs/common";
import { ApiOkResponse, ApiOperation, ApiTags } from "@nestjs/swagger";

import { Public } from "../auth/decorators/public.decorator.js";
import { DbService } from "../db/db.service.js";
import { QueueService } from "../queue/queue.service.js";

@ApiTags("System")
@Controller("health")
export class HealthController {
  constructor(
    private readonly dbService: DbService,
    private readonly queueService: QueueService,
  ) {}

  @Public()
  @ApiOperation({
    summary: "Health check (including Postgres and Redis connectivity)",
  })
  @ApiOkResponse({
    description:
      "Returns ok when Postgres and Redis respond, degraded otherwise",
  })
  @Get()
  async getHealth(): Promise<HealthResponse> {
    const [dbOk, redisOk] = await Promise.all([
      this.dbService.ping(),
      this.queueService.ping(),
    ]);
    return {
      status: dbOk && redisOk ? "ok" : "degraded",
      service: "buildup-api",
      timestamp: new Date().toISOString(),
      uptimeSeconds: Math.floor(process.uptime()),
    };
  }
}
