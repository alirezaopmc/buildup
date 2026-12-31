import { randomUUID } from "node:crypto";
import {
  type BrowserActionType,
  type BrowserCommand,
  type BrowserCommandResult,
  BrowserCommandSchema,
  type BrowserControlOwner,
  ClickPayloadSchema,
  ClosePagePayloadSchema,
  ExtractTablePayloadSchema,
  FetchJsonPayloadSchema,
  FillPayloadSchema,
  ListNetworkEndpointsPayloadSchema,
  NavigatePayloadSchema,
  PressPayloadSchema,
  RequestUserControlPayloadSchema,
  ScreenshotPayloadSchema,
  ScrollPayloadSchema,
  SwitchPagePayloadSchema,
  TypePayloadSchema,
  WaitPayloadSchema,
} from "@buildup/shared";
import {
  type Browser,
  type BrowserContext,
  type BrowserContextOptions,
  chromium,
  type Page,
} from "playwright";
import { ZodError, z } from "zod";
import { decryptSecret } from "../security/crypto.js";
import { validateExternalBaseUrl } from "../security/url-guard.js";
import { SessionMutex } from "./session-mutex.js";

const MAX_ARIA_SNAPSHOT_BYTES = 16 * 1024;
const DEFAULT_NAV_TIMEOUT_MS = 30_000;
const DEFAULT_ACTION_TIMEOUT_MS = 15_000;
const SECRET_FILL_TIMEOUT_MS = 10_000;
const SECRET_SUBMIT_URL_WAIT_MS = 4_000;
const SECRET_SUBMIT_NETWORKIDLE_MS = 2_500;
const SECRET_SUBMIT_SETTLE_MS = 300;
const HEX_KEY_REGEX = /^[0-9a-fA-F]{64}$/;
const DEFAULT_PASSWORD_SELECTOR = 'input[type="password"]';
const DEFAULT_USERNAME_SELECTOR =
  'input[type="email"], input[autocomplete="username"], input[name*="user" i], input[name*="email" i], input[name*="login" i], input[id*="user" i], input[id*="email" i], input[type="text"], input[type="tel"]';
const DEFAULT_OTP_SELECTOR =
  'input[autocomplete="one-time-code"], input[name*="otp" i], input[id*="otp" i], input';

const SecretFillFieldSpecSchema = z.object({
  name: z.string().min(1),
  selector: z.string().min(1).optional(),
  type: z.string().min(1).optional(),
});

const SecretFillPayloadSchema = z.object({
  sessionId: z.string().min(1),
  interruptId: z.string().min(1),
  fields: z.record(z.string(), z.string()),
  fieldSpecs: z.array(SecretFillFieldSpecSchema).default([]),
  submitSelector: z.string().min(1).optional(),
  submit: z.boolean().default(true),
  leaseVersion: z.number().int().positive(),
  expiresAt: z.number().finite(),
});

export type SecretFillOutcome =
  "authentication_success" | "authentication_failed" | "needs_another_input";

export interface SecretFillResult {
  outcome: SecretFillOutcome;
  currentUrl: string | null;
  pageTitle: string | null;
}

const READ_ONLY_ACTIONS = new Set<BrowserActionType>([
  "screenshot",
  "get_page_info",
  "get_accessibility_tree",
  "list_pages",
  "list_network_endpoints",
  "extract_table",
  "fetch_json",
]);

const MAX_CAPTURED_ENDPOINTS = 60;
const MAX_FETCH_JSON_BYTES = 512 * 1024;
const COMMON_ARRAY_KEYS = [
  "items",
  "data",
  "results",
  "rows",
  "records",
  "list",
  "entries",
  "transactions",
];

interface CapturedEndpoint {
  key: string;
  method: string;
  origin: string;
  pathname: string;
  url: string;
  queryKeys: string[];
  status: number;
  contentType: string;
  topLevelKeys: string[];
  detectedItemsPath: string | null;
  itemCount: number | null;
  sampleKeys: string[];
  lastSeenAt: string;
}

function inspectJsonShape(payload: unknown): {
  topLevelKeys: string[];
  detectedItemsPath: string | null;
  itemCount: number | null;
  sampleKeys: string[];
} {
  if (Array.isArray(payload)) {
    const first = payload[0];
    return {
      topLevelKeys: [],
      detectedItemsPath: "$",
      itemCount: payload.length,
      sampleKeys:
        first && typeof first === "object" && !Array.isArray(first)
          ? Object.keys(first as Record<string, unknown>).slice(0, 20)
          : [],
    };
  }
  if (!payload || typeof payload !== "object") {
    return {
      topLevelKeys: [],
      detectedItemsPath: null,
      itemCount: null,
      sampleKeys: [],
    };
  }
  const obj = payload as Record<string, unknown>;
  const topLevelKeys = Object.keys(obj).slice(0, 20);
  for (const candidateKey of COMMON_ARRAY_KEYS) {
    const val = obj[candidateKey];
    if (Array.isArray(val)) {
      const first = val[0];
      return {
        topLevelKeys,
        detectedItemsPath: candidateKey,
        itemCount: val.length,
        sampleKeys:
          first && typeof first === "object" && !Array.isArray(first)
            ? Object.keys(first as Record<string, unknown>).slice(0, 20)
            : [],
      };
    }
    if (val && typeof val === "object" && !Array.isArray(val)) {
      const nested = val as Record<string, unknown>;
      for (const innerKey of COMMON_ARRAY_KEYS) {
        const innerVal = nested[innerKey];
        if (Array.isArray(innerVal)) {
          const first = innerVal[0];
          return {
            topLevelKeys,
            detectedItemsPath: `${candidateKey}.${innerKey}`,
            itemCount: innerVal.length,
            sampleKeys:
              first && typeof first === "object" && !Array.isArray(first)
                ? Object.keys(first as Record<string, unknown>).slice(0, 20)
                : [],
          };
        }
      }
    }
  }
  return {
    topLevelKeys,
    detectedItemsPath: null,
    itemCount: null,
    sampleKeys: [],
  };
}

export class BrowserWorkerError extends Error {
  constructor(
    message: string,
    public readonly statusCode: number,
  ) {
    super(message);
    this.name = "BrowserWorkerError";
  }
}

