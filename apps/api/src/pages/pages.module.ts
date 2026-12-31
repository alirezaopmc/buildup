import { Module } from "@nestjs/common";

import { AuthModule } from "../auth/auth.module.js";
import { SourcesModule } from "../sources/sources.module.js";
import { InternalPagesController } from "./internal-pages.controller.js";
import { PagesController } from "./pages.controller.js";
import { PagesService } from "./pages.service.js";

@Module({
  imports: [AuthModule, SourcesModule],
  controllers: [PagesController, InternalPagesController],
  providers: [PagesService],
  exports: [PagesService],
})
export class PagesModule {}
