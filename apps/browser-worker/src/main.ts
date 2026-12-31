import type { Server } from "node:http";
import os from "node:os";
import { loadBrowserWorkerConfig } from "./config/env.js";
import { BrowserSessionManager } from "./runtime/browser-session-manager.js";
import {
  WorkerRegistrationClient,
  type WorkerStatus,
} from "./runtime/worker-registration.js";
import { createWorkerHttpServer } from "./server/worker-http-server.js";

function listen(server: Server, host: string, port: number): Promise<void> {
  return new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(port, host, () => {
      server.off("error", reject);
      resolve();
    });
  });
}

function closeServer(server: Server): Promise<void> {
  return new Promise((resolve) => {
    server.close(() => resolve());
  });
}

async function main(): Promise<void> {
  const config = loadBrowserWorkerConfig();

  const sessionManager = new BrowserSessionManager({
    maxSessions: config.maxSessions,
    maxPagesPerSession: config.maxPagesPerSession,
    allowPrivateBrowserUrls: config.allowPrivateBrowserUrls,
  });

  await sessionManager.start();

  const server = createWorkerHttpServer({
    workerId: config.workerId,
    maxSessions: config.maxSessions,
    internalWorkerSecret: config.internalWorkerSecret,
    sessionManager,
  });

  await listen(server, config.host, config.port);
  console.log(
    `[browser-worker] started (${config.workerId}) url=${config.advertiseUrl}`,
  );

  const registrar = config.apiInternalUrl
    ? new WorkerRegistrationClient({
        apiInternalUrl: config.apiInternalUrl,
        internalWorkerSecret: config.internalWorkerSecret,
        workerId: config.workerId,
        hostname: os.hostname(),
        advertiseUrl: config.advertiseUrl,
        maxSessions: config.maxSessions,
        getActiveSessions: () => sessionManager.activeSessions,
      })
    : null;

  let heartbeatTimer: NodeJS.Timeout | null = null;
  let heartbeatInFlight = false;
  let shuttingDown = false;

  const sendHeartbeat = async (status: WorkerStatus): Promise<void> => {
    if (!registrar) {
      return;
    }
    if (status === "online") {
      if (heartbeatInFlight) {
        return;
      }
      heartbeatInFlight = true;
      try {
        await registrar.heartbeat("online");
      } finally {
        heartbeatInFlight = false;
      }
      return;
    }
    await registrar.heartbeat(status);
  };

  if (registrar) {
    await registrar.register();

    heartbeatTimer = setInterval(() => {
      if (!shuttingDown) {
        void sendHeartbeat("online");
      }
    }, config.heartbeatIntervalMs);
    heartbeatTimer.unref();
  }

  const shutdown = async (signal: NodeJS.Signals): Promise<void> => {
    if (shuttingDown) {
      return;
    }
    shuttingDown = true;
    console.log(`[browser-worker] received ${signal}, draining...`);

    if (heartbeatTimer) {
      clearInterval(heartbeatTimer);
      heartbeatTimer = null;
    }

    await sendHeartbeat("draining");
    await closeServer(server);
    await sessionManager.closeAll();
    await sendHeartbeat("offline");

    console.log(`[browser-worker] stopped (${config.workerId})`);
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
  console.error(`[browser-worker] fatal error: ${message}`);
  process.exit(1);
});