export interface BrowserSessionManagerOptions {
  maxSessions: number;
  maxPagesPerSession: number;
  allowPrivateBrowserUrls: boolean;
}

export interface CreateSessionInput {
  sessionId: string;
  userId: string;
  conversationId: string;
  controlOwner: BrowserControlOwner;
  leaseVersion: number;
  initialUrl?: string;
  storageState?: unknown;
}

export interface SessionSummary {
  sessionId: string;
  userId: string;
  conversationId: string;
  controlOwner: BrowserControlOwner;
  leaseVersion: number;
  activePageId: string;
  pageCount: number;
  currentUrl: string | null;
  pageTitle: string | null;
}

export interface LeaseUpdateResult {
  sessionId: string;
  controlOwner: BrowserControlOwner;
  leaseVersion: number;
}

type StorageStateSnapshot = Awaited<ReturnType<BrowserContext["storageState"]>>;

interface ManagedSession {
  sessionId: string;
  userId: string;
  conversationId: string;
  context: BrowserContext;
  pages: Map<string, Page>;
  activePageId: string;
  controlOwner: BrowserControlOwner;
  leaseVersion: number;
  lastUserControlReason: string | null;
  capturedEndpoints: Map<string, CapturedEndpoint>;
}

function truncateUtf8(
  text: string,
  maxBytes: number,
): { value: string; truncated: boolean } {
  const buf = Buffer.from(text, "utf8");
  if (buf.byteLength <= maxBytes) {
    return { value: text, truncated: false };
  }
  let end = maxBytes;
  // Walk back over UTF-8 continuation bytes (10xxxxxx)
  while (end > 0) {
    const byte = buf[end];
    if (byte === undefined || (byte & 0xc0) !== 0x80) {
      break;
    }
    end -= 1;
  }
  return { value: buf.subarray(0, end).toString("utf8"), truncated: true };
}

async function safePageTitle(page: Page): Promise<string | null> {
  try {
    return await page.title();
  } catch {
    return null;
  }
}

function safePageUrl(page: Page): string | null {
  try {
    return page.url();
  } catch {
    return null;
  }
}

function isBlankOrInlineUrl(url: string): boolean {
  return url === "about:blank" || url.startsWith("data:");
}

function isUrlGuardError(error: unknown): boolean {
  if (!(error instanceof Error)) return false;
  const msg = error.message;
  return (
    msg.includes("Only http:// and https://") ||
    msg.includes("Embedded URL credentials") ||
    msg.includes("Private or internal hostnames") ||
    msg.includes("Private, loopback, or reserved IPs") ||
    msg.includes("private, loopback, or reserved IP") ||
    msg.includes("Unable to resolve hostname") ||
    msg.includes("Hostname resolved to no addresses") ||
    msg.includes("Invalid URL format")
  );
}

export class BrowserSessionManager {
  private readonly maxSessions: number;
  private readonly maxPagesPerSession: number;
  private readonly allowPrivateBrowserUrls: boolean;
  private readonly mutex = new SessionMutex();
  private readonly sessions = new Map<string, ManagedSession>();
  private browser: Browser | null = null;
  private launchPromise: Promise<Browser> | null = null;

  constructor(options: BrowserSessionManagerOptions) {
    this.maxSessions = options.maxSessions;
    this.maxPagesPerSession = options.maxPagesPerSession;
    this.allowPrivateBrowserUrls = options.allowPrivateBrowserUrls;
  }

  get activeSessions(): number {
    return this.sessions.size;
  }

  async start(): Promise<void> {
    await this.ensureBrowser();
  }

  private async ensureBrowser(): Promise<Browser> {
    if (this.browser?.isConnected()) {
      return this.browser;
    }
    if (this.launchPromise) {
      return this.launchPromise;
    }
    this.launchPromise = chromium
      .launch({
        headless: true,
        args: ["--no-sandbox", "--disable-dev-shm-usage"],
      })
      .then((instance) => {
        this.browser = instance;
        instance.on("disconnected", () => {
          if (this.browser === instance) {
            this.browser = null;
          }
        });
        return instance;
      })
      .finally(() => {
        this.launchPromise = null;
      });
    return this.launchPromise;
  }

  private async validateUrl(rawUrl: string): Promise<string> {
    return validateExternalBaseUrl(rawUrl, {
      allowPrivate: this.allowPrivateBrowserUrls,
    });
  }

  private installNetworkCapture(
    context: BrowserContext,
    capturedEndpoints: Map<string, CapturedEndpoint>,
  ): void {
    context.on("response", (response) => {
      try {
        const req = response.request();
        if (req.method().toUpperCase() !== "GET") {
          return;
        }
        const status = response.status();
        if (status < 200 || status >= 300) {
          return;
        }
        const headers = response.headers();
        const contentType = headers["content-type"] ?? "";
        if (!contentType.toLowerCase().includes("application/json")) {
          return;
        }
        const rawUrl = response.url();
        let parsedUrl: URL;
        try {
          parsedUrl = new URL(rawUrl);
        } catch {
          return;
        }
        if (parsedUrl.protocol !== "http:" && parsedUrl.protocol !== "https:") {
          return;
        }
        if (
          parsedUrl.pathname.endsWith(".json") &&
          parsedUrl.pathname.includes("/_next/")
        ) {
          return;
        }
        const queryKeys = Array.from(
          new Set(Array.from(parsedUrl.searchParams.keys())),
        ).sort();
        const key = `${parsedUrl.origin}${parsedUrl.pathname}?${queryKeys.join(",")}`;
        // Strip potentially sensitive query parameter values; keep origin + path + sample URL.
        const sanitizedParams = new URLSearchParams();
        for (const qk of queryKeys) {
          const lower = qk.toLowerCase();
          if (
            lower.includes("token") ||
            lower.includes("key") ||
            lower.includes("secret") ||
            lower.includes("password") ||
            lower.includes("auth") ||
            lower.includes("code")
          ) {
            sanitizedParams.set(qk, "[REDACTED]");
          } else {
            const val = parsedUrl.searchParams.get(qk);
            if (val !== null) {
              sanitizedParams.set(qk, val.slice(0, 64));
            }
          }
        }
        const sanitizedUrl = sanitizedParams.toString()
          ? `${parsedUrl.origin}${parsedUrl.pathname}?${sanitizedParams.toString()}`
          : `${parsedUrl.origin}${parsedUrl.pathname}`;

        void response
          .text()
          .then((bodyText) => {
            if (bodyText.length > 512 * 1024) {
              return;
            }
            let shape = {
              topLevelKeys: [] as string[],
              detectedItemsPath: null as string | null,
              itemCount: null as number | null,
              sampleKeys: [] as string[],
            };
            try {
              shape = inspectJsonShape(JSON.parse(bodyText));
            } catch {
              return;
            }

            if (
              !capturedEndpoints.has(key) &&
              capturedEndpoints.size >= MAX_CAPTURED_ENDPOINTS
            ) {
              const oldestKey = capturedEndpoints.keys().next().value;
              if (oldestKey) {
                capturedEndpoints.delete(oldestKey);
              }
            }
            capturedEndpoints.set(key, {
              key,
              method: "GET",
              origin: parsedUrl.origin,
              pathname: parsedUrl.pathname,
              url: sanitizedUrl,
              queryKeys,
              status,
              contentType: contentType.split(";")[0]?.trim() || contentType,
              ...shape,
              lastSeenAt: new Date().toISOString(),
            });
          })
          .catch(() => undefined);
      } catch {
        // Passive capture must never disrupt browsing.
      }
    });
  }

