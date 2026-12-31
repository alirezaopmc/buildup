import { z } from "zod";

const PERSIAN_DIGIT_MAP: Record<string, string> = {
  "۰": "0",
  "۱": "1",
  "۲": "2",
  "۳": "3",
  "۴": "4",
  "۵": "5",
  "۶": "6",
  "۷": "7",
  "۸": "8",
  "۹": "9",
  "٠": "0",
  "١": "1",
  "٢": "2",
  "٣": "3",
  "٤": "4",
  "٥": "5",
  "٦": "6",
  "٧": "7",
  "٨": "8",
  "٩": "9",
};

/**
 * Normalize Persian/Arabic digits, decimal/thousands separators, and minus signs
 * to ASCII digits so numeric/date aggregation works consistently across locales.
 */
export function normalizeDigits(input: string): string {
  let out = "";
  for (const ch of input) {
    out += PERSIAN_DIGIT_MAP[ch] ?? ch;
  }
  return out
    .replace(/\u066C|\u060C/g, ",") // Arabic thousands / comma
    .replace(/\u066B/g, ".") // Arabic decimal separator
    .replace(/\u2212|\u2013|\u2014/g, "-") // Unicode minus / dashes
    .replace(/[\u200C\u200E\u200F\u202A-\u202E]/g, ""); // ZWNJ / BiDi controls
}

/**
 * Parse a localized numeric value (supporting numbers, Persian/Arabic digits,
 * thousands commas, currency suffixes like "تومان", and parentheses negatives).
 */
export function parseLocalizedNumber(value: unknown): number | null {
  if (typeof value === "number") {
    return Number.isFinite(value) ? value : null;
  }
  if (typeof value !== "string") {
    return null;
  }
  const normalized = normalizeDigits(value).trim();
  if (!normalized) {
    return null;
  }
  const isParenNegative =
    normalized.startsWith("(") && normalized.endsWith(")");
  const candidate = isParenNegative ? normalized.slice(1, -1) : normalized;
  const match = candidate.match(/[-+]?\d[\d,]*(?:\.\d+)?/);
  if (!match) {
    return null;
  }
  const cleaned = match[0].replace(/,/g, "");
  const num = Number(cleaned);
  if (!Number.isFinite(num)) {
    return null;
  }
  return isParenNegative ? -Math.abs(num) : num;
}

export function getValueByPath(record: unknown, path: string): unknown {
  if (!path) {
    return record;
  }
  const segments = path.split(".").filter(Boolean);
  let current: unknown = record;
  for (const segment of segments) {
    if (current === null || current === undefined) {
      return undefined;
    }
    if (Array.isArray(current)) {
      const idx = Number(segment);
      if (!Number.isInteger(idx) || idx < 0 || idx >= current.length) {
        return undefined;
      }
      current = current[idx];
      continue;
    }
    if (typeof current === "object") {
      current = (current as Record<string, unknown>)[segment];
      continue;
    }
    return undefined;
  }
  return current;
}

export const DateGranularitySchema = z.enum(["day", "week", "month"]);
export type DateGranularity = z.infer<typeof DateGranularitySchema>;

/**
 * Bucket either an ISO date string (YYYY-MM-DD...) or a Jalali date string
 * (YYYY/MM/DD or YYYY-MM-DD) into day, week (ISO week start or YYYY-MM-DD),
 * or month (YYYY-MM / YYYY/MM) without relying on timezone shifts.
 */
