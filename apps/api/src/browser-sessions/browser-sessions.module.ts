import { Module } from "@nestjs/common";

import { BrowserSessionsController } from "./browser-sessions.controller.js";
import { InternalBrowserController } from "./internal-browser.controller.js";
import { SessionManagerService } from "./session-manager.service.js";

@Module({
  controllers: [BrowserSessionsController, InternalBrowserController],
  providers: [SessionManagerService],
  exports: [SessionManagerService],
})
export class BrowserSessionsModule {}
