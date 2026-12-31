import type { Server } from "node:http";
import os from "node:os";
import { loadBrowserWorkerConfig } from "./config/env.js";
import { BrowserSessionManager } from "./runtime/browser-session-manager.js";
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

async function postInternalApi(
  url: string,
  secret: string,
  payload: unknown,
): Promise<boolean> {
  try {
    const response = await fetch(url, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-worker-secret": secret,
      },
      body: JSON.stringify(payload),
    });
    if (!response.ok) {
      console.warn(
        `[browser-worker] API call failed (${response.status}): ${url}`,
      );
      return false;
    }
    return true;
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    console.warn(`[browser-worker] API request error (${url}): ${message}`);
    return false;
  }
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

  let heartbeatTimer: NodeJS.Timeout | null = null;
  let shuttingDown = false;

  const sendHeartbeat = async (
    status: "online" | "draining" | "offline",
  ): Promise<void> => {
    if (!config.apiInternalUrl) {
      return;
    }
    const heartbeatUrl = `${config.apiInternalUrl}/internal/browser-workers/${encodeURIComponent(config.workerId)}/heartbeat`;
    await postInternalApi(heartbeatUrl, config.internalWorkerSecret, {
      status,
      activeSessions: sessionManager.activeSessions,
    });
  };

  if (config.apiInternalUrl) {
    const registerUrl = `${config.apiInternalUrl}/internal/browser-workers/register`;
    await postInternalApi(registerUrl, config.internalWorkerSecret, {
      id: config.workerId,
      hostname: os.hostname(),
      internalUrl: config.advertiseUrl,
      maxSessions: config.maxSessions,
      activeSessions: sessionManager.activeSessions,
    });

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
