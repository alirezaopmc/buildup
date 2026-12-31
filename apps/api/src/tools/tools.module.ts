import { Module } from "@nestjs/common";

import { SourcesModule } from "../sources/sources.module.js";
import { ToolRegistryService } from "./tool-registry.service.js";

@Module({
  imports: [SourcesModule],
  providers: [ToolRegistryService],
  exports: [ToolRegistryService],
})
export class ToolsModule {}
