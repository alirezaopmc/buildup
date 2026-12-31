import { randomUUID } from "node:crypto";
import http, {
  type IncomingMessage,
  type Server,
  type ServerResponse,
} from "node:http";
import {
  type BrowserCommand,
  type BrowserCommandResult,
  BrowserCommandResultSchema,
  type BrowserControlOwner,
  BrowserControlOwnerSchema,
  browserLeaseChannel,
  type ViewerClientMessage,
  ViewerClientMessageSchema,
} from "@buildup/shared";
import { Redis } from "ioredis";
import { type RawData, WebSocket, WebSocketServer } from "ws";
import { z } from "zod";
import {
  ViewerTicketError,
  verifyViewerTicket,
} from "../auth/ticket-verifier.js";
import type { BrowserGatewayConfig } from "../config/env.js";
import { WebSocketMediaTransport } from "../transport/media-transport.js";

const MAX_WS_PAYLOAD_BYTES = 64 * 1024;
const MAX_WS_BUFFERED_BYTES = 2 * 1024 * 1024;
const TARGET_FETCH_TIMEOUT_MS = 10_000;
const COMMAND_FETCH_TIMEOUT_MS = 20_000;

const GatewayTargetSchema = z.object({
  sessionId: z.string().uuid(),
  userId: z.string().uuid(),
  workerInternalUrl: z.string().url(),
  controlOwner: BrowserControlOwnerSchema,
  leaseVersion: z.number().int().positive(),
  currentUrl: z.string().nullable().optional().default(null),
  pageTitle: z.string().nullable().optional().default(null),
});

type GatewayTarget = z.infer<typeof GatewayTargetSchema>;

const LeaseUpdateEventSchema = z.object({
  sessionId: z.string().uuid().optional(),
  controlOwner: BrowserControlOwnerSchema,
  leaseVersion: z.number().int().positive(),
});

type InputClientMessage = Extract<
  ViewerClientMessage,
  {
    type:
      | "mouse_click"
      | "mouse_scroll"
      | "key_type"
      | "key_press"
      | "navigate";
  }
>;

export interface GatewayServerHandle {
  server: Server;
  wss: WebSocketServer;
  start(): Promise<void>;
  stop(): Promise<void>;
}

function sendJson(
  res: ServerResponse,
  statusCode: number,
  payload: unknown,
): void {
  const body = JSON.stringify(payload);
  res.writeHead(statusCode, {
    "content-type": "application/json; charset=utf-8",
    "content-length": Buffer.byteLength(body, "utf8"),
  });
  res.end(body);
}

function rawDataToString(data: RawData): string {
  if (Buffer.isBuffer(data)) {
    return data.toString("utf8");
  }
  if (Array.isArray(data)) {
    return Buffer.concat(data).toString("utf8");
  }
  return Buffer.from(data).toString("utf8");
}

function stripTrailingSlashes(value: string): string {
  return value.replace(/\/+$/, "");
}

function mapInputToBrowserCommand(
  sessionId: string,
  leaseVersion: number,
  msg: InputClientMessage,
): BrowserCommand {
  const base = {
    sessionId,
    commandId: `gw-${randomUUID()}`,
    actor: "user" as const,
    leaseVersion,
  };

  switch (msg.type) {
    case "mouse_click":
      return {
        ...base,
        action: "click",
        payload: { x: msg.x, y: msg.y, button: msg.button },
      };
    case "mouse_scroll":
      return {
        ...base,
        action: "scroll",
        payload: { deltaX: msg.deltaX, deltaY: msg.deltaY },
      };
    case "key_type":
      return {
        ...base,
        action: "type",
        payload: { text: msg.text },
      };
    case "key_press":
      return {
        ...base,
        action: "press",
        payload: { key: msg.key },
      };
    case "navigate":
      return {
        ...base,
        action: "navigate",
        payload: { url: msg.url },
      };
  }
}

async function fetchGatewayTarget(
  config: BrowserGatewayConfig,
  sessionId: string,
): Promise<GatewayTarget | null> {
  const url = `${config.apiInternalUrl}/internal/browser-sessions/${encodeURIComponent(sessionId)}/gateway-target`;
  try {
    const response = await fetch(url, {
      method: "GET",
      headers: {
        "x-worker-secret": config.internalWorkerSecret,
      },
      signal: AbortSignal.timeout(TARGET_FETCH_TIMEOUT_MS),
    });
    if (!response.ok) {
      return null;
    }
    const body = await response.json();
    const parsed = GatewayTargetSchema.safeParse(body);
    if (!parsed.success) {
      return null;
    }
    return {
      ...parsed.data,
      workerInternalUrl: stripTrailingSlashes(parsed.data.workerInternalUrl),
    };
  } catch {
    return null;
  }
}

