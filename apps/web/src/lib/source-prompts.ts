import type { Locale, SourceSummary } from "@buildup/shared";

/**
 * Safely decodes a URL path segment without throwing on malformed percent-encoding.
 */
export function safeDecodePathSegment(value: string): string {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

/**
 * Normalizes a user-entered source URL by trimming whitespace and prepending
 * `https://` when no scheme is provided (e.g. `app.example.com/finance`).
 */
export function normalizeSourceUrlInput(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return "";
  if (/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(trimmed)) {
    return trimmed;
  }
  if (/^\/\//.test(trimmed)) {
    return `https:${trimmed}`;
  }
  return `https://${trimmed}`;
}

export function isValidHttpUrl(raw: string): boolean {
  const normalized = normalizeSourceUrlInput(raw);
  if (!normalized) return false;
  try {
    const parsed = new URL(normalized);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
      return false;
    }
    return Boolean(
      parsed.hostname &&
        (parsed.hostname === "localhost" ||
          parsed.hostname.includes(".") ||
          parsed.hostname.includes(":")),
    );
  } catch {
    return false;
  }
}

/**
 * Clean, human-readable message shown in the conversation bubble when
 * connecting a source. Technical metadata (`sourceId`, `baseUrl`, `authType`)
 * is passed separately via `StartRunOptions.sourceId` and injected into the
 * agent system context server-side.
 */
export function buildSourceConnectPrompt(
  source: SourceSummary,
  locale: Locale,
): string {
  const name = source.name[locale] || source.name.fa || source.name.en;
  return locale === "fa"
    ? `لطفاً به منبع «${name}» متصل شو، بخش‌ها، مسیرها و فیلترهای اصلی آن را بررسی کن و نقشه ویژگی‌های منبع را ذخیره کن، سپس خلاصه آنچه یافتی و چند پیشنهاد برای سوال یا داشبورد بده.`
    : `Please connect to "${name}", inspect its main sections, routes, and filters, save the source feature map, and summarize what you found with a few suggested questions or dashboard ideas.`;
}
