import type { HealthResponse } from "@buildup/shared";
import { Controller, Get } from "@nestjs/common";
import { ApiOkResponse, ApiOperation, ApiTags } from "@nestjs/swagger";

import { Public } from "../auth/decorators/public.decorator.js";
import { DbService } from "../db/db.service.js";

@ApiTags("System")
@Controller("health")
export class HealthController {
  constructor(private readonly dbService: DbService) {}

  @Public()
  @ApiOperation({ summary: "Health check (including Postgres connectivity)" })
  @ApiOkResponse({
    description: "Returns ok when Postgres responds, degraded otherwise",
  })
  @Get()
  async getHealth(): Promise<HealthResponse> {
    const dbHealthy = await this.dbService.ping();
    return {
      status: dbHealthy ? "ok" : "degraded",
      service: "buildup-api",
      timestamp: new Date().toISOString(),
      uptimeSeconds: Math.floor(process.uptime()),
    };
  }
}