export function bucketDateValue(
  raw: unknown,
  granularity: DateGranularity,
): string {
  if (raw === null || raw === undefined) {
    return "(missing)";
  }
  const normalized = normalizeDigits(String(raw)).trim();
  if (!normalized) {
    return "(missing)";
  }

  // Match YYYY-MM-DD or YYYY/MM/DD (supports both Gregorian & Jalali)
  const dateMatch = normalized.match(/^(\d{4})([-/.])(\d{1,2})\2(\d{1,2})/);
  if (dateMatch?.[1] && dateMatch[2] && dateMatch[3] && dateMatch[4]) {
    const year = dateMatch[1];
    const sep = dateMatch[2] === "/" ? "/" : "-";
    const monthNum = Number(dateMatch[3]);
    const dayNum = Number(dateMatch[4]);
    const month = String(monthNum).padStart(2, "0");
    const day = String(dayNum).padStart(2, "0");

    if (granularity === "month") {
      return `${year}${sep}${month}`;
    }
    if (granularity === "day") {
      return `${year}${sep}${month}${sep}${day}`;
    }
    // Week bucket: for Gregorian years (>= 1900) compute Monday start;
    // for Jalali years (< 1900) fall back to 7-day chunk within month to stay calendar-accurate.
    const yearNum = Number(year);
    if (yearNum >= 1900) {
      const dt = new Date(Date.UTC(yearNum, monthNum - 1, dayNum));
      const dow = dt.getUTCDay();
      const diffToMonday = dow === 0 ? -6 : 1 - dow;
      dt.setUTCDate(dt.getUTCDate() + diffToMonday);
      const wy = dt.getUTCFullYear();
      const wm = String(dt.getUTCMonth() + 1).padStart(2, "0");
      const wd = String(dt.getUTCDate()).padStart(2, "0");
      return `${wy}-${wm}-${wd}`;
    }
    const weekOfMonth = Math.floor((dayNum - 1) / 7) + 1;
    return `${year}${sep}${month}-W${weekOfMonth}`;
  }

  // Try native Date parsing fallback for RFC/verbose timestamps
  const parsed = Date.parse(normalized);
  if (Number.isFinite(parsed)) {
    const dt = new Date(parsed);
    const y = dt.getUTCFullYear();
    const m = String(dt.getUTCMonth() + 1).padStart(2, "0");
    const d = String(dt.getUTCDate()).padStart(2, "0");
    if (granularity === "month") {
      return `${y}-${m}`;
    }
    if (granularity === "day") {
      return `${y}-${m}-${d}`;
    }
    const dow = dt.getUTCDay();
    const diffToMonday = dow === 0 ? -6 : 1 - dow;
    dt.setUTCDate(dt.getUTCDate() + diffToMonday);
    const wy = dt.getUTCFullYear();
    const wm = String(dt.getUTCMonth() + 1).padStart(2, "0");
    const wd = String(dt.getUTCDate()).padStart(2, "0");
    return `${wy}-${wm}-${wd}`;
  }

  return normalized;
}

export const FilterOperatorSchema = z.enum([
  "eq",
  "neq",
  "contains",
  "in",
  "gte",
  "lte",
  "exists",
]);
export type FilterOperator = z.infer<typeof FilterOperatorSchema>;

export const FilterClauseSchema = z.object({
  field: z.string().min(1),
  op: FilterOperatorSchema,
  value: z.unknown().optional(),
});
export type FilterClause = z.infer<typeof FilterClauseSchema>;

export const AggregateOpSchema = z.enum(["count", "sum", "avg", "min", "max"]);
export type AggregateOp = z.infer<typeof AggregateOpSchema>;

export const AggregateMetricSchema = z.object({
  as: z.string().min(1).max(64),
  op: AggregateOpSchema,
  field: z.string().min(1).optional(),
  where: z.array(FilterClauseSchema).max(10).optional(),
});
export type AggregateMetric = z.infer<typeof AggregateMetricSchema>;

export const AggregateSpecSchema = z.object({
  filters: z.array(FilterClauseSchema).max(20).optional(),
  groupBy: z.string().min(1).optional(),
  dateGranularity: DateGranularitySchema.optional(),
  metrics: z.array(AggregateMetricSchema).min(1).max(12),
  sortBy: z.string().min(1).optional(),
  sortDir: z.enum(["asc", "desc"]).optional().default("asc"),
  limit: z.number().int().positive().max(500).optional(),
});
export type AggregateSpec = z.infer<typeof AggregateSpecSchema>;

export interface AggregateResult {
  totalRecords: number;
  matchedRecords: number;
  groupBy: string | null;
  dateGranularity: DateGranularity | null;
  totals: Record<string, number>;
  groups: Array<Record<string, string | number>>;
}

