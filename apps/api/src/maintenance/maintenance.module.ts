import {
  Controller,
  Header,
  HttpCode,
  HttpStatus,
  Module,
  Post,
  UseGuards,
} from "@nestjs/common";
import {
  ApiOkResponse,
  ApiOperation,
  ApiTags,
  ApiUnauthorizedResponse,
} from "@nestjs/swagger";
import { z } from "zod";

import { Public } from "../auth/decorators/public.decorator.js";
import { BrowserSessionsModule } from "../browser-sessions/browser-sessions.module.js";
import { InternalWorkerGuard } from "../common/guards/internal-worker.guard.js";
import { zodToOpenApiSchema } from "../docs/openapi.js";
import {
  MaintenanceService,
  type MaintenanceSweepResult,
} from "./maintenance.service.js";

const MaintenanceSweepResultSchema = z.object({
  workers: z.object({
    offlineWorkers: z.array(z.string()),
    recoveredSessions: z.array(z.string()),
    erroredSessions: z.array(z.string()),
  }),
  closedExpiredBrowserSessions: z.number().int().nonnegative(),
  expiredInterrupts: z.number().int().nonnegative(),
  failedAbandonedRuns: z.number().int().nonnegative(),
});

@ApiTags("Internal")
@Public()
@UseGuards(InternalWorkerGuard)
@Controller("internal/maintenance")
class MaintenanceController {
  constructor(private readonly maintenanceService: MaintenanceService) {}

  @Post("sweep")
  @HttpCode(HttpStatus.OK)
  @Header("Cache-Control", "no-store")
  @ApiOperation({
    summary:
      "Trigger a maintenance sweep for stale workers, expired sessions, interrupts, and abandoned runs",
  })
  @ApiOkResponse({ schema: zodToOpenApiSchema(MaintenanceSweepResultSchema) })
  @ApiUnauthorizedResponse({ description: "Invalid or missing worker secret" })
  runSweep(): Promise<MaintenanceSweepResult> {
    return this.maintenanceService.runSweep();
  }
}

@Module({
  imports: [BrowserSessionsModule],
  controllers: [MaintenanceController],
  providers: [MaintenanceService],
  exports: [MaintenanceService],
})
export class MaintenanceModule {}