  private async installRouteGuard(context: BrowserContext): Promise<void> {
    if (this.allowPrivateBrowserUrls) {
      return;
    }
    await context.route("**/*", async (route) => {
      const requestUrl = route.request().url();
      if (isBlankOrInlineUrl(requestUrl)) {
        try {
          await route.continue();
        } catch {
          // Ignore errors if page/context closed mid-flight
        }
        return;
      }
      try {
        await this.validateUrl(requestUrl);
        await route.continue();
      } catch {
        try {
          await route.abort("blockedbyclient");
        } catch {
          // Ignore errors if page/context closed mid-flight
        }
      }
    });
  }

  private getSessionOrThrow(sessionId: string): ManagedSession {
    const session = this.sessions.get(sessionId);
    if (!session) {
      throw new BrowserWorkerError(`Session not found: ${sessionId}`, 404);
    }
    return session;
  }

  private getActivePage(session: ManagedSession): Page {
    const page = session.pages.get(session.activePageId);
    if (!page || page.isClosed()) {
      throw new BrowserWorkerError(
        `Active page is unavailable for session ${session.sessionId}`,
        500,
      );
    }
    return page;
  }

  async createSession(input: CreateSessionInput): Promise<SessionSummary> {
    if (this.sessions.has(input.sessionId)) {
      throw new BrowserWorkerError(
        `Session already exists: ${input.sessionId}`,
        409,
      );
    }
    if (this.sessions.size >= this.maxSessions) {
      throw new BrowserWorkerError(
        `Browser worker at max session capacity (${this.maxSessions})`,
        429,
      );
    }

    let safeInitialUrl: string | undefined;
    if (input.initialUrl) {
      try {
        safeInitialUrl = await this.validateUrl(input.initialUrl);
      } catch (error) {
        const message =
          error instanceof Error ? error.message : "Invalid initial URL";
        throw new BrowserWorkerError(message, 400);
      }
    }

    const browser = await this.ensureBrowser();
    const contextOptions: BrowserContextOptions = {};
    if (input.storageState !== undefined && input.storageState !== null) {
      contextOptions.storageState =
        input.storageState as BrowserContextOptions["storageState"];
    }

    let context: BrowserContext | null = null;
    try {
      context = await browser.newContext(contextOptions);
      const capturedEndpoints = new Map<string, CapturedEndpoint>();
      await this.installRouteGuard(context);
      this.installNetworkCapture(context, capturedEndpoints);

      const page = await context.newPage();
      const pageId = `page-${randomUUID().slice(0, 8)}`;

      if (safeInitialUrl) {
        await page.goto(safeInitialUrl, {
          waitUntil: "domcontentloaded",
          timeout: DEFAULT_NAV_TIMEOUT_MS,
        });
        const finalUrl = page.url();
        if (!isBlankOrInlineUrl(finalUrl)) {
          await this.validateUrl(finalUrl);
        }
      }

      // Re-check capacity/uniqueness after async awaits
      if (this.sessions.has(input.sessionId)) {
        await context.close().catch(() => undefined);
        throw new BrowserWorkerError(
          `Session already exists: ${input.sessionId}`,
          409,
        );
      }
      if (this.sessions.size >= this.maxSessions) {
        await context.close().catch(() => undefined);
        throw new BrowserWorkerError(
          `Browser worker at max session capacity (${this.maxSessions})`,
          429,
        );
      }

      const pages = new Map<string, Page>();
      pages.set(pageId, page);

      const session: ManagedSession = {
        sessionId: input.sessionId,
        userId: input.userId,
        conversationId: input.conversationId,
        context,
        pages,
        activePageId: pageId,
        controlOwner: input.controlOwner,
        leaseVersion: input.leaseVersion,
        lastUserControlReason: null,
        capturedEndpoints,
      };
      this.sessions.set(input.sessionId, session);

      return {
        sessionId: session.sessionId,
        userId: session.userId,
        conversationId: session.conversationId,
        controlOwner: session.controlOwner,
        leaseVersion: session.leaseVersion,
        activePageId: session.activePageId,
        pageCount: session.pages.size,
        currentUrl: safePageUrl(page),
        pageTitle: await safePageTitle(page),
      };
    } catch (error) {
      if (context) {
        await context.close().catch(() => undefined);
      }
      if (error instanceof BrowserWorkerError) {
        throw error;
      }
      if (isUrlGuardError(error)) {
        throw new BrowserWorkerError(
          error instanceof Error ? error.message : "Blocked URL",
          400,
        );
      }
      throw error;
    }
  }

  async updateLease(
    sessionId: string,
    controlOwner: BrowserControlOwner,
    leaseVersion: number,
  ): Promise<LeaseUpdateResult> {
    this.getSessionOrThrow(sessionId);
    return this.mutex.runExclusive(sessionId, async () => {
      const session = this.getSessionOrThrow(sessionId);
      if (leaseVersion < session.leaseVersion) {
        throw new BrowserWorkerError(
          `Cannot decrease leaseVersion from ${session.leaseVersion} to ${leaseVersion}`,
          409,
        );
      }
      session.controlOwner = controlOwner;
      session.leaseVersion = leaseVersion;
      return {
        sessionId: session.sessionId,
        controlOwner: session.controlOwner,
        leaseVersion: session.leaseVersion,
      };
    });
  }

