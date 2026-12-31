import {
  aggregateRecords,
  getValueByPath,
  type SourceQueryRequest,
  type SourceQueryResponse,
} from "@buildup/shared";
import { BadRequestException, Injectable, Logger } from "@nestjs/common";

import { validateExternalBaseUrl } from "../common/url-guard.js";
import { AppConfigService } from "../config/config.module.js";
import { DbService } from "../db/db.service.js";
import { readAuditLogs } from "../db/schema.js";
import { SourcesService } from "./sources.service.js";

const MAX_RESPONSE_BYTES = 5 * 1024 * 1024;
const MAX_AGGREGATED_ITEMS = 5_000;
const MAX_RETURNED_ITEMS = 250;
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

export interface StorageStateCookie {
  name: string;
  value: string;
  domain: string;
  path?: string;
  expires?: number;
  secure?: boolean;
}

export interface StorageStateLike {
  cookies?: StorageStateCookie[];
}

/**
 * Build aRFC 6265 Cookie header matching a target URL from a Playwright storageState.
 * Only sends unexpired, domain/path/scheme-matched cookies.
 */
export function buildCookieHeaderForUrl(
  storageState: StorageStateLike | null,
  targetUrl: URL,
  nowEpochSeconds = Date.now() / 1000,
): string | null {
  const cookies = storageState?.cookies;
  if (!Array.isArray(cookies) || cookies.length === 0) {
    return null;
  }
  const hostname = targetUrl.hostname.toLowerCase();
  const pathname = targetUrl.pathname || "/";
  const isHttps = targetUrl.protocol === "https:";

  const pairs: string[] = [];
  for (const cookie of cookies) {
    if (!cookie?.name || typeof cookie.value !== "string") {
      continue;
    }
    if (
      typeof cookie.expires === "number" &&
      cookie.expires > 0 &&
      cookie.expires <= nowEpochSeconds
    ) {
      continue;
    }
    if (cookie.secure && !isHttps) {
      continue;
    }
    const rawDomain = (cookie.domain ?? "").toLowerCase();
    if (!rawDomain) {
      continue;
    }
    const normalizedDomain = rawDomain.startsWith(".")
      ? rawDomain.slice(1)
      : rawDomain;
    const domainMatches = rawDomain.startsWith(".")
      ? hostname === normalizedDomain ||
        hostname.endsWith(`.${normalizedDomain}`)
      : hostname === normalizedDomain;
    if (!domainMatches) {
      continue;
    }
    const cookiePath = cookie.path || "/";
    if (
      cookiePath !== "/" &&
      pathname !== cookiePath &&
      !pathname.startsWith(
        cookiePath.endsWith("/") ? cookiePath : `${cookiePath}/`,
      )
    ) {
      continue;
    }
    pairs.push(`${cookie.name}=${cookie.value}`);
  }
  return pairs.length > 0 ? pairs.join("; ") : null;
}

export function extractArrayFromPayload(
  payload: unknown,
  explicitPath?: string,
): { items: Array<Record<string, unknown>> | null; itemsPath: string | null } {
  const toRecordArray = (
    val: unknown,
  ): Array<Record<string, unknown>> | null => {
    if (!Array.isArray(val)) {
      return null;
    }
    const out: Array<Record<string, unknown>> = [];
    for (const item of val) {
      if (item && typeof item === "object" && !Array.isArray(item)) {
        out.push(item as Record<string, unknown>);
      }
    }
    return out;
  };

  if (explicitPath) {
    if (explicitPath === "$") {
      const items = toRecordArray(payload);
      return { items, itemsPath: items ? "$" : null };
    }
    const resolved = getValueByPath(payload, explicitPath);
    const items = toRecordArray(resolved);
    return { items, itemsPath: items ? explicitPath : null };
  }

  if (Array.isArray(payload)) {
    const items = toRecordArray(payload);
    return { items, itemsPath: items ? "$" : null };
  }

  if (!payload || typeof payload !== "object") {
    return { items: null, itemsPath: null };
  }
  const obj = payload as Record<string, unknown>;
  for (const key of COMMON_ARRAY_KEYS) {
    const val = obj[key];
    if (Array.isArray(val)) {
      return { items: toRecordArray(val), itemsPath: key };
    }
    if (val && typeof val === "object" && !Array.isArray(val)) {
      const nested = val as Record<string, unknown>;
      for (const innerKey of COMMON_ARRAY_KEYS) {
        const inner = nested[innerKey];
        if (Array.isArray(inner)) {
          return {
            items: toRecordArray(inner),
            itemsPath: `${key}.${innerKey}`,
          };
        }
      }
    }
  }
  return { items: null, itemsPath: null };
}

