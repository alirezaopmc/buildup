import { Module } from "@nestjs/common";

import { ArtifactsModule } from "../artifacts/artifacts.module.js";
import { AuthModule } from "../auth/auth.module.js";
import { BrowserSessionsModule } from "../browser-sessions/browser-sessions.module.js";
import { InternalSourcesController } from "./internal-sources.controller.js";
import { SourceQueryService } from "./source-query.service.js";
import { SourcesController } from "./sources.controller.js";
import { SourcesService } from "./sources.service.js";

@Module({
  imports: [AuthModule, BrowserSessionsModule, ArtifactsModule],
  controllers: [SourcesController, InternalSourcesController],
  providers: [SourcesService, SourceQueryService],
  exports: [SourcesService, SourceQueryService],
})
export class SourcesModule {}