async function sendWorkerCommand(
  workerInternalUrl: string,
  internalWorkerSecret: string,
  command: BrowserCommand,
): Promise<BrowserCommandResult> {
  const url = `${workerInternalUrl}/internal/sessions/${encodeURIComponent(command.sessionId)}/commands`;
  const response = await fetch(url, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "x-worker-secret": internalWorkerSecret,
    },
    body: JSON.stringify(command),
    signal: AbortSignal.timeout(COMMAND_FETCH_TIMEOUT_MS),
  });

  if (!response.ok) {
    let errorMessage = `Worker returned HTTP ${response.status}`;
    try {
      const errorBody = (await response.json()) as { error?: unknown };
      if (typeof errorBody.error === "string" && errorBody.error.length > 0) {
        errorMessage = errorBody.error;
      }
    } catch {
      // Ignore non-JSON error responses
    }
    return {
      commandId: command.commandId,
      sessionId: command.sessionId,
      status: "failed",
      error: errorMessage,
    };
  }

  const body = await response.json();
  const parsed = BrowserCommandResultSchema.safeParse(body);
  if (!parsed.success) {
    return {
      commandId: command.commandId,
      sessionId: command.sessionId,
      status: "failed",
      error: "Invalid response from browser worker",
    };
  }
  return parsed.data;
}

function listenServer(
  server: Server,
  host: string,
  port: number,
): Promise<void> {
  return new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(port, host, () => {
      server.off("error", reject);
      resolve();
    });
  });
}

function closeHttpServer(server: Server): Promise<void> {
  return new Promise((resolve) => {
    server.close(() => resolve());
  });
}

function closeWebSocketServer(wss: WebSocketServer): Promise<void> {
  return new Promise((resolve) => {
    wss.close(() => resolve());
  });
}