function detectHasMore(
  payload: unknown,
  currentPage: number,
  pageItemCount: number,
  expectedLimit?: number,
): boolean {
  if (pageItemCount === 0) {
    return false;
  }
  if (payload && typeof payload === "object" && !Array.isArray(payload)) {
    const obj = payload as Record<string, unknown>;
    const meta =
      obj.meta && typeof obj.meta === "object" && !Array.isArray(obj.meta)
        ? (obj.meta as Record<string, unknown>)
        : obj.pagination &&
            typeof obj.pagination === "object" &&
            !Array.isArray(obj.pagination)
          ? (obj.pagination as Record<string, unknown>)
          : obj;

    if (typeof meta.hasMore === "boolean") {
      return meta.hasMore;
    }
    if (typeof meta.has_more === "boolean") {
      return meta.has_more;
    }
    if (typeof meta.totalPages === "number") {
      return currentPage < meta.totalPages;
    }
    if (typeof meta.total_pages === "number") {
      return currentPage < meta.total_pages;
    }
    if (typeof meta.last_page === "number") {
      return currentPage < meta.last_page;
    }
    if (
      typeof meta.total === "number" &&
      typeof (meta.pageSize ?? meta.limit ?? meta.per_page ?? expectedLimit) ===
        "number"
    ) {
      const perPage = Number(
        meta.pageSize ?? meta.limit ?? meta.per_page ?? expectedLimit,
      );
      if (perPage > 0) {
        return currentPage * perPage < meta.total;
      }
    }
  }
  if (expectedLimit && expectedLimit > 0) {
    return pageItemCount >= expectedLimit;
  }
  return false;
}

@Injectable()
export class SourceQueryService {
  private readonly logger = new Logger(SourceQueryService.name);

  constructor(
    private readonly dbService: DbService,
    private readonly configService: AppConfigService,
    private readonly sourcesService: SourcesService,
  ) {}