function normalizeText(value: unknown): string {
  if (value === null || value === undefined) {
    return "";
  }
  return normalizeDigits(String(value)).trim().toLowerCase();
}

interface ParsedDateBound {
  dateKey: string;
  timestampMs: number | null;
}

/**
 * Parse ISO (YYYY-MM-DD[THH:mm:ss...]) or Jalali (YYYY/MM/DD) date strings
 * so filter comparisons compare chronologically instead of extracting only the
 * leading year integer via `parseLocalizedNumber`.
 */
function parseDateBound(value: unknown): ParsedDateBound | null {
  if (typeof value !== "string") {
    return null;
  }
  const normalized = normalizeDigits(value).trim();
  const match = normalized.match(
    /^(\d{4})([-/.])(\d{1,2})\2(\d{1,2})(?:[T\s](\d{1,2}:\d{2}(?::\d{2}(?:\.\d+)?)?)(Z|[+-]\d{2}:?\d{2})?)?$/,
  );
  if (!match?.[1] || !match[3] || !match[4]) {
    return null;
  }
  const year = match[1];
  const month = String(Number(match[3])).padStart(2, "0");
  const day = String(Number(match[4])).padStart(2, "0");
  const dateKey = `${year}-${month}-${day}`;
  if (match[5] && Number(year) >= 1900) {
    const iso = `${dateKey}T${match[5]}${match[6] ?? "Z"}`;
    const parsed = Date.parse(iso);
    return {
      dateKey,
      timestampMs: Number.isFinite(parsed) ? parsed : null,
    };
  }
  return { dateKey, timestampMs: null };
}

function compareDateBounds(a: ParsedDateBound, b: ParsedDateBound): number {
  if (a.timestampMs !== null && b.timestampMs !== null) {
    return a.timestampMs - b.timestampMs;
  }
  if (a.dateKey < b.dateKey) return -1;
  if (a.dateKey > b.dateKey) return 1;
  return 0;
}

export function matchesFilter(
  record: Record<string, unknown>,
  clause: FilterClause,
): boolean {
  const actual = getValueByPath(record, clause.field);
  switch (clause.op) {
    case "exists": {
      const wantExists = clause.value !== false;
      const doesExist =
        actual !== undefined && actual !== null && String(actual).trim() !== "";
      return wantExists ? doesExist : !doesExist;
    }
    case "eq": {
      if (actual === clause.value) {
        return true;
      }
      const dateA = parseDateBound(actual);
      const dateB = parseDateBound(clause.value);
      if (dateA && dateB) {
        return compareDateBounds(dateA, dateB) === 0;
      }
      if (dateA || dateB) {
        return false;
      }
      const numA = parseLocalizedNumber(actual);
      const numB = parseLocalizedNumber(clause.value);
      if (
        numA !== null &&
        numB !== null &&
        String(clause.value ?? "").trim() !== ""
      ) {
        return numA === numB;
      }
      return normalizeText(actual) === normalizeText(clause.value);
    }
    case "neq": {
      return !matchesFilter(record, { ...clause, op: "eq" });
    }
    case "contains": {
      const needle = normalizeText(clause.value);
      if (!needle) {
        return true;
      }
      return normalizeText(actual).includes(needle);
    }
    case "in": {
      if (!Array.isArray(clause.value)) {
        return false;
      }
      return clause.value.some((candidate) =>
        matchesFilter(record, {
          field: clause.field,
          op: "eq",
          value: candidate,
        }),
      );
    }
    case "gte": {
      const dateA = parseDateBound(actual);
      const dateB = parseDateBound(clause.value);
      if (dateA && dateB) {
        return compareDateBounds(dateA, dateB) >= 0;
      }
      if (dateA || dateB) {
        return normalizeText(actual) >= normalizeText(clause.value);
      }
      const numA = parseLocalizedNumber(actual);
      const numB = parseLocalizedNumber(clause.value);
      if (numA !== null && numB !== null) {
        return numA >= numB;
      }
      return normalizeText(actual) >= normalizeText(clause.value);
    }
    case "lte": {
      const dateA = parseDateBound(actual);
      const dateB = parseDateBound(clause.value);
      if (dateA && dateB) {
        return compareDateBounds(dateA, dateB) <= 0;
      }
      if (dateA || dateB) {
        return normalizeText(actual) <= normalizeText(clause.value);
      }
      const numA = parseLocalizedNumber(actual);
      const numB = parseLocalizedNumber(clause.value);
      if (numA !== null && numB !== null) {
        return numA <= numB;
      }
      return normalizeText(actual) <= normalizeText(clause.value);
    }
  }
}