  async executeCommand(rawCommand: unknown): Promise<BrowserCommandResult> {
    const parsedCommand = BrowserCommandSchema.safeParse(rawCommand);
    if (!parsedCommand.success) {
      const details = parsedCommand.error.issues
        .map(
          (issue) => `${issue.path.join(".") || "command"}: ${issue.message}`,
        )
        .join("; ");
      throw new BrowserWorkerError(`Invalid browser command: ${details}`, 400);
    }
    const cmd: BrowserCommand = parsedCommand.data;

    return this.mutex.runExclusive(cmd.sessionId, async () => {
      const session = this.getSessionOrThrow(cmd.sessionId);

      if (cmd.leaseVersion !== session.leaseVersion) {
        const page = session.pages.get(session.activePageId);
        return {
          commandId: cmd.commandId,
          sessionId: cmd.sessionId,
          status: "rejected",
          error: `Stale leaseVersion ${cmd.leaseVersion} (current: ${session.leaseVersion})`,
          currentUrl: page ? safePageUrl(page) : null,
          pageTitle: page ? await safePageTitle(page) : null,
        };
      }

      if (
        !READ_ONLY_ACTIONS.has(cmd.action) &&
        cmd.actor !== "system" &&
        cmd.actor !== session.controlOwner
      ) {
        const page = session.pages.get(session.activePageId);
        return {
          commandId: cmd.commandId,
          sessionId: cmd.sessionId,
          status: "rejected",
          error: `Actor ${cmd.actor} does not own browser control (owner: ${session.controlOwner})`,
          currentUrl: page ? safePageUrl(page) : null,
          pageTitle: page ? await safePageTitle(page) : null,
        };
      }

      const activePage = this.getActivePage(session);
      try {
        return await this.dispatchAction(session, activePage, cmd);
      } catch (error) {
        const page = session.pages.get(session.activePageId) ?? activePage;
        const message =
          error instanceof ZodError
            ? error.issues
                .map(
                  (issue) =>
                    `${issue.path.join(".") || "payload"}: ${issue.message}`,
                )
                .join("; ")
            : error instanceof Error
              ? error.message
              : "Browser command failed";

        return {
          commandId: cmd.commandId,
          sessionId: cmd.sessionId,
          status: isUrlGuardError(error) ? "rejected" : "failed",
          error: message,
          currentUrl: safePageUrl(page),
          pageTitle: await safePageTitle(page),
        };
      }
    });
  }

