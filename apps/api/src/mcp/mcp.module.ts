import { Module } from "@nestjs/common";

import { InternalMcpController } from "./internal-mcp.controller.js";
import { McpController } from "./mcp.controller.js";
import { McpService } from "./mcp.service.js";

@Module({
  controllers: [McpController, InternalMcpController],
  providers: [McpService],
  exports: [McpService],
})
export class McpModule {}