  async querySource(
    userId: string,
    idOrSlug: string,
    req: SourceQueryRequest,
  ): Promise<SourceQueryResponse> {
    const start = performance.now();
    const source = await this.sourcesService.findSourceRow(userId, idOrSlug);
    if (!source) {
      throw new BadRequestException(`Source "${idOrSlug}" not found`);
    }

    const baseUrlObj = new URL(source.baseUrl);
    let targetUrlObj: URL;
    try {
      targetUrlObj = new URL(req.path, source.baseUrl);
    } catch {
      throw new BadRequestException(`Invalid source query path "${req.path}"`);
    }

    // Strict same-origin lock: saved cookies are never sent to another host.
    if (targetUrlObj.origin !== baseUrlObj.origin) {
      throw new BadRequestException(
        `Source query must stay on source origin "${baseUrlObj.origin}"`,
      );
    }

    if (req.query) {
      for (const [k, v] of Object.entries(req.query)) {
        targetUrlObj.searchParams.set(k, String(v));
      }
    }

    const safeBaseUrlStr = await validateExternalBaseUrl(
      targetUrlObj.toString(),
      {
        allowPrivate: this.configService.allowPrivateBrowserUrls,
      },
    );
    const safeBaseUrl = new URL(safeBaseUrlStr);

    const storageState = (await this.sourcesService.getDecryptedAuthState(
      userId,
      source.id,
    )) as StorageStateLike | null;

    const cookieHeader = buildCookieHeaderForUrl(storageState, safeBaseUrl);
    const pagination = req.pagination;
    const maxPages = pagination ? pagination.maxPages : 1;
    const startPage = pagination ? pagination.startPage : 1;

    const collectedItems: Array<Record<string, unknown>> = [];
    let pagesFetched = 0;
    let truncated = false;
    let detectedItemsPath: string | null = pagination?.itemsPath ?? null;
    let lastHttpStatus: number | null = null;
    let lastContentType: string | null = null;
    let lastUrl = safeBaseUrl.toString();
    let singlePayload: unknown;

    for (let i = 0; i < maxPages; i += 1) {
      const pageNum = startPage + i;
      const pageUrl = new URL(safeBaseUrl.toString());
      if (pagination) {
        pageUrl.searchParams.set(pagination.pageParam, String(pageNum));
        if (pagination.limitParam && pagination.limit !== undefined) {
          pageUrl.searchParams.set(
            pagination.limitParam,
            String(pagination.limit),
          );
        }
      }
      lastUrl = pageUrl.toString();

      let response: Response;
      try {
        response = await fetch(lastUrl, {
          method: "GET",
          redirect: "manual",
          headers: {
            accept: "application/json",
            ...(cookieHeader ? { cookie: cookieHeader } : {}),
          },
          signal: AbortSignal.timeout(req.timeoutMs),
        });
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        await this.recordAudit(userId, source.id, req.path, start, "live");
        return {
          ok: false,
          status: "network_error",
          httpStatus: null,
          url: lastUrl,
          contentType: null,
          pagesFetched,
          truncated: false,
          itemsPath: detectedItemsPath,
          itemCount: null,
          error: message,
        };
      }

      lastHttpStatus = response.status;
      lastContentType = response.headers.get("content-type");

      if (lastHttpStatus === 401 || lastHttpStatus === 403) {
        await this.recordAudit(userId, source.id, req.path, start, "live");
        return {
          ok: false,
          status: "needs_reauth",
          httpStatus: lastHttpStatus,
          url: lastUrl,
          contentType: lastContentType,
          pagesFetched,
          truncated: false,
          itemsPath: detectedItemsPath,
          itemCount: null,
          error: `Upstream returned HTTP ${lastHttpStatus}; authenticate in browser first.`,
        };
      }

      if (lastHttpStatus >= 300 && lastHttpStatus < 400) {
        const location = response.headers.get("location") ?? "";
        await this.recordAudit(userId, source.id, req.path, start, "live");
        return {
          ok: false,
          status: "needs_reauth",
          httpStatus: lastHttpStatus,
          url: lastUrl,
          contentType: lastContentType,
          pagesFetched,
          truncated: false,
          itemsPath: detectedItemsPath,
          itemCount: null,
          error: `Upstream redirected (${lastHttpStatus}) to "${location}".`,
        };
      }

      if (lastHttpStatus < 200 || lastHttpStatus >= 300) {
        await this.recordAudit(userId, source.id, req.path, start, "live");
        return {
          ok: false,
          status: "http_error",
          httpStatus: lastHttpStatus,
          url: lastUrl,
          contentType: lastContentType,
          pagesFetched,
          truncated: false,
          itemsPath: detectedItemsPath,
          itemCount: null,
          error: `Upstream returned HTTP ${lastHttpStatus}`,
        };
      }

      const rawText = await response.text();
      if (rawText.length > MAX_RESPONSE_BYTES) {
        await this.recordAudit(userId, source.id, req.path, start, "live");
        return {
          ok: false,
          status: "http_error",
          httpStatus: lastHttpStatus,
          url: lastUrl,
          contentType: lastContentType,
          pagesFetched,
          truncated: true,
          itemsPath: detectedItemsPath,
          itemCount: null,
          error: "Response exceeded maximum allowed size (5 MB)",
        };
      }

      if (!lastContentType?.toLowerCase().includes("application/json")) {
        await this.recordAudit(userId, source.id, req.path, start, "live");
        return {
          ok: false,
          status: "not_json",
          httpStatus: lastHttpStatus,
          url: lastUrl,
          contentType: lastContentType,
          pagesFetched,
          truncated: false,
          itemsPath: detectedItemsPath,
          itemCount: null,
          error: `Expected JSON response but received "${lastContentType ?? "unknown"}"`,
        };
      }

      let parsed: unknown;
      try {
        parsed = JSON.parse(rawText);
      } catch {
        await this.recordAudit(userId, source.id, req.path, start, "live");
        return {
          ok: false,
          status: "not_json",
          httpStatus: lastHttpStatus,
          url: lastUrl,
          contentType: lastContentType,
          pagesFetched,
          truncated: false,
          itemsPath: detectedItemsPath,
          itemCount: null,
          error: "Response body was not valid JSON",
        };
      }

      pagesFetched += 1;
      singlePayload = parsed;

      const extracted = extractArrayFromPayload(
        parsed,
        detectedItemsPath ?? undefined,
      );
      if (extracted.items) {
        detectedItemsPath = extracted.itemsPath;
        for (const item of extracted.items) {
          if (collectedItems.length >= MAX_AGGREGATED_ITEMS) {
            truncated = true;
            break;
          }
          collectedItems.push(item);
        }
        if (truncated) {
          break;
        }
        if (
          pagination &&
          detectHasMore(
            parsed,
            pageNum,
            extracted.items.length,
            pagination.limit,
          )
        ) {
          continue;
        }
      }
      break;
    }

    await this.recordAudit(userId, source.id, req.path, start, "live");

    if (req.aggregate) {
      const agg = aggregateRecords(collectedItems, req.aggregate);
      return {
        ok: true,
        status: "ok",
        httpStatus: lastHttpStatus,
        url: lastUrl,
        contentType: lastContentType,
        pagesFetched,
        truncated,
        itemsPath: detectedItemsPath,
        itemCount: collectedItems.length,
        aggregation: agg as unknown as Record<string, unknown>,
      };
    }

    if (detectedItemsPath) {
      const itemsTruncated =
        truncated || collectedItems.length > MAX_RETURNED_ITEMS;
      return {
        ok: true,
        status: "ok",
        httpStatus: lastHttpStatus,
        url: lastUrl,
        contentType: lastContentType,
        pagesFetched,
        truncated: itemsTruncated,
        itemsPath: detectedItemsPath,
        itemCount: collectedItems.length,
        items: collectedItems.slice(0, MAX_RETURNED_ITEMS),
      };
    }

    return {
      ok: true,
      status: "ok",
      httpStatus: lastHttpStatus,
      url: lastUrl,
      contentType: lastContentType,
      pagesFetched,
      truncated,
      itemsPath: null,
      itemCount: null,
      data: singlePayload,
    };
  }

  private async recordAudit(
    userId: string,
    sourceId: string,
    capabilityId: string,
    startMs: number,
    dataMode: string,
  ): Promise<void> {
    try {
      await this.dbService.db.insert(readAuditLogs).values({
        userId,
        sourceId,
        capabilityId: capabilityId.slice(0, 128),
        params: {},
        dataMode,
        durationMs: Math.max(0, Math.round(performance.now() - startMs)),
      });
    } catch (err) {
      this.logger.warn(
        `Failed to record read audit log: ${err instanceof Error ? err.message : String(err)}`,
      );
    }
  }
}
