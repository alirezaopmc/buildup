import { Module } from "@nestjs/common";

import { AgentModule } from "./agent/agent.module.js";
import { AppController } from "./app.controller.js";
import { AppService } from "./app.service.js";
import { AuthModule } from "./auth/auth.module.js";
import { ConfigModule } from "./config/config.module.js";
import { DbModule } from "./db/db.module.js";
import { HealthModule } from "./health/health.module.js";
import { PagesModule } from "./pages/pages.module.js";
import { SourcesModule } from "./sources/sources.module.js";
import { StoreModule } from "./store/store.module.js";

@Module({
  imports: [
    ConfigModule,
    DbModule,
    StoreModule,
    HealthModule,
    AuthModule,
    SourcesModule,
    PagesModule,
    AgentModule,
  ],
  controllers: [AppController],
  providers: [AppService],
})
export class AppModule {}
