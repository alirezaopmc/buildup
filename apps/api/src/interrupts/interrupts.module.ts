import { Module } from "@nestjs/common";

import { BrowserSessionsModule } from "../browser-sessions/browser-sessions.module.js";
import { RateLimitGuard } from "../common/guards/rate-limit.guard.js";
import { InterruptsController } from "./interrupts.controller.js";
import { InterruptsService } from "./interrupts.service.js";

@Module({
  imports: [BrowserSessionsModule],
  controllers: [InterruptsController],
  providers: [InterruptsService, RateLimitGuard],
  exports: [InterruptsService],
})
export class InterruptsModule {}