export function createGatewayServer(
  config: BrowserGatewayConfig,
): GatewayServerHandle {
  const activeCleanups = new Set<() => void>();
  let authenticatedViewers = 0;

  const server = http.createServer((req, res) => {
    const method = req.method ?? "GET";
    const url = new URL(req.url ?? "/", "http://127.0.0.1");
    if (method === "GET" && url.pathname === "/health") {
      sendJson(res, 200, {
        status: "ok",
        mode: "websocket",
        activeViewers: authenticatedViewers,
      });
      return;
    }
    sendJson(res, 404, { error: "Not found" });
  });

  const wss = new WebSocketServer({
    server,
    path: "/ws",
    maxPayload: MAX_WS_PAYLOAD_BYTES,
  });

  const handleConnection = async (
    ws: WebSocket,
    req: IncomingMessage,
  ): Promise<void> => {
    const transport = new WebSocketMediaTransport(ws);
    let cleanedUp = false;
    let isAuthenticated = false;
    let frameTimer: NodeJS.Timeout | null = null;
    let redisSub: Redis | null = null;
    let leaseChannel: string | null = null;
    let inFlightFrame = false;
    let pendingFrameRefresh = false;

    const cleanup = (): void => {
      if (cleanedUp) {
        return;
      }
      cleanedUp = true;
      activeCleanups.delete(cleanup);
      if (isAuthenticated) {
        authenticatedViewers = Math.max(0, authenticatedViewers - 1);
      }

      if (frameTimer) {
        clearInterval(frameTimer);
        frameTimer = null;
      }

      if (redisSub) {
        const sub = redisSub;
        redisSub = null;
        const channel = leaseChannel;
        leaseChannel = null;
        if (channel) {
          void sub
            .unsubscribe(channel)
            .catch(() => undefined)
            .finally(() => {
              sub.disconnect();
            });
        } else {
          sub.disconnect();
        }
      }
    };

    activeCleanups.add(cleanup);
    ws.once("close", cleanup);
    ws.once("error", (err) => {
      console.warn(`[browser-gateway] websocket error: ${err.message}`);
      cleanup();
    });

    const closeWith = (code: number, reason: string): void => {
      cleanup();
      transport.close(code, reason);
    };

    let url: URL;
    try {
      url = new URL(req.url ?? "/", "http://127.0.0.1");
    } catch {
      closeWith(4401, "Invalid connection URL");
      return;
    }

    const sessionId = url.searchParams.get("sessionId")?.trim() ?? "";
    const ticket = url.searchParams.get("ticket")?.trim() ?? "";
    if (!sessionId || !ticket) {
      closeWith(4401, "Missing sessionId or ticket");
      return;
    }

    let claims: { userId: string; sessionId: string };
    try {
      claims = await verifyViewerTicket(
        ticket,
        sessionId,
        config.viewerTicketSecret,
      );
    } catch (error) {
      if (error instanceof ViewerTicketError) {
        if (error.code === "SESSION_MISMATCH") {
          closeWith(4403, "Ticket session mismatch");
        } else {
          closeWith(4401, "Invalid viewer ticket");
        }
        return;
      }
      closeWith(4401, "Invalid viewer ticket");
      return;
    }

    if (cleanedUp || ws.readyState !== WebSocket.OPEN) {
      cleanup();
      return;
    }

    const target = await fetchGatewayTarget(config, sessionId);
    if (!target) {
      closeWith(4404, "Browser session not found");
      return;
    }

    if (target.userId !== claims.userId) {
      closeWith(4403, "Forbidden session access");
      return;
    }

    if (cleanedUp || ws.readyState !== WebSocket.OPEN) {
      cleanup();
      return;
    }

    let currentControlOwner: BrowserControlOwner = target.controlOwner;
    let currentLeaseVersion = target.leaseVersion;
    let currentUrl: string | null = target.currentUrl;
    let pageTitle: string | null = target.pageTitle;

    const captureAndSendFrame = async (force = false): Promise<void> => {
      if (cleanedUp || !transport.isOpen) {
        return;
      }
      if (!force && transport.bufferedAmount > MAX_WS_BUFFERED_BYTES) {
        return;
      }
      if (inFlightFrame) {
        if (force) {
          pendingFrameRefresh = true;
        }
        return;
      }

      inFlightFrame = true;
      try {
        const command: BrowserCommand = {
          sessionId,
          commandId: `frame-${randomUUID()}`,
          actor: "system",
          action: "screenshot",
          payload: { format: "jpeg", quality: 60 },
          leaseVersion: currentLeaseVersion,
        };
        const res = await sendWorkerCommand(
          target.workerInternalUrl,
          config.internalWorkerSecret,
          command,
        );

        if (cleanedUp || !transport.isOpen) {
          return;
        }

        if (res.currentUrl !== undefined) {
          currentUrl = res.currentUrl;
        }
        if (res.pageTitle !== undefined) {
          pageTitle = res.pageTitle;
        }

        if (
          res.status === "completed" &&
          typeof res.screenshotBase64 === "string" &&
          res.screenshotBase64.length > 0
        ) {
          const resultObj = res.result;
          const mimeType =
            typeof resultObj?.mimeType === "string" &&
            resultObj.mimeType.length > 0
              ? resultObj.mimeType
              : "image/jpeg";
          const width =
            typeof resultObj?.width === "number" &&
            Number.isInteger(resultObj.width) &&
            resultObj.width > 0
              ? resultObj.width
              : undefined;
          const height =
            typeof resultObj?.height === "number" &&
            Number.isInteger(resultObj.height) &&
            resultObj.height > 0
              ? resultObj.height
              : undefined;

          transport.send({
            type: "frame",
            sessionId,
            mimeType,
            data: res.screenshotBase64,
            ...(width !== undefined ? { width } : {}),
            ...(height !== undefined ? { height } : {}),
            currentUrl,
            pageTitle,
            controlOwner: currentControlOwner,
            leaseVersion: currentLeaseVersion,
            timestamp: new Date().toISOString(),
          });
        }
      } catch (error) {
        if (!cleanedUp) {
          const message =
            error instanceof Error ? error.message : String(error);
          console.warn(
            `[browser-gateway] frame capture error (session=${sessionId}): ${message}`,
          );
        }
      } finally {
        inFlightFrame = false;
        if (pendingFrameRefresh && !cleanedUp && transport.isOpen) {
          pendingFrameRefresh = false;
          void captureAndSendFrame(true);
        }
      }
    };

    const channel = browserLeaseChannel(sessionId);
    leaseChannel = channel;
    const sub = new Redis(config.redisUrl, {
      lazyConnect: false,
      maxRetriesPerRequest: null,
    });
    redisSub = sub;

    sub.on("error", (err) => {
      if (!cleanedUp) {
        console.warn(
          `[browser-gateway] redis subscriber error (session=${sessionId}): ${err.message}`,
        );
      }
    });

    sub.on("message", (msgChannel, rawMessage) => {
      if (cleanedUp || msgChannel !== channel) {
        return;
      }
      try {
        const json: unknown = JSON.parse(rawMessage);
        const parsed = LeaseUpdateEventSchema.safeParse(json);
        if (!parsed.success) {
          return;
        }
        const event = parsed.data;
        if (event.sessionId && event.sessionId !== sessionId) {
          return;
        }
        if (event.leaseVersion < currentLeaseVersion) {
          return;
        }
        if (
          event.leaseVersion === currentLeaseVersion &&
          event.controlOwner === currentControlOwner
        ) {
          return;
        }
        currentControlOwner = event.controlOwner;
        currentLeaseVersion = event.leaseVersion;
        transport.send({
          type: "lease_updated",
          sessionId,
          controlOwner: currentControlOwner,
          leaseVersion: currentLeaseVersion,
        });
      } catch {
        // Ignore malformed lease pub/sub messages
      }
    });

    try {
      await sub.subscribe(channel);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      console.warn(
        `[browser-gateway] failed to subscribe to lease channel (session=${sessionId}): ${message}`,
      );
      closeWith(4500, "Failed to subscribe to lease updates");
      return;
    }

    if (cleanedUp || ws.readyState !== WebSocket.OPEN) {
      cleanup();
      return;
    }

    ws.on("message", (rawData) => {
      void (async () => {
        if (cleanedUp || !transport.isOpen) {
          return;
        }

        let json: unknown;
        try {
          json = JSON.parse(rawDataToString(rawData));
        } catch {
          transport.send({
            type: "error",
            code: "INVALID_JSON",
            message: "Message must be valid JSON",
          });
          return;
        }

        const parsed = ViewerClientMessageSchema.safeParse(json);
        if (!parsed.success) {
          transport.send({
            type: "error",
            code: "INVALID_MESSAGE",
            message: parsed.error.issues
              .map(
                (issue) =>
                  `${issue.path.join(".") || "message"}: ${issue.message}`,
              )
              .join("; "),
          });
          return;
        }

        const msg = parsed.data;
        if (msg.type === "ping") {
          transport.send({ type: "pong" });
          return;
        }

        if (msg.type === "request_frame") {
          void captureAndSendFrame(true);
          return;
        }

        if (currentControlOwner !== "user") {
          transport.send({
            type: "input_ack",
            action: msg.type,
            ok: false,
            leaseVersion: currentLeaseVersion,
            error: "User does not hold control lease",
          });
          return;
        }

        if (msg.leaseVersion !== currentLeaseVersion) {
          transport.send({
            type: "input_ack",
            action: msg.type,
            ok: false,
            leaseVersion: currentLeaseVersion,
            error: "Stale leaseVersion",
          });
          return;
        }

        const command = mapInputToBrowserCommand(
          sessionId,
          currentLeaseVersion,
          msg,
        );

        try {
          const res = await sendWorkerCommand(
            target.workerInternalUrl,
            config.internalWorkerSecret,
            command,
          );
          if (cleanedUp || !transport.isOpen) {
            return;
          }
          if (res.currentUrl !== undefined) {
            currentUrl = res.currentUrl;
          }
          if (res.pageTitle !== undefined) {
            pageTitle = res.pageTitle;
          }
          transport.send({
            type: "input_ack",
            action: msg.type,
            ok: res.status === "completed",
            leaseVersion: currentLeaseVersion,
            ...(res.status !== "completed" && res.error
              ? { error: res.error }
              : {}),
          });
          void captureAndSendFrame(true);
        } catch (error) {
          if (cleanedUp || !transport.isOpen) {
            return;
          }
          const message =
            error instanceof Error ? error.message : "Failed to forward input";
          transport.send({
            type: "input_ack",
            action: msg.type,
            ok: false,
            leaseVersion: currentLeaseVersion,
            error: message,
          });
        }
      })();
    });

    isAuthenticated = true;
    authenticatedViewers += 1;

    transport.send({
      type: "connected",
      sessionId,
      transport: transport.mode,
      controlOwner: currentControlOwner,
      leaseVersion: currentLeaseVersion,
      currentUrl,
      pageTitle,
    });

    void captureAndSendFrame(true);

    frameTimer = setInterval(() => {
      void captureAndSendFrame(false);
    }, config.frameIntervalMs);
    frameTimer.unref();
  };

  wss.on("connection", (ws, req) => {
    void handleConnection(ws, req).catch((error) => {
      const message = error instanceof Error ? error.message : String(error);
      console.error(`[browser-gateway] connection handler error: ${message}`);
      try {
        ws.close(1011, "Internal gateway error");
      } catch {
        // Ignore close errors
      }
    });
  });

  return {
    server,
    wss,
    async start(): Promise<void> {
      await listenServer(server, config.host, config.port);
    },
    async stop(): Promise<void> {
      for (const cleanup of Array.from(activeCleanups)) {
        cleanup();
      }
      for (const client of wss.clients) {
        try {
          client.close(1001, "Gateway shutting down");
        } catch {
          // Ignore close errors
        }
      }
      await closeWebSocketServer(wss);
      await closeHttpServer(server);
    },
  };
}
