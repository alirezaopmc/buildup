import { createHash, timingSafeEqual } from "node:crypto";
import http, {
  type IncomingMessage,
  type Server,
  type ServerResponse,
} from "node:http";
import { BrowserControlOwnerSchema } from "@buildup/shared";
import { z } from "zod";
import {
  type BrowserSessionManager,
  BrowserWorkerError,
} from "../runtime/browser-session-manager.js";

const MAX_REQUEST_BODY_BYTES = 5 * 1024 * 1024;
const MAX_SECRET_FILL_BODY_BYTES = 8192;

const CreateSessionBodySchema = z.object({
  sessionId: z.string().uuid(),
  userId: z.string().uuid(),
  conversationId: z.string().uuid(),
  controlOwner: BrowserControlOwnerSchema,
  leaseVersion: z.number().int().positive(),
  initialUrl: z.string().min(1).max(2048).optional(),
  storageState: z.unknown().optional(),
});

const UpdateLeaseBodySchema = z.object({
  controlOwner: BrowserControlOwnerSchema,
  leaseVersion: z.number().int().positive(),
});

const SecretFillBodySchema = z.object({
  encryptedPayload: z.string().min(1),
});

export interface WorkerHttpServerOptions {
  workerId: string;
  maxSessions: number;
  internalWorkerSecret: string;
  secretsEncryptionKey?: string;
  sessionManager: BrowserSessionManager;
}

function digestSecret(value: string): Buffer {
  return createHash("sha256").update(value, "utf8").digest();
}

