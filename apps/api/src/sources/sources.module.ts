import { Module } from "@nestjs/common";

import { AuthModule } from "../auth/auth.module.js";
import { BrowserSessionsModule } from "../browser-sessions/browser-sessions.module.js";
import { InternalSourcesController } from "./internal-sources.controller.js";
import { SourcesController } from "./sources.controller.js";
import { SourcesService } from "./sources.service.js";

@Module({
  imports: [AuthModule, BrowserSessionsModule],
  controllers: [SourcesController, InternalSourcesController],
  providers: [SourcesService],
  exports: [SourcesService],
})
export class SourcesModule {}
