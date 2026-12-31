import { randomUUID } from "node:crypto";
import {
  AggregateSpecSchema,
  type BrowserActionType,
  type BrowserCommandResult,
  type BrowserSession,
  CapabilityDefinitionSchema,
  type DashboardPage,
  LocaleSchema,
  LocalizedTextSchema,
  SiteMapRouteSchema,
  SourceAuthTypeSchema,
  SourceDocEntrySchema,
  type SourceManifest,
  SourceQueryPaginationSchema,
  type SourceQueryResponse,
  SourceStatusSchema,
  type SourceSummary,
  WidgetSpecSchema,
  WidgetUnitSchema,
} from "@buildup/shared";
import { z } from "zod";

import type { WorkerToolContext, WorkerToolDefinition } from "./registry.js";

interface GatewayTargetPayload {
  sessionId: string;
  leaseVersion: number;
  controlOwner: string;
  status: string;
  currentUrl: string | null;
  pageTitle: string | null;
}

function sanitizeBrowserCommandResult(
  res: BrowserCommandResult,
): Record<string, unknown> {
  return {
    commandId: res.commandId,
    sessionId: res.sessionId,
    status: res.status,
    ...(res.result !== undefined ? { result: res.result } : {}),
    ...(res.error ? { error: res.error } : {}),
    currentUrl: res.currentUrl ?? null,
    pageTitle: res.pageTitle ?? null,
    ...(res.artifactId ? { artifactId: res.artifactId } : {}),
    ...(res.artifactUrl ? { artifactUrl: res.artifactUrl } : {}),
  };
}

function normalizeSlug(raw: string): string {
  const cleaned = raw
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 64);
  return cleaned.length > 0 ? cleaned : `page-${randomUUID().slice(0, 6)}`;
}

async function readErrorText(response: Response): Promise<string> {
  try {
    const text = await response.text();
    return text.slice(0, 300);
  } catch {
    return "";
  }
}

function defineTool<TInput>(
  def: WorkerToolDefinition<TInput>,
): WorkerToolDefinition {
  return def as WorkerToolDefinition;
}

