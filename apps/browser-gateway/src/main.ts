import { loadBrowserGatewayConfig } from "./config/env.js";
import { createGatewayServer } from "./server/gateway-server.js";

async function main(): Promise<void> {
  const config = loadBrowserGatewayConfig();
  const gateway = createGatewayServer(config);

  await gateway.start();

  const urlHost =
    config.host.includes(":") && !config.host.startsWith("[")
      ? `[${config.host}]`
      : config.host;
  console.log(
    `[browser-gateway] started url=ws://${urlHost}:${config.port}/ws`,
  );

  let shuttingDown = false;
  const shutdown = async (signal: NodeJS.Signals): Promise<void> => {
    if (shuttingDown) {
      return;
    }
    shuttingDown = true;
    console.log(`[browser-gateway] received ${signal}, shutting down...`);
    await gateway.stop();
    console.log("[browser-gateway] stopped");
    process.exit(0);
  };

  process.on("SIGINT", () => {
    void shutdown("SIGINT");
  });
  process.on("SIGTERM", () => {
    void shutdown("SIGTERM");
  });
}

main().catch((error) => {
  const message =
    error instanceof Error ? (error.stack ?? error.message) : String(error);
  console.error(`[browser-gateway] fatal error: ${message}`);
  process.exit(1);
});
