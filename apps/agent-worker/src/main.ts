import { loadAgentWorkerConfig } from "./config/env.js";
import { AgentWorkerService } from "./worker/agent-worker.service.js";

async function bootstrap(): Promise<void> {
  const config = loadAgentWorkerConfig();
  const service = new AgentWorkerService(config);

  const shutdown = async (signal: string) => {
    console.log(`[agent-worker] received ${signal}, draining...`);
    await service.stop();
    process.exit(0);
  };

  process.on("SIGINT", () => {
    void shutdown("SIGINT");
  });
  process.on("SIGTERM", () => {
    void shutdown("SIGTERM");
  });

  await service.start();
}

void bootstrap();