export function createLiveWorkerTools(
  apiInternalUrl: string,
  internalWorkerSecret: string,
): WorkerToolDefinition[] {
  const headers = (json = false): Record<string, string> => ({
    "x-worker-secret": internalWorkerSecret,
    ...(json ? { "content-type": "application/json" } : {}),
  });

  async function fetchGatewayTarget(
    sessionId: string,
    signal: AbortSignal,
  ): Promise<GatewayTargetPayload> {
    const res = await fetch(
      `${apiInternalUrl}/internal/browser-sessions/${encodeURIComponent(sessionId)}/gateway-target`,
      {
        method: "GET",
        headers: headers(false),
        signal,
      },
    );
    if (!res.ok) {
      throw new Error(
        `Failed to fetch browser session ${sessionId}: HTTP ${res.status} ${await readErrorText(res)}`,
      );
    }
    return (await res.json()) as GatewayTargetPayload;
  }

  async function execBrowserCmd(
    sessionId: string,
    ctx: WorkerToolContext,
    action: BrowserActionType,
    payload: Record<string, unknown>,
  ): Promise<BrowserCommandResult> {
    const target = await fetchGatewayTarget(sessionId, ctx.signal);
    const res = await fetch(
      `${apiInternalUrl}/internal/browser-sessions/${encodeURIComponent(sessionId)}/commands`,
      {
        method: "POST",
        headers: headers(true),
        body: JSON.stringify({
          userId: ctx.userId,
          commandId: `cmd_${randomUUID().slice(0, 12)}`,
          actor: "agent",
          action,
          payload,
          leaseVersion: target.leaseVersion,
          runId: ctx.runId,
        }),
        signal: ctx.signal,
      },
    );
    if (!res.ok) {
      throw new Error(
        `Browser command ${action} failed: HTTP ${res.status} ${await readErrorText(res)}`,
      );
    }
    return (await res.json()) as BrowserCommandResult;
  }

  function resolveSessionId(
    explicit: string | undefined,
    ctx: WorkerToolContext,
  ): string {
    const sessionId = explicit ?? ctx.activeBrowserSessionId;
    if (!sessionId) {
      throw new Error(
        "No active browser session. Call browser.open first to create a browser session.",
      );
    }
    return sessionId;
  }

  const OptionalSessionSchema = {
    sessionId: z
      .string()
      .uuid()
      .optional()
      .describe(
        "Optional browser session ID. Defaults to the active session created by browser.open.",
      ),
  };

  const WidgetInputSchema = z.object({
    type: z.enum([
      "kpi_card",
      "bar_chart",
      "line_chart",
      "bar_list",
      "donut_chart",
      "data_table",
      "timeline",
      "callout",
    ]),
    title: z.string().min(1).max(160),
    subtitle: z.string().max(300).optional(),
    unit: WidgetUnitSchema.optional().default("NONE"),
    data: z
      .record(z.string(), z.unknown())
      .describe(
        [
          "Exact shape depends on widget type:",
          "- kpi_card: { value: number, formattedValue?: string, comparisonLabel?: string }",
          "- bar_chart: { xKey: string, series: [{ key: string, label: string }], rows: Array<Record<string, string|number|null>> }",
          "- line_chart: { xKey: string, series: [{ key: string, label: string }], rows: Array<Record<string, string|number|null>>, variant?: 'line'|'area' }",
          "- bar_list: { items: [{ id: string, label: string, value: number, sharePct?: number, subtitle?: string }] }",
          "- donut_chart: { slices: [{ id: string, label: string, value: number }], centerLabel?: string }",
          "- data_table: { columns: [{ key: string, label: string, kind: 'text'|'number'|'currency'|'date'|'badge' }], rows: Array<Record<string, string|number|null>>, totalRows?: number }",
          "- timeline: { events: [{ id: string, timestamp: string, title: string, actor?: string, summary?: string, severity?: 'info'|'warning'|'error'|'success' }] }",
          "- callout: { variant: 'info'|'success'|'warning'|'destructive', body: string }",
        ].join("\n"),
      ),
  });

  return [
    defineTool({
      id: "browser.open",
      name: "browser.open",
      description:
        "Create a persistent browser session and navigate to an initial http/https URL. Returns sessionId, leaseVersion, currentUrl, pageTitle, and interactiveElements.",
      source: "browser",
      tier: "read",
      timeoutMs: 45_000,
      inputSchema: z.object({
        url: z.string().url().max(2048),
        sourceId: z.string().min(1).max(64).optional(),
      }),
      execute: async (input, ctx) => {
        if (!ctx.conversationId) {
          throw new Error("conversationId is required to open a browser");
        }
        const effectiveSourceId = input.sourceId ?? ctx.sourceId ?? undefined;
        const res = await fetch(`${apiInternalUrl}/internal/browser-sessions`, {
          method: "POST",
          headers: headers(true),
          body: JSON.stringify({
            userId: ctx.userId,
            conversationId: ctx.conversationId,
            initialUrl: input.url,
            ...(effectiveSourceId ? { sourceId: effectiveSourceId } : {}),
            controlOwner: "agent",
          }),
          signal: ctx.signal,
        });
        if (!res.ok) {
          throw new Error(
            `Failed to create browser session: HTTP ${res.status} ${await readErrorText(res)}`,
          );
        }
        const session = (await res.json()) as BrowserSession;
        let pageInfo: Record<string, unknown> = {};
        try {
          const infoRes = await execBrowserCmd(
            session.id,
            ctx,
            "get_page_info",
            {},
          );
          pageInfo = infoRes.result ?? {};
        } catch {
          // Return session metadata even if page inspection hits a transient error
        }

        return {
          sessionId: session.id,
          leaseVersion: session.leaseVersion,
          status: session.status,
          currentUrl: session.currentUrl,
          pageTitle: session.pageTitle,
          ...pageInfo,
        };
      },
    }),
    defineTool({
      id: "browser.navigate",
      name: "browser.navigate",
      description: "Navigate the active browser tab to a new http/https URL.",
      source: "browser",
      tier: "read",
      timeoutMs: 45_000,
      inputSchema: z.object({
        ...OptionalSessionSchema,
        url: z.string().url().max(2048),
        waitUntil: z
          .enum(["load", "domcontentloaded", "networkidle"])
          .optional()
          .default("domcontentloaded"),
      }),
      execute: async (input, ctx) => {
        const sessionId = resolveSessionId(input.sessionId, ctx);
        const navRes = await execBrowserCmd(sessionId, ctx, "navigate", {
          url: input.url,
          waitUntil: input.waitUntil,
        });
        return sanitizeBrowserCommandResult(navRes);
      },
    }),
    defineTool({
      id: "browser.get_page_info",
      name: "browser.get_page_info",
      description:
        "Inspect current URL, page title, tab count, and visible non-secret interactiveElements (with CSS selectors).",
      source: "browser",
      tier: "read",
      timeoutMs: 25_000,
      inputSchema: z.object({
        ...OptionalSessionSchema,
      }),
      execute: async (input, ctx) => {
        const sessionId = resolveSessionId(input.sessionId, ctx);
        const res = await execBrowserCmd(sessionId, ctx, "get_page_info", {});
        return sanitizeBrowserCommandResult(res);
      },
    }),
    defineTool({
      id: "browser.get_accessibility_tree",
      name: "browser.get_accessibility_tree",
      description:
        "Get a redacted accessibility tree snapshot of the current page (password and OTP input values are scrubbed).",
      source: "browser",
      tier: "read",
      timeoutMs: 25_000,
      inputSchema: z.object({
        ...OptionalSessionSchema,
      }),
      execute: async (input, ctx) => {
        const sessionId = resolveSessionId(input.sessionId, ctx);
        const res = await execBrowserCmd(
          sessionId,
          ctx,
          "get_accessibility_tree",
          {},
        );
        return sanitizeBrowserCommandResult(res);
      },
    }),
    defineTool({
      id: "browser.click",
      name: "browser.click",
      description:
        "Click an element by CSS/Playwright selector (or x,y coordinates), wait briefly for UI updates, and return refreshed page info and interactiveElements.",
      source: "browser",
      tier: "read",
      timeoutMs: 30_000,
      inputSchema: z.object({
        ...OptionalSessionSchema,
        selector: z.string().min(1).max(500).optional(),
        x: z.number().finite().optional(),
        y: z.number().finite().optional(),
      }),
      execute: async (input, ctx) => {
        const sessionId = resolveSessionId(input.sessionId, ctx);
        const clickPayload: Record<string, unknown> = {};
        if (input.selector) clickPayload.selector = input.selector;
        if (input.x !== undefined) clickPayload.x = input.x;
        if (input.y !== undefined) clickPayload.y = input.y;

        const clickRes = await execBrowserCmd(
          sessionId,
          ctx,
          "click",
          clickPayload,
        );
        await execBrowserCmd(sessionId, ctx, "wait", {
          durationMs: 500,
        }).catch(() => undefined);

        const infoRes = await execBrowserCmd(
          sessionId,
          ctx,
          "get_page_info",
          {},
        ).catch(() => null);

        return {
          ...sanitizeBrowserCommandResult(clickRes),
          ...(infoRes?.result ? { pageInfo: infoRes.result } : {}),
        };
      },
    }),
    defineTool({
      id: "browser.fill",
      name: "browser.fill",
      description:
        "Fill a NON-SECRET text input (like search query or filter). NEVER use this for passwords, API keys, or OTPs — use user.request_credential or user.request_otp instead.",
      source: "browser",
      tier: "read",
      timeoutMs: 25_000,
      inputSchema: z.object({
        ...OptionalSessionSchema,
        selector: z.string().min(1).max(500),
        value: z.string().max(2000),
      }),
      execute: async (input, ctx) => {
        const sessionId = resolveSessionId(input.sessionId, ctx);
        const res = await execBrowserCmd(sessionId, ctx, "fill", {
          selector: input.selector,
          value: input.value,
        });
        return sanitizeBrowserCommandResult(res);
      },
    }),
    defineTool({
      id: "browser.press",
      name: "browser.press",
      description: "Press a keyboard key (e.g. Enter, Escape, Tab).",
      source: "browser",
      tier: "read",
      timeoutMs: 20_000,
      inputSchema: z.object({
        ...OptionalSessionSchema,
        key: z.string().min(1).max(64),
        selector: z.string().min(1).max(500).optional(),
      }),
      execute: async (input, ctx) => {
        const sessionId = resolveSessionId(input.sessionId, ctx);
        const res = await execBrowserCmd(sessionId, ctx, "press", {
          key: input.key,
          ...(input.selector ? { selector: input.selector } : {}),
        });
        return sanitizeBrowserCommandResult(res);
      },
    }),
    defineTool({
      id: "browser.wait",
      name: "browser.wait",
      description:
        "Wait for a CSS selector to appear or pause for a bounded duration in milliseconds.",
      source: "browser",
      tier: "read",
      timeoutMs: 30_000,
      inputSchema: z.object({
        ...OptionalSessionSchema,
        selector: z.string().min(1).max(500).optional(),
        durationMs: z.number().int().min(50).max(10_000).optional(),
      }),
      execute: async (input, ctx) => {
        const sessionId = resolveSessionId(input.sessionId, ctx);
        const res = await execBrowserCmd(sessionId, ctx, "wait", {
          ...(input.selector ? { selector: input.selector } : {}),
          ...(input.durationMs !== undefined
            ? { durationMs: input.durationMs }
            : {}),
        });
        return sanitizeBrowserCommandResult(res);
      },
    }),
    defineTool({
      id: "browser.scroll",
      name: "browser.scroll",
      description:
        "Scroll the current browser page vertically or horizontally.",
      source: "browser",
      tier: "read",
      timeoutMs: 20_000,
      inputSchema: z.object({
        ...OptionalSessionSchema,
        deltaX: z.number().finite().optional().default(0),
        deltaY: z.number().finite().optional().default(600),
      }),
      execute: async (input, ctx) => {
        const sessionId = resolveSessionId(input.sessionId, ctx);
        const res = await execBrowserCmd(sessionId, ctx, "scroll", {
          deltaX: input.deltaX,
          deltaY: input.deltaY,
        });
        return sanitizeBrowserCommandResult(res);
      },
    }),
    defineTool({
      id: "browser.screenshot",
      name: "browser.screenshot",
      description:
        "Capture a screenshot artifact of the current page and return its metadata/artifactId.",
      source: "browser",
      tier: "read",
      timeoutMs: 30_000,
      inputSchema: z.object({
        ...OptionalSessionSchema,
        fullPage: z.boolean().optional().default(false),
      }),
      execute: async (input, ctx) => {
        const sessionId = resolveSessionId(input.sessionId, ctx);
        const res = await execBrowserCmd(sessionId, ctx, "screenshot", {
          fullPage: input.fullPage,
          format: "png",
        });
        return sanitizeBrowserCommandResult(res);
      },
    }),
    defineTool({
      id: "browser.list_pages",
      name: "browser.list_pages",
      description: "List all open tabs/pages in the active browser session.",
      source: "browser",
      tier: "read",
      timeoutMs: 20_000,
      inputSchema: z.object({
        ...OptionalSessionSchema,
      }),
      execute: async (input, ctx) => {
        const sessionId = resolveSessionId(input.sessionId, ctx);
        const res = await execBrowserCmd(sessionId, ctx, "list_pages", {});
        return sanitizeBrowserCommandResult(res);
      },
    }),
    defineTool({
      id: "browser.switch_page",
      name: "browser.switch_page",
      description:
        "Switch to another open tab by pageId, or create a new tab with createNew=true.",
      source: "browser",
      tier: "read",
      timeoutMs: 30_000,
      inputSchema: z.object({
        ...OptionalSessionSchema,
        pageId: z.string().min(1).max(128).optional(),
        createNew: z.boolean().optional().default(false),
        url: z.string().url().max(2048).optional(),
      }),
      execute: async (input, ctx) => {
        const sessionId = resolveSessionId(input.sessionId, ctx);
        const res = await execBrowserCmd(sessionId, ctx, "switch_page", {
          ...(input.pageId ? { pageId: input.pageId } : {}),
          createNew: input.createNew,
          ...(input.url ? { url: input.url } : {}),
        });
        return sanitizeBrowserCommandResult(res);
      },
    }),
    defineTool({
      id: "browser.list_network_endpoints",
      name: "browser.list_network_endpoints",
      description:
        "List GET JSON API endpoints passively captured while browsing the current session (includes pathname, queryKeys, topLevelKeys, detectedItemsPath, itemCount, and sampleKeys). Call this during source mapping and save discovered endpoints into workspace.save_source_map so future queries skip the browser.",
      source: "browser",
      tier: "read",
      timeoutMs: 10_000,
      inputSchema: z.object({
        ...OptionalSessionSchema,
        sameOriginOnly: z.boolean().optional().default(true),
        pathPrefix: z.string().min(1).max(256).optional(),
      }),
      execute: async (input, ctx) => {
        const sessionId = resolveSessionId(input.sessionId, ctx);
        const res = await execBrowserCmd(
          sessionId,
          ctx,
          "list_network_endpoints",
          {
            sameOriginOnly: input.sameOriginOnly,
            ...(input.pathPrefix ? { pathPrefix: input.pathPrefix } : {}),
          },
        );
        return sanitizeBrowserCommandResult(res);
      },
    }),
    defineTool({
      id: "browser.extract_table",
      name: "browser.extract_table",
      description:
        "Deterministically extract structured HTML tables (headers, row objects, rowCount, pagination summary, next/prev links) from the current browser page in one call. Prefer this over parsing large accessibility trees for tabular data.",
      source: "browser",
      tier: "read",
      timeoutMs: 15_000,
      inputSchema: z.object({
        ...OptionalSessionSchema,
        selector: z.string().min(1).max(500).optional(),
        maxRows: z.number().int().positive().max(500).optional().default(200),
        includeLinks: z.boolean().optional().default(false),
      }),
      execute: async (input, ctx) => {
        const sessionId = resolveSessionId(input.sessionId, ctx);
        const res = await execBrowserCmd(sessionId, ctx, "extract_table", {
          ...(input.selector ? { selector: input.selector } : {}),
          maxRows: input.maxRows,
          includeLinks: input.includeLinks,
        });
        return sanitizeBrowserCommandResult(res);
      },
    }),
    defineTool({
      id: "browser.fetch_json",
      name: "browser.fetch_json",
      description:
        "Perform a strictly read-only GET JSON request using the active browser session's cookies/context (supports same-origin and captured API origins). Use when a JSON API exists and needs browser-session auth.",
      source: "browser",
      tier: "read",
      timeoutMs: 25_000,
      inputSchema: z.object({
        ...OptionalSessionSchema,
        url: z.string().min(1).max(2048),
        query: z
          .record(z.string(), z.union([z.string(), z.number(), z.boolean()]))
          .optional(),
      }),
      execute: async (input, ctx) => {
        const sessionId = resolveSessionId(input.sessionId, ctx);
        const res = await execBrowserCmd(sessionId, ctx, "fetch_json", {
          url: input.url,
          ...(input.query ? { query: input.query } : {}),
        });
        return sanitizeBrowserCommandResult(res);
      },
    }),
    defineTool({
      id: "source.save_auth_state",
      name: "source.save_auth_state",
      description:
        "Persist the authenticated browser session's encrypted cookies onto the target source so future runs can query JSON APIs without opening a browser and restore login automatically.",
      source: "internal",
      tier: "read",
      timeoutMs: 15_000,
      inputSchema: z.object({
        sourceId: z.string().min(1).max(64).optional(),
        ...OptionalSessionSchema,
      }),
      execute: async (input, ctx) => {
        const sourceId = input.sourceId ?? ctx.sourceId;
        if (!sourceId) {
          throw new Error("sourceId is required to save auth state");
        }
        const sessionId = resolveSessionId(input.sessionId, ctx);
        const res = await fetch(
          `${apiInternalUrl}/internal/sources/${encodeURIComponent(sourceId)}/save-auth-state`,
          {
            method: "POST",
            headers: headers(true),
            body: JSON.stringify({
              userId: ctx.userId,
              browserSessionId: sessionId,
            }),
            signal: ctx.signal,
          },
        );
        if (!res.ok) {
          throw new Error(
            `Failed to save source auth state: HTTP ${res.status} ${await readErrorText(res)}`,
          );
        }
        return (await res.json()) as Record<string, unknown>;
      },
    }),
    defineTool({
      id: "source.query_data",
      name: "source.query_data",
      description:
        "FAST PATH (NO BROWSER): Execute a strictly read-only GET JSON query directly against a source using its saved encrypted session cookies. Supports automatic pagination and server-side filtering, ISO/Jalali date bucketing, and aggregation (count, sum, avg, min, max). Always try this before opening a browser for mapped JSON API endpoints.",
      source: "internal",
      tier: "read",
      timeoutMs: 30_000,
      inputSchema: z.object({
        sourceId: z.string().min(1).max(64).optional(),
        path: z.string().min(1).max(2048),
        query: z
          .record(z.string(), z.union([z.string(), z.number(), z.boolean()]))
          .optional(),
        pagination: SourceQueryPaginationSchema.optional(),
        aggregate: AggregateSpecSchema.optional(),
      }),
      execute: async (input, ctx) => {
        const sourceId = input.sourceId ?? ctx.sourceId;
        if (!sourceId) {
          throw new Error("sourceId is required for source.query_data");
        }
        const res = await fetch(
          `${apiInternalUrl}/internal/sources/${encodeURIComponent(sourceId)}/query`,
          {
            method: "POST",
            headers: headers(true),
            body: JSON.stringify({
              userId: ctx.userId,
              path: input.path,
              ...(input.query ? { query: input.query } : {}),
              ...(input.pagination ? { pagination: input.pagination } : {}),
              ...(input.aggregate ? { aggregate: input.aggregate } : {}),
            }),
            signal: ctx.signal,
          },
        );
        if (!res.ok) {
          throw new Error(
            `source.query_data failed: HTTP ${res.status} ${await readErrorText(res)}`,
          );
        }
        return (await res.json()) as SourceQueryResponse &
          Record<string, unknown>;
      },
    }),
    defineTool({
      id: "workspace.list_sources",
      name: "workspace.list_sources",
      description:
        "List all registered data sources for the current user in Buildup.",
      source: "internal",
      tier: "read",
      timeoutMs: 10_000,
      inputSchema: z.object({}),
      execute: async (_input, ctx) => {
        const res = await fetch(
          `${apiInternalUrl}/internal/sources?userId=${encodeURIComponent(ctx.userId)}`,
          {
            method: "GET",
            headers: headers(false),
            signal: ctx.signal,
          },
        );
        if (!res.ok) {
          throw new Error(
            `Failed to list sources: HTTP ${res.status} ${await readErrorText(res)}`,
          );
        }
        const sources = (await res.json()) as SourceSummary[];
        return { sources, count: sources.length };
      },
    }),
    defineTool({
      id: "workspace.get_source_map",
      name: "workspace.get_source_map",
      description:
        "Read the saved feature map (routes, query filters, backing JSON API endpoints, capabilities with itemsPath, and docs) for a registered data source. Call this after workspace.list_sources when source details are not already in the system prompt, before opening a browser.",
      source: "internal",
      tier: "read",
      timeoutMs: 10_000,
      inputSchema: z.object({
        sourceId: z.string().min(1).max(64).optional(),
      }),
      execute: async (input, ctx) => {
        const sourceId = input.sourceId ?? ctx.sourceId;
        if (!sourceId) {
          throw new Error("sourceId is required for workspace.get_source_map");
        }
        const res = await fetch(
          `${apiInternalUrl}/internal/sources/${encodeURIComponent(sourceId)}/manifest?userId=${encodeURIComponent(ctx.userId)}`,
          {
            method: "GET",
            headers: headers(false),
            signal: ctx.signal,
          },
        );
        if (!res.ok) {
          throw new Error(
            `Failed to load source map: HTTP ${res.status} ${await readErrorText(res)}`,
          );
        }
        const manifest = (await res.json()) as SourceManifest;
        return {
          sourceId: manifest.sourceId,
          version: manifest.version,
          baseUrl: manifest.baseUrl,
          routes: manifest.routes,
          capabilities: manifest.capabilities,
          docs: manifest.docs,
        };
      },
    }),
    defineTool({
      id: "workspace.list_pages",
      name: "workspace.list_pages",
      description: "List all dashboard output pages owned by the current user.",
      source: "internal",
      tier: "read",
      timeoutMs: 10_000,
      inputSchema: z.object({}),
      execute: async (_input, ctx) => {
        const res = await fetch(
          `${apiInternalUrl}/internal/pages?userId=${encodeURIComponent(ctx.userId)}`,
          {
            method: "GET",
            headers: headers(false),
            signal: ctx.signal,
          },
        );
        if (!res.ok) {
          throw new Error(
            `Failed to list pages: HTTP ${res.status} ${await readErrorText(res)}`,
          );
        }
        const pages = (await res.json()) as DashboardPage[];
        return { pages, count: pages.length };
      },
    }),
    defineTool({
      id: "workspace.add_source",
      name: "workspace.add_source",
      description:
        "Register a dynamic external web source in Buildup so output dashboard pages can be created for it.",
      source: "internal",
      tier: "read",
      timeoutMs: 15_000,
      inputSchema: z.object({
        id: z
          .string()
          .trim()
          .toLowerCase()
          .regex(/^[a-z0-9][a-z0-9_-]{1,63}$/)
          .optional(),
        name: LocalizedTextSchema,
        baseUrl: z.string().url().max(2048),
        authType: SourceAuthTypeSchema.optional().default("user_pass"),
        status: SourceStatusSchema.optional().default("live"),
      }),
      execute: async (input, ctx) => {
        const res = await fetch(`${apiInternalUrl}/internal/sources`, {
          method: "POST",
          headers: headers(true),
          body: JSON.stringify({
            ...input,
            userId: ctx.userId,
          }),
          signal: ctx.signal,
        });
        if (!res.ok) {
          throw new Error(
            `Failed to add source: HTTP ${res.status} ${await readErrorText(res)}`,
          );
        }
        const source = (await res.json()) as SourceSummary;
        return { source };
      },
    }),
    defineTool({
      id: "workspace.save_source_map",
      name: "workspace.save_source_map",
      description:
        "Persist the discovered feature map (routes, navigation sections, query/filter parameters, read-only capabilities, and brief doc summaries) onto a registered source so future questions and the Source Inspector can reuse it.",
      source: "internal",
      tier: "read",
      timeoutMs: 15_000,
      inputSchema: z.object({
        sourceId: z.string().min(1).max(64),
        manifestVersion: z.string().trim().min(1).max(32).optional(),
        routes: z.array(SiteMapRouteSchema).max(100).default([]),
        capabilities: z.array(CapabilityDefinitionSchema).max(100).default([]),
        docs: z.array(SourceDocEntrySchema).max(50).default([]),
      }),
      execute: async (input, ctx) => {
        const res = await fetch(
          `${apiInternalUrl}/internal/sources/${encodeURIComponent(input.sourceId)}/map`,
          {
            method: "PUT",
            headers: headers(true),
            body: JSON.stringify({
              userId: ctx.userId,
              ...(input.manifestVersion
                ? { manifestVersion: input.manifestVersion }
                : {}),
              routes: input.routes,
              capabilities: input.capabilities,
              docs: input.docs,
            }),
            signal: ctx.signal,
          },
        );
        if (!res.ok) {
          throw new Error(
            `Failed to save source map: HTTP ${res.status} ${await readErrorText(res)}`,
          );
        }
        const manifest = (await res.json()) as SourceManifest;
        return {
          sourceId: manifest.sourceId,
          manifestVersion: manifest.version,
          routeCount: manifest.routes.length,
          capabilityCount: manifest.capabilities.length,
          docCount: manifest.docs.length,
        };
      },
    }),
    defineTool({
      id: "workspace.create_output_page",
      name: "workspace.create_output_page",
      description:
        "Create a dashboard output page linked to a registered sourceId and pin grounded widgets (kpi_card, bar_chart, line_chart, bar_list, donut_chart, data_table, timeline, callout) onto it.",
      source: "internal",
      tier: "read",
      timeoutMs: 25_000,
      inputSchema: z.object({
        sourceId: z.string().min(1).max(64),
        title: z.string().min(1).max(120),
        slug: z.string().min(1).max(80),
        locale: LocaleSchema.optional().default("fa"),
        widgets: z.array(WidgetInputSchema).min(1).max(12),
      }),
      execute: async (input, ctx) => {
        const asOf = new Date().toISOString();
        const validatedSpecs = input.widgets.map((widget, idx) => {
          const parsed = WidgetSpecSchema.safeParse({
            id: `draft-${idx}-${randomUUID().slice(0, 6)}`,
            type: widget.type,
            title: widget.title,
            ...(widget.subtitle ? { subtitle: widget.subtitle } : {}),
            locale: input.locale,
            unit: widget.unit,
            sourceRef: {
              sourceId: input.sourceId,
              capabilityId: "browser.live_extract",
              manifestVersion: "1.0.0",
              dataMode: "live",
              asOf,
            },
            data: widget.data,
          });
          if (!parsed.success) {
            const issues = parsed.error.issues
              .map((issue) => `${issue.path.join(".")}: ${issue.message}`)
              .join("; ");
            throw new Error(
              `Invalid widget #${idx + 1} ("${widget.title}", type="${widget.type}"): ${issues}`,
            );
          }
          return parsed.data;
        });

        let slug = normalizeSlug(input.slug);
        let pageRes = await fetch(`${apiInternalUrl}/internal/pages`, {
          method: "POST",
          headers: headers(true),
          body: JSON.stringify({
            userId: ctx.userId,
            sourceId: input.sourceId,
            title: input.title,
            slug,
          }),
          signal: ctx.signal,
        });

        if (pageRes.status === 409) {
          slug = `${slug.slice(0, 56)}-${randomUUID().slice(0, 6)}`;
          pageRes = await fetch(`${apiInternalUrl}/internal/pages`, {
            method: "POST",
            headers: headers(true),
            body: JSON.stringify({
              userId: ctx.userId,
              sourceId: input.sourceId,
              title: input.title,
              slug,
            }),
            signal: ctx.signal,
          });
        }

        if (!pageRes.ok) {
          throw new Error(
            `Failed to create output page: HTTP ${pageRes.status} ${await readErrorText(pageRes)}`,
          );
        }
        const page = (await pageRes.json()) as DashboardPage;

        const pinnedWidgets: Array<{
          id: string;
          type: string;
          title: string;
        }> = [];
        for (let i = 0; i < validatedSpecs.length; i += 1) {
          const spec = validatedSpecs[i];
          if (!spec) continue;
          const pinRes = await fetch(
            `${apiInternalUrl}/internal/pages/${encodeURIComponent(page.id)}/widgets`,
            {
              method: "POST",
              headers: headers(true),
              body: JSON.stringify({
                userId: ctx.userId,
                spec,
                queryParams: { sourceId: input.sourceId },
                position: i,
              }),
              signal: ctx.signal,
            },
          );
          if (!pinRes.ok) {
            throw new Error(
              `Failed to pin widget "${spec.title}": HTTP ${pinRes.status} ${await readErrorText(pinRes)}`,
            );
          }
          const pinned = (await pinRes.json()) as {
            id: string;
            spec: { type: string; title: string };
          };
          pinnedWidgets.push({
            id: pinned.id,
            type: pinned.spec.type,
            title: pinned.spec.title,
          });
        }

        return {
          pageId: page.id,
          slug: page.slug,
          title: page.title,
          sourceId: page.sourceId,
          webPath: `/workspace/pages/${page.slug}`,
          widgetCount: pinnedWidgets.length,
          widgets: pinnedWidgets,
        };
      },
    }),
  ];
}