function isSecretValid(
  headerValue: string | string[] | undefined,
  expectedDigest: Buffer,
): boolean {
  if (typeof headerValue !== "string" || headerValue.length === 0) {
    return false;
  }
  const actualDigest = digestSecret(headerValue);
  return timingSafeEqual(actualDigest, expectedDigest);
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

async function readJsonBody(
  req: IncomingMessage,
  maxBytes: number = MAX_REQUEST_BODY_BYTES,
): Promise<unknown> {
  const chunks: Buffer[] = [];
  let totalBytes = 0;

  for await (const chunk of req) {
    const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    totalBytes += buf.byteLength;
    if (totalBytes > maxBytes) {
      throw new BrowserWorkerError("Request body exceeds maximum size", 413);
    }
    chunks.push(buf);
  }

  if (chunks.length === 0) {
    return {};
  }

  const raw = Buffer.concat(chunks).toString("utf8").trim();
  if (!raw) {
    return {};
  }

  try {
    return JSON.parse(raw);
  } catch {
    throw new BrowserWorkerError("Invalid JSON request body", 400);
  }
}

function decodeSegment(segment: string): string {
  try {
    return decodeURIComponent(segment);
  } catch {
    throw new BrowserWorkerError("Invalid URL path encoding", 400);
  }
}

function formatZodIssues(error: z.ZodError): string {
  return error.issues
    .map((issue) => `${issue.path.join(".") || "body"}: ${issue.message}`)
    .join("; ");
}

export function createWorkerHttpServer(
  options: WorkerHttpServerOptions,
): Server {
  const { workerId, maxSessions, sessionManager } = options;
  const expectedSecretDigest = digestSecret(options.internalWorkerSecret);

  return http.createServer((req, res) => {
    void (async () => {
      try {
        const method = req.method ?? "GET";
        const url = new URL(req.url ?? "/", "http://127.0.0.1");
        const pathname = url.pathname;

        // Public health check
        if (method === "GET" && pathname === "/health") {
          sendJson(res, 200, {
            status: "ok",
            workerId,
            activeSessions: sessionManager.activeSessions,
            maxSessions,
          });
          return;
        }

        // Authenticate all internal endpoints
        if (
          !isSecretValid(req.headers["x-worker-secret"], expectedSecretDigest)
        ) {
          sendJson(res, 401, { error: "Unauthorized" });
          return;
        }

        // POST /internal/sessions
        if (method === "POST" && pathname === "/internal/sessions") {
          const body = await readJsonBody(req);
          const parsed = CreateSessionBodySchema.safeParse(body);
          if (!parsed.success) {
            sendJson(res, 400, {
              error: `Invalid session request: ${formatZodIssues(parsed.error)}`,
            });
            return;
          }
          const created = await sessionManager.createSession(parsed.data);
          sendJson(res, 201, created);
          return;
        }

        // Match /internal/sessions/:sessionId[/(commands|lease|storage-state)]
        const segments = pathname.split("/").filter(Boolean);
        if (
          segments[0] === "internal" &&
          segments[1] === "sessions" &&
          segments[2]
        ) {
          const sessionId = decodeSegment(segments[2]);
          const subResource = segments[3];

          if (
            method === "POST" &&
            subResource === "commands" &&
            segments.length === 4
          ) {
            const body = await readJsonBody(req);
            if (!body || typeof body !== "object" || Array.isArray(body)) {
              sendJson(res, 400, {
                error: "Command body must be a JSON object",
              });
              return;
            }
            const record = body as Record<string, unknown>;
            if (
              record.sessionId !== undefined &&
              record.sessionId !== sessionId
            ) {
              sendJson(res, 400, {
                error: "sessionId in body does not match URL path",
              });
              return;
            }
            const result = await sessionManager.executeCommand({
              ...record,
              sessionId,
            });
            sendJson(res, 200, result);
            return;
          }

          if (
            method === "POST" &&
            subResource === "lease" &&
            segments.length === 4
          ) {
            const body = await readJsonBody(req);
            const parsed = UpdateLeaseBodySchema.safeParse(body);
            if (!parsed.success) {
              sendJson(res, 400, {
                error: `Invalid lease request: ${formatZodIssues(parsed.error)}`,
              });
              return;
            }
            const updated = await sessionManager.updateLease(
              sessionId,
              parsed.data.controlOwner,
              parsed.data.leaseVersion,
            );
            sendJson(res, 200, updated);
            return;
          }

          if (
            method === "POST" &&
            subResource === "secret-fill" &&
            segments.length === 4
          ) {
            const body = await readJsonBody(req, MAX_SECRET_FILL_BODY_BYTES);
            const parsed = SecretFillBodySchema.safeParse(body);
            if (!parsed.success) {
              sendJson(res, 400, {
                error: "Invalid secret-fill request body",
              });
              return;
            }
            const encryptionKey =
              options.secretsEncryptionKey?.trim() ||
              process.env.SECRETS_ENCRYPTION_KEY?.trim() ||
              "";
            if (!encryptionKey) {
              sendJson(res, 500, {
                error: "Secret fill is not configured on this worker",
              });
              return;
            }
            const result = await sessionManager.consumeSecretFill(
              sessionId,
              parsed.data.encryptedPayload,
              encryptionKey,
            );
            sendJson(res, 200, result);
            return;
          }

          if (
            method === "GET" &&
            subResource === "storage-state" &&
            segments.length === 4
          ) {
            const storageState =
              await sessionManager.exportStorageState(sessionId);
            sendJson(res, 200, { storageState });
            return;
          }

          if (method === "DELETE" && segments.length === 3) {
            const closed = await sessionManager.closeSession(sessionId);
            if (!closed) {
              sendJson(res, 404, { error: `Session not found: ${sessionId}` });
              return;
            }
            sendJson(res, 200, { closed: true, sessionId });
            return;
          }
        }

        sendJson(res, 404, { error: "Not found" });
      } catch (error) {
        if (error instanceof BrowserWorkerError) {
          sendJson(res, error.statusCode, { error: error.message });
          return;
        }
        const message =
          error instanceof Error ? error.message : "Internal server error";
        console.error(`[browser-worker] request error: ${message}`);
        if (!res.headersSent) {
          sendJson(res, 500, { error: "Internal server error" });
        } else {
          res.end();
        }
      }
    })();
  });
}