export function matchesAllFilters(
  record: Record<string, unknown>,
  filters: FilterClause[] | undefined,
): boolean {
  if (!filters || filters.length === 0) {
    return true;
  }
  return filters.every((clause) => matchesFilter(record, clause));
}

function computeMetric(
  rows: Array<Record<string, unknown>>,
  metric: AggregateMetric,
): number {
  const scoped = metric.where?.length
    ? rows.filter((row) => matchesAllFilters(row, metric.where))
    : rows;

  if (metric.op === "count") {
    return scoped.length;
  }

  const values: number[] = [];
  for (const row of scoped) {
    if (!metric.field) {
      continue;
    }
    const parsed = parseLocalizedNumber(getValueByPath(row, metric.field));
    if (parsed !== null) {
      values.push(parsed);
    }
  }

  if (values.length === 0) {
    return 0;
  }

  switch (metric.op) {
    case "sum":
      return values.reduce((acc, v) => acc + v, 0);
    case "avg":
      return values.reduce((acc, v) => acc + v, 0) / values.length;
    case "min":
      return Math.min(...values);
    case "max":
      return Math.max(...values);
  }
}

/**
 * Deterministic, locale-aware record filtering, grouping, date bucketing,
 * and numeric aggregation shared across API and agent-worker.
 */
export function aggregateRecords(
  records: Array<Record<string, unknown>>,
  spec: AggregateSpec,
): AggregateResult {
  const matched = records.filter((row) => matchesAllFilters(row, spec.filters));
  const totals: Record<string, number> = {};
  for (const metric of spec.metrics) {
    totals[metric.as] = computeMetric(matched, metric);
  }

  if (!spec.groupBy) {
    return {
      totalRecords: records.length,
      matchedRecords: matched.length,
      groupBy: null,
      dateGranularity: null,
      totals,
      groups: [],
    };
  }

  const buckets = new Map<string, Array<Record<string, unknown>>>();
  for (const row of matched) {
    const rawKey = getValueByPath(row, spec.groupBy);
    const key = spec.dateGranularity
      ? bucketDateValue(rawKey, spec.dateGranularity)
      : rawKey === null || rawKey === undefined || String(rawKey).trim() === ""
        ? "(missing)"
        : normalizeDigits(String(rawKey)).trim();

    let bucket = buckets.get(key);
    if (!bucket) {
      bucket = [];
      buckets.set(key, bucket);
    }
    bucket.push(row);
  }

  const groups: Array<Record<string, string | number>> = [];
  for (const [key, rows] of buckets.entries()) {
    const entry: Record<string, string | number> = { key };
    for (const metric of spec.metrics) {
      entry[metric.as] = computeMetric(rows, metric);
    }
    groups.push(entry);
  }

  const sortBy = spec.sortBy ?? "key";
  const dir = spec.sortDir === "desc" ? -1 : 1;
  groups.sort((a, b) => {
    const va = a[sortBy];
    const vb = b[sortBy];
    if (typeof va === "number" && typeof vb === "number") {
      return (va - vb) * dir;
    }
    return String(va ?? "").localeCompare(String(vb ?? "")) * dir;
  });

  const limitedGroups = spec.limit ? groups.slice(0, spec.limit) : groups;

  return {
    totalRecords: records.length,
    matchedRecords: matched.length,
    groupBy: spec.groupBy,
    dateGranularity: spec.dateGranularity ?? null,
    totals,
    groups: limitedGroups,
  };
}