  private async dispatchAction(
    session: ManagedSession,
    page: Page,
    cmd: BrowserCommand,
  ): Promise<BrowserCommandResult> {
    const base = {
      commandId: cmd.commandId,
      sessionId: cmd.sessionId,
    };

    switch (cmd.action) {
      case "navigate": {
        const p = NavigatePayloadSchema.parse(cmd.payload);
        const safeUrl = await this.validateUrl(p.url);
        await page.goto(safeUrl, {
          waitUntil: p.waitUntil,
          timeout: p.timeoutMs ?? DEFAULT_NAV_TIMEOUT_MS,
        });
        const finalUrl = page.url();
        if (!isBlankOrInlineUrl(finalUrl)) {
          try {
            await this.validateUrl(finalUrl);
          } catch (error) {
            await page.goto("about:blank").catch(() => undefined);
            return {
              ...base,
              status: "rejected",
              error: `Navigation redirect blocked: ${error instanceof Error ? error.message : "forbidden URL"}`,
              currentUrl: safePageUrl(page),
              pageTitle: await safePageTitle(page),
            };
          }
        }
        const title = await safePageTitle(page);
        return {
          ...base,
          status: "completed",
          result: { url: finalUrl, title },
          currentUrl: finalUrl,
          pageTitle: title,
        };
      }

      case "click": {
        const p = ClickPayloadSchema.parse(cmd.payload);
        if (p.selector) {
          await page
            .locator(p.selector)
            .first()
            .click({
              button: p.button,
              timeout: p.timeoutMs ?? DEFAULT_ACTION_TIMEOUT_MS,
            });
        } else if (p.x !== undefined && p.y !== undefined) {
          await page.mouse.click(p.x, p.y, { button: p.button });
        } else {
          return {
            ...base,
            status: "failed",
            error: "click requires either selector or both x and y coordinates",
            currentUrl: safePageUrl(page),
            pageTitle: await safePageTitle(page),
          };
        }
        return {
          ...base,
          status: "completed",
          result: { clicked: true },
          currentUrl: safePageUrl(page),
          pageTitle: await safePageTitle(page),
        };
      }

      case "fill": {
        const p = FillPayloadSchema.parse(cmd.payload);
        await page
          .locator(p.selector)
          .first()
          .fill(p.value, {
            timeout: p.timeoutMs ?? DEFAULT_ACTION_TIMEOUT_MS,
          });
        return {
          ...base,
          status: "completed",
          result: { filled: true, selector: p.selector },
          currentUrl: safePageUrl(page),
          pageTitle: await safePageTitle(page),
        };
      }

      case "type": {
        const p = TypePayloadSchema.parse(cmd.payload);
        if (p.selector) {
          await page
            .locator(p.selector)
            .first()
            .pressSequentially(p.text, { delay: p.delayMs });
        } else {
          await page.keyboard.type(p.text, { delay: p.delayMs });
        }
        return {
          ...base,
          status: "completed",
          result: { typed: true, length: p.text.length },
          currentUrl: safePageUrl(page),
          pageTitle: await safePageTitle(page),
        };
      }

      case "press": {
        const p = PressPayloadSchema.parse(cmd.payload);
        if (p.selector) {
          await page.locator(p.selector).first().press(p.key);
        } else {
          await page.keyboard.press(p.key);
        }
        return {
          ...base,
          status: "completed",
          result: { pressed: p.key },
          currentUrl: safePageUrl(page),
          pageTitle: await safePageTitle(page),
        };
      }

      case "scroll": {
        const p = ScrollPayloadSchema.parse(cmd.payload);
        await page.mouse.wheel(p.deltaX, p.deltaY);
        return {
          ...base,
          status: "completed",
          result: { deltaX: p.deltaX, deltaY: p.deltaY },
          currentUrl: safePageUrl(page),
          pageTitle: await safePageTitle(page),
        };
      }

      case "wait": {
        const p = WaitPayloadSchema.parse(cmd.payload);
        if (!p.selector && p.durationMs === undefined) {
          return {
            ...base,
            status: "failed",
            error: "wait requires either selector or durationMs",
            currentUrl: safePageUrl(page),
            pageTitle: await safePageTitle(page),
          };
        }
        if (p.selector) {
          await page
            .locator(p.selector)
            .first()
            .waitFor({
              timeout: p.timeoutMs ?? DEFAULT_ACTION_TIMEOUT_MS,
            });
        }
        if (p.durationMs !== undefined) {
          await page.waitForTimeout(p.durationMs);
        }
        return {
          ...base,
          status: "completed",
          result: {
            waitedSelector: p.selector ?? null,
            waitedMs: p.durationMs ?? null,
          },
          currentUrl: safePageUrl(page),
          pageTitle: await safePageTitle(page),
        };
      }

      case "screenshot": {
        const p = ScreenshotPayloadSchema.parse(cmd.payload);
        const format = p.format ?? "png";
        const isJpeg = format === "jpeg";
        const buffer = await page.screenshot({
          type: format,
          fullPage: p.fullPage,
          ...(isJpeg ? { quality: p.quality ?? 65 } : {}),
        });
        const viewport = page.viewportSize();
        return {
          ...base,
          status: "completed",
          result: {
            byteLength: buffer.byteLength,
            fullPage: p.fullPage,
            format,
            mimeType: isJpeg ? "image/jpeg" : "image/png",
            ...(viewport
              ? { width: viewport.width, height: viewport.height }
              : {}),
          },
          screenshotBase64: buffer.toString("base64"),
          currentUrl: safePageUrl(page),
          pageTitle: await safePageTitle(page),
        };
      }

      case "get_page_info": {
        const url = safePageUrl(page);
        const title = await safePageTitle(page);
        let interactiveElements: Array<{
          tag: string;
          type: string | null;
          id: string | null;
          name: string | null;
          placeholder: string | null;
          text: string | null;
          selector: string;
        }> = [];
        try {
          interactiveElements = await page.evaluate<
            Array<{
              tag: string;
              type: string | null;
              id: string | null;
              name: string | null;
              placeholder: string | null;
              text: string | null;
              selector: string;
            }>
          >(`(() => {
            const nodes = Array.from(document.querySelectorAll("input, button, a, select, textarea"));
            const items = [];
            for (const el of nodes) {
              if (items.length >= 40) break;
              const style = window.getComputedStyle(el);
              if (style.display === "none" || style.visibility === "hidden" || el.getAttribute("aria-hidden") === "true") continue;
              const rect = el.getBoundingClientRect();
              if (rect.width === 0 && rect.height === 0) continue;
              const tag = el.tagName.toLowerCase();
              const type = el.getAttribute("type");
              const id = el.id ? el.id.trim() : null;
              const name = el.getAttribute("name") ? el.getAttribute("name").trim() : null;
              const placeholder = el.getAttribute("placeholder") ? el.getAttribute("placeholder").trim() : null;
              const rawText = (el.getAttribute("aria-label") || el.textContent || "").replace(/\\s+/g, " ").trim().slice(0, 80);
              const text = tag === "input" ? null : (rawText || null);
              let selector = tag;
              if (id) {
                selector = "#" + CSS.escape(id);
              } else if (name) {
                selector = tag + '[name="' + name.replace(/"/g, '\\\\"') + '"]';
              } else if (tag === "button" && type === "submit") {
                selector = 'button[type="submit"]';
              } else if ((tag === "button" || tag === "a") && rawText) {
                selector = tag + ':has-text("' + rawText.replace(/"/g, '\\\\"') + '")';
              } else if (type) {
                selector = tag + '[type="' + type.replace(/"/g, '\\\\"') + '"]';
              }
              items.push({ tag, type, id, name, placeholder, text, selector });
            }
            return items;
          })()`);
        } catch {
          interactiveElements = [];
        }
        return {
          ...base,
          status: "completed",
          result: {
            url,
            title,
            pageId: session.activePageId,
            pageCount: session.pages.size,
            interactiveElements,
          },
          currentUrl: url,
          pageTitle: title,
        };
      }

      case "get_accessibility_tree": {
        let rawSnapshot = "";
        try {
          rawSnapshot = await page.locator("body").ariaSnapshot({
            timeout: 10_000,
          });
          const sensitiveInputs = page.locator(
            'input[type="password"], input[autocomplete="one-time-code"], input[name*="otp" i], input[id*="otp" i], input[name*="password" i], input[id*="password" i]',
          );
          const count = await sensitiveInputs.count();
          const valuesToMask: string[] = [];
          for (let i = 0; i < count; i += 1) {
            try {
              const val = await sensitiveInputs
                .nth(i)
                .inputValue({ timeout: 500 });
              if (val && val.length > 0) {
                valuesToMask.push(val);
              }
            } catch {
              // ignore detached/unreadable input
            }
          }
          valuesToMask.sort((a, b) => b.length - a.length);
          for (const secret of valuesToMask) {
            rawSnapshot = rawSnapshot.replaceAll(secret, "[REDACTED]");
          }
        } catch {
          rawSnapshot = "";
        }
        const { value: tree, truncated } = truncateUtf8(
          rawSnapshot,
          MAX_ARIA_SNAPSHOT_BYTES,
        );
        return {
          ...base,
          status: "completed",
          result: {
            tree,
            truncated,
            bytes: Buffer.byteLength(tree, "utf8"),
          },
          currentUrl: safePageUrl(page),
          pageTitle: await safePageTitle(page),
        };
      }

      case "list_pages": {
        const pagesList: Array<{
          pageId: string;
          url: string | null;
          title: string | null;
          active: boolean;
        }> = [];
        for (const [pageId, entry] of session.pages.entries()) {
          pagesList.push({
            pageId,
            url: safePageUrl(entry),
            title: await safePageTitle(entry),
            active: pageId === session.activePageId,
          });
        }
        return {
          ...base,
          status: "completed",
          result: {
            pages: pagesList,
            activePageId: session.activePageId,
          },
          currentUrl: safePageUrl(page),
          pageTitle: await safePageTitle(page),
        };
      }

      case "switch_page": {
        const p = SwitchPagePayloadSchema.parse(cmd.payload);
        if (p.createNew) {
          if (session.pages.size >= this.maxPagesPerSession) {
            return {
              ...base,
              status: "rejected",
              error: `Max pages per session (${this.maxPagesPerSession}) reached`,
              currentUrl: safePageUrl(page),
              pageTitle: await safePageTitle(page),
            };
          }
          const safeUrl = p.url ? await this.validateUrl(p.url) : undefined;
          const newPage = await session.context.newPage();
          const newPageId = `page-${randomUUID().slice(0, 8)}`;
          session.pages.set(newPageId, newPage);
          session.activePageId = newPageId;

          if (safeUrl) {
            await newPage.goto(safeUrl, {
              waitUntil: "domcontentloaded",
              timeout: DEFAULT_NAV_TIMEOUT_MS,
            });
            const finalUrl = newPage.url();
            if (!isBlankOrInlineUrl(finalUrl)) {
              try {
                await this.validateUrl(finalUrl);
              } catch (error) {
                await newPage.goto("about:blank").catch(() => undefined);
                return {
                  ...base,
                  status: "rejected",
                  error: `New tab redirect blocked: ${error instanceof Error ? error.message : "forbidden URL"}`,
                  currentUrl: safePageUrl(newPage),
                  pageTitle: await safePageTitle(newPage),
                };
              }
            }
          }
          const url = safePageUrl(newPage);
          const title = await safePageTitle(newPage);
          return {
            ...base,
            status: "completed",
            result: { pageId: newPageId, url, title, created: true },
            currentUrl: url,
            pageTitle: title,
          };
        }

        if (!p.pageId) {
          return {
            ...base,
            status: "failed",
            error: "switch_page requires pageId when createNew is false",
            currentUrl: safePageUrl(page),
            pageTitle: await safePageTitle(page),
          };
        }
        const target = session.pages.get(p.pageId);
        if (!target || target.isClosed()) {
          return {
            ...base,
            status: "failed",
            error: `Page not found: ${p.pageId}`,
            currentUrl: safePageUrl(page),
            pageTitle: await safePageTitle(page),
          };
        }
        session.activePageId = p.pageId;
        await target.bringToFront().catch(() => undefined);
        const url = safePageUrl(target);
        const title = await safePageTitle(target);
        return {
          ...base,
          status: "completed",
          result: { pageId: p.pageId, url, title, created: false },
          currentUrl: url,
          pageTitle: title,
        };
      }

      case "close_page": {
        const p = ClosePagePayloadSchema.parse(cmd.payload);
        if (session.pages.size <= 1) {
          return {
            ...base,
            status: "rejected",
            error: "Cannot close the last remaining tab in a session",
            currentUrl: safePageUrl(page),
            pageTitle: await safePageTitle(page),
          };
        }
        const target = session.pages.get(p.pageId);
        if (!target) {
          return {
            ...base,
            status: "failed",
            error: `Page not found: ${p.pageId}`,
            currentUrl: safePageUrl(page),
            pageTitle: await safePageTitle(page),
          };
        }
        session.pages.delete(p.pageId);
        await target.close().catch(() => undefined);
        if (session.activePageId === p.pageId) {
          const nextPageId = session.pages.keys().next().value;
          if (nextPageId) {
            session.activePageId = nextPageId;
            await session.pages
              .get(nextPageId)
              ?.bringToFront()
              .catch(() => undefined);
          }
        }
        const current = session.pages.get(session.activePageId) ?? page;
        return {
          ...base,
          status: "completed",
          result: {
            closedPageId: p.pageId,
            activePageId: session.activePageId,
            pageCount: session.pages.size,
          },
          currentUrl: safePageUrl(current),
          pageTitle: await safePageTitle(current),
        };
      }

      case "request_user_control": {
        const p = RequestUserControlPayloadSchema.parse(cmd.payload);
        session.lastUserControlReason = p.reason ?? null;
        return {
          ...base,
          status: "completed",
          result: {
            requested: true,
            reason: session.lastUserControlReason,
          },
          currentUrl: safePageUrl(page),
          pageTitle: await safePageTitle(page),
        };
      }

      case "list_network_endpoints": {
        const p = ListNetworkEndpointsPayloadSchema.parse(cmd.payload);
        const currentUrl = safePageUrl(page);
        let currentOrigin: string | null = null;
        try {
          currentOrigin = currentUrl ? new URL(currentUrl).origin : null;
        } catch {
          currentOrigin = null;
        }

        const endpoints = Array.from(session.capturedEndpoints.values())
          .filter((ep) => {
            if (
              p.sameOriginOnly &&
              currentOrigin &&
              ep.origin !== currentOrigin
            ) {
              return false;
            }
            if (p.pathPrefix && !ep.pathname.startsWith(p.pathPrefix)) {
              return false;
            }
            return true;
          })
          .reverse();

        return {
          ...base,
          status: "completed",
          result: {
            count: endpoints.length,
            currentOrigin,
            endpoints,
          },
          currentUrl,
          pageTitle: await safePageTitle(page),
        };
      }

      case "extract_table": {
        const p = ExtractTablePayloadSchema.parse(cmd.payload);
        const currentUrl = safePageUrl(page);
        const title = await safePageTitle(page);
        const extracted = await page.evaluate<{
          tableCount: number;
          tables: Array<{
            index: number;
            headers: string[];
            rowCount: number;
            truncated: boolean;
            rows: Array<Record<string, unknown>>;
          }>;
          pagination: {
            summaryText: string | null;
            nextHref: string | null;
            prevHref: string | null;
            hasNextButton: boolean;
          };
        }>(
          `(({ selector, maxRows, includeLinks }) => {
            const norm = (s) => (s ?? "").replace(/\\s+/g, " ").trim().slice(0, 300);
            const tableEls = selector
              ? Array.from(document.querySelectorAll(selector))
              : Array.from(document.querySelectorAll("table"));
            const tables = tableEls
              .filter((el) => {
                const style = window.getComputedStyle(el);
                return style.display !== "none" && style.visibility !== "hidden";
              })
              .slice(0, 10)
              .map((tableEl, tableIdx) => {
                const headerCells = Array.from(tableEl.querySelectorAll("thead th, thead td"));
                let headers = headerCells.map((cell, i) => norm(cell.textContent) || ("col_" + (i + 1)));
                const bodyRows = Array.from(tableEl.querySelectorAll("tbody tr"));
                const candidateRows = bodyRows.length > 0 ? bodyRows : Array.from(tableEl.querySelectorAll("tr"));
                if (headers.length === 0 && candidateRows.length > 0) {
                  const firstCells = Array.from((candidateRows[0] && candidateRows[0].querySelectorAll("th, td")) || []);
                  headers = firstCells.map((cell, i) => norm(cell.textContent) || ("col_" + (i + 1)));
                }
                const dataRows = bodyRows.length > 0 ? bodyRows : candidateRows.slice(headers.length > 0 ? 1 : 0);
                const rows = [];
                const truncated = dataRows.length > maxRows;
                const slice = dataRows.slice(0, maxRows);
                for (const tr of slice) {
                  const cells = Array.from(tr.querySelectorAll("td, th"));
                  if (cells.length === 0) continue;
                  const rowObj = {};
                  cells.forEach((cell, i) => {
                    const key = headers[i] || ("col_" + (i + 1));
                    rowObj[key] = norm(cell.textContent);
                  });
                  if (includeLinks) {
                    const link = tr.querySelector("a[href]");
                    const href = link && link.getAttribute("href");
                    if (href) rowObj._href = href;
                  }
                  rows.push(rowObj);
                }
                return { index: tableIdx, headers, rowCount: dataRows.length, truncated, rows };
              });
            const bodyText = (document.body && document.body.innerText) || "";
            const pageMatch = bodyText.match(/([0-9۰-۹,]+\\s*[–\\-تاto]+\\s*[0-9۰-۹,]+\\s*(?:از|of)\\s*[0-9۰-۹,]+)/i);
            const nextLink = document.querySelector('a[rel="next"], a[aria-label*="next" i], a[aria-label*="بعدی"]');
            const prevLink = document.querySelector('a[rel="prev"], a[aria-label*="prev" i], a[aria-label*="قبلی"]');
            const nextBtn = Array.from(document.querySelectorAll("button")).find((btn) => {
              if (btn.disabled) return false;
              const label = (btn.getAttribute("aria-label") || btn.textContent || "").trim();
              return /^next$/i.test(label) || label === "بعدی" || label.includes("صفحه بعد");
            });
            return {
              tableCount: tables.length,
              tables,
              pagination: {
                summaryText: pageMatch && pageMatch[1] ? norm(pageMatch[1]) : null,
                nextHref: nextLink ? nextLink.getAttribute("href") : null,
                prevHref: prevLink ? prevLink.getAttribute("href") : null,
                hasNextButton: Boolean(nextBtn || nextLink),
              },
            };
          })(${JSON.stringify({
            selector: p.selector,
            maxRows: p.maxRows,
            includeLinks: p.includeLinks,
          })})`,
        );

        return {
          ...base,
          status: "completed",
          result: extracted,
          currentUrl,
          pageTitle: title,
        };
      }

      case "fetch_json": {
        const p = FetchJsonPayloadSchema.parse(cmd.payload);
        let targetUrlStr: string;
        try {
          const basePageUrl = safePageUrl(page);
          const resolved = basePageUrl
            ? new URL(p.url, basePageUrl).toString()
            : p.url;
          const urlObj = new URL(resolved);
          if (p.query) {
            for (const [k, v] of Object.entries(p.query)) {
              urlObj.searchParams.set(k, String(v));
            }
          }
          targetUrlStr = await this.validateUrl(urlObj.toString());
          const targetOrigin = new URL(targetUrlStr).origin;
          const allowedOrigins = new Set<string>();
          if (basePageUrl) {
            try {
              allowedOrigins.add(new URL(basePageUrl).origin);
            } catch {
              // ignore invalid base url
            }
          }
          for (const ep of session.capturedEndpoints.values()) {
            allowedOrigins.add(ep.origin);
          }
          if (allowedOrigins.size > 0 && !allowedOrigins.has(targetOrigin)) {
            throw new BrowserWorkerError(
              `fetch_json origin "${targetOrigin}" is not allowed (must match current page origin or a captured API origin)`,
              403,
            );
          }
        } catch (error) {
          if (error instanceof BrowserWorkerError) {
            throw error;
          }
          throw new BrowserWorkerError(
            error instanceof Error ? error.message : "Invalid fetch_json URL",
            400,
          );
        }

        const response = await session.context.request.get(targetUrlStr, {
          timeout: p.timeoutMs,
          maxRedirects: 0,
          headers: {
            accept: "application/json",
          },
        });
        const httpStatus = response.status();
        const contentType = response.headers()["content-type"] ?? null;
        const bodyText = await response.text();
        const truncated = bodyText.length > MAX_FETCH_JSON_BYTES;
        if (httpStatus === 401 || httpStatus === 403) {
          return {
            ...base,
            status: "completed",
            result: {
              ok: false,
              status: "needs_reauth",
              httpStatus,
              url: targetUrlStr,
              contentType,
            },
            currentUrl: safePageUrl(page),
            pageTitle: await safePageTitle(page),
          };
        }
        if (httpStatus >= 300 && httpStatus < 400) {
          return {
            ...base,
            status: "completed",
            result: {
              ok: false,
              status: "needs_reauth",
              httpStatus,
              url: targetUrlStr,
              location: response.headers().location ?? null,
              contentType,
            },
            currentUrl: safePageUrl(page),
            pageTitle: await safePageTitle(page),
          };
        }
        if (!contentType?.toLowerCase().includes("application/json")) {
          return {
            ...base,
            status: "completed",
            result: {
              ok: false,
              status: "not_json",
              httpStatus,
              url: targetUrlStr,
              contentType,
            },
            currentUrl: safePageUrl(page),
            pageTitle: await safePageTitle(page),
          };
        }
        let parsedJson: unknown = null;
        if (!truncated) {
          try {
            parsedJson = JSON.parse(bodyText);
          } catch {
            return {
              ...base,
              status: "completed",
              result: {
                ok: false,
                status: "not_json",
                httpStatus,
                url: targetUrlStr,
                contentType,
                error: "Invalid JSON body",
              },
              currentUrl: safePageUrl(page),
              pageTitle: await safePageTitle(page),
            };
          }
        }
        return {
          ...base,
          status: "completed",
          result: {
            ok: httpStatus >= 200 && httpStatus < 300 && !truncated,
            status: httpStatus >= 200 && httpStatus < 300 ? "ok" : "http_error",
            httpStatus,
            url: targetUrlStr,
            contentType,
            truncated,
            ...(truncated ? {} : { data: parsedJson }),
          },
          currentUrl: safePageUrl(page),
          pageTitle: await safePageTitle(page),
        };
      }
    }
  }

