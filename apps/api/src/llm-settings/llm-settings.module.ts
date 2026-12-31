import { Global, Module } from "@nestjs/common";

import { RateLimitGuard } from "../common/guards/rate-limit.guard.js";
import { LlmSettingsController } from "./llm-settings.controller.js";
import { LlmSettingsService } from "./llm-settings.service.js";

@Global()
@Module({
  controllers: [LlmSettingsController],
  providers: [LlmSettingsService, RateLimitGuard],
  exports: [LlmSettingsService],
})
export class LlmSettingsModule {}
