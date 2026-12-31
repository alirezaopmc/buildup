import { Module } from "@nestjs/common";

import { AgentModule } from "./agent/agent.module.js";
import { AppController } from "./app.controller.js";
import { AppService } from "./app.service.js";
import { ArtifactsModule } from "./artifacts/artifacts.module.js";
import { AuthModule } from "./auth/auth.module.js";
import { BrowserSessionsModule } from "./browser-sessions/browser-sessions.module.js";
import { MetricsController } from "./common/observability/metrics.controller.js";
import { MetricsService } from "./common/observability/metrics.service.js";
import { ConfigModule } from "./config/config.module.js";
import { ConversationsModule } from "./conversations/conversations.module.js";
import { DbModule } from "./db/db.module.js";
import { EventsModule } from "./events/events.module.js";
import { HealthModule } from "./health/health.module.js";
import { InterruptsModule } from "./interrupts/interrupts.module.js";
import { LlmSettingsModule } from "./llm-settings/llm-settings.module.js";
import { MaintenanceModule } from "./maintenance/maintenance.module.js";
import { McpModule } from "./mcp/mcp.module.js";
import { OutboxModule } from "./outbox/outbox.module.js";
import { PagesModule } from "./pages/pages.module.js";
import { QueueModule } from "./queue/queue.module.js";
import { RunsModule } from "./runs/runs.module.js";
import { SourcesModule } from "./sources/sources.module.js";
import { StoreModule } from "./store/store.module.js";
import { ToolsModule } from "./tools/tools.module.js";

@Module({
  imports: [
    ConfigModule,
    DbModule,
    ArtifactsModule,
    QueueModule,
    OutboxModule,
    EventsModule,
    StoreModule,
    HealthModule,
    AuthModule,
    LlmSettingsModule,
    SourcesModule,
    ToolsModule,
    PagesModule,
    AgentModule,
    ConversationsModule,
    RunsModule,
    BrowserSessionsModule,
    InterruptsModule,
    McpModule,
    MaintenanceModule,
  ],
  controllers: [AppController, MetricsController],
  providers: [AppService, MetricsService],
})
export class AppModule {}