  async consumeSecretFill(
    sessionId: string,
    encryptedPayload: string,
    encryptionKey: string,
  ): Promise<SecretFillResult> {
    const trimmedKey = encryptionKey.trim();
    if (!HEX_KEY_REGEX.test(trimmedKey)) {
      throw new BrowserWorkerError(
        "Secret fill encryption key is not properly configured",
        500,
      );
    }

    return this.mutex.runExclusive(sessionId, async () => {
      const session = this.getSessionOrThrow(sessionId);

      let plaintext: string;
      try {
        plaintext = decryptSecret(encryptedPayload, trimmedKey);
      } catch {
        throw new BrowserWorkerError("Invalid encrypted secret payload", 400);
      }

      let rawPayload: unknown;
      try {
        rawPayload = JSON.parse(plaintext);
      } catch {
        throw new BrowserWorkerError("Invalid secret payload JSON", 400);
      } finally {
        plaintext = "";
      }

      const parsed = SecretFillPayloadSchema.safeParse(rawPayload);
      if (!parsed.success) {
        if (
          rawPayload &&
          typeof rawPayload === "object" &&
          "fields" in rawPayload &&
          rawPayload.fields &&
          typeof rawPayload.fields === "object"
        ) {
          const maybeFields = rawPayload.fields as Record<string, unknown>;
          for (const key of Object.keys(maybeFields)) {
            maybeFields[key] = "";
            delete maybeFields[key];
          }
        }
        throw new BrowserWorkerError("Invalid secret payload schema", 400);
      }

      const payload = parsed.data;
      try {
        if (payload.sessionId !== sessionId) {
          throw new BrowserWorkerError(
            "Secret payload sessionId mismatch",
            400,
          );
        }
        if (payload.leaseVersion !== session.leaseVersion) {
          throw new BrowserWorkerError(
            "Stale leaseVersion for secret fill",
            409,
          );
        }
        if (payload.expiresAt <= Date.now()) {
          throw new BrowserWorkerError("Secret payload has expired", 400);
        }

        const page = this.getActivePage(session);
        let lastSelector: string | null = null;

        try {
          for (const [fieldName, secretValue] of Object.entries(
            payload.fields,
          )) {
            const spec = payload.fieldSpecs.find(
              (entry) => entry.name === fieldName,
            );
            const selector =
              spec?.selector ??
              (spec?.type === "password" || fieldName === "password"
                ? DEFAULT_PASSWORD_SELECTOR
                : fieldName === "username"
                  ? DEFAULT_USERNAME_SELECTOR
                  : DEFAULT_OTP_SELECTOR);
            await page
              .locator(selector)
              .first()
              .fill(secretValue, { timeout: SECRET_FILL_TIMEOUT_MS });
            lastSelector = selector;
          }

          if (payload.submit !== false) {
            const preSubmitUrl = page.url();
            if (payload.submitSelector) {
              await page
                .locator(payload.submitSelector)
                .first()
                .click({ timeout: SECRET_FILL_TIMEOUT_MS });
            } else if (lastSelector) {
              await page
                .locator(lastSelector)
                .first()
                .press("Enter", { timeout: SECRET_FILL_TIMEOUT_MS });
            }
            await page
              .waitForURL((u) => u.toString() !== preSubmitUrl, {
                timeout: SECRET_SUBMIT_URL_WAIT_MS,
              })
              .catch(() => undefined);
            await page
              .waitForLoadState("networkidle", {
                timeout: SECRET_SUBMIT_NETWORKIDLE_MS,
              })
              .catch(() => undefined);
            await page
              .waitForTimeout(SECRET_SUBMIT_SETTLE_MS)
              .catch(() => undefined);
          }
        } catch (error) {
          if (error instanceof BrowserWorkerError) {
            throw error;
          }
          throw new BrowserWorkerError("Secret fill interaction failed", 500);
        }

        let outcome: SecretFillOutcome = "authentication_success";
        try {
          if (
            (await page
              .locator('[data-auth-status="failed"], [data-auth-error]')
              .count()) > 0
          ) {
            outcome = "authentication_failed";
          } else if (
            (await page.locator('[data-otp-required="true"]').count()) > 0
          ) {
            outcome = "needs_another_input";
          }
        } catch {
          throw new BrowserWorkerError(
            "Unable to determine authentication outcome",
            500,
          );
        }

        return {
          outcome,
          currentUrl: safePageUrl(page),
          pageTitle: await safePageTitle(page),
        };
      } finally {
        for (const key of Object.keys(payload.fields)) {
          payload.fields[key] = "";
          delete payload.fields[key];
        }
      }
    });
  }

  async exportStorageState(sessionId: string): Promise<StorageStateSnapshot> {
    this.getSessionOrThrow(sessionId);
    return this.mutex.runExclusive(sessionId, async () => {
      const session = this.getSessionOrThrow(sessionId);
      return session.context.storageState();
    });
  }

  async closeSession(sessionId: string): Promise<boolean> {
    if (!this.sessions.has(sessionId)) {
      return false;
    }
    const closed = await this.mutex.runExclusive(sessionId, async () => {
      const session = this.sessions.get(sessionId);
      if (!session) {
        return false;
      }
      this.sessions.delete(sessionId);
      await session.context.close().catch(() => undefined);
      return true;
    });
    this.mutex.delete(sessionId);
    return closed;
  }

  async closeAll(): Promise<void> {
    const ids = Array.from(this.sessions.keys());
    await Promise.all(ids.map((id) => this.closeSession(id)));
    const activeBrowser = this.browser;
    this.browser = null;
    if (activeBrowser) {
      await activeBrowser.close().catch(() => undefined);
    }
  }
}
