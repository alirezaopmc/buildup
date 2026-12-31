import {
  CapabilityQueryResponse,
  ReadOnlyHttpMethodSchema,
} from "@buildup/shared";
import { BadRequestException, NotFoundException } from "@nestjs/common";

import {
  FRYTO_MANIFEST,
  FRYTO_MANIFEST_VERSION,
  FRYTO_SOURCE_ID,
} from "./manifest.js";

export interface FrytoProviderMetric {
  id: string;
  name: string;
  shortName: string;
  category: string;
  netSpend: number;
  prevNetSpend: number;
  orderCount: number;
  onTimeRate: number;
  sharePct: number;
}

export interface FrytoWeeklyPoint {
  week: string;
  label: string;
  spend: number;
  orderCount: number;
}

export interface FrytoItemMetric {
  id: string;
  label: string;
  providerId: string;
  providerName: string;
  value: number;
  quantity: number;
  sharePct: number;
}

export interface FrytoInvoiceRow {
  id: string;
  invoiceNo: string;
  providerId: string;
  providerName: string;
  issueDate: string;
  amount: number;
  itemsCount: number;
  status: "paid" | "verified" | "pending";
  statusLabel: string;
}

export interface FrytoAuditEvent {
  id: string;
  timestamp: string;
  providerId: string;
  title: string;
  actor: string;
  summary: string;
  severity: "info" | "warning" | "error" | "success";
}

export interface FrytoKpiPayload {
  range: string;
  providerId: string | null;
  providerName: string | null;
  netSpend: number;
  prevNetSpend: number;
  netSpendDeltaPct: number;
  orderCount: number;
  prevOrderCount: number;
  orderCountDeltaPct: number;
  activeSuppliers: number;
  avgOrderValue: number;
  prevAvgOrderValue: number;
  aovDeltaPct: number;
  excludedDraftAndCanceled: true;
  currency: "TOMAN";
}

export interface FrytoProvidersComparePayload {
  range: string;
  totalSpend: number;
  prevTotalSpend: number;
  deltaPct: number;
  providers: FrytoProviderMetric[];
  currency: "TOMAN";
}

export interface FrytoOrdersTrendPayload {
  range: string;
  providerId: string | null;
  points: FrytoWeeklyPoint[];
  totalSpend: number;
  totalOrders: number;
  currency: "TOMAN";
}

export interface FrytoItemsPayload {
  providerId: string | null;
  items: FrytoItemMetric[];
  totalSpend: number;
  currency: "TOMAN";
}

export interface FrytoInvoicesPayload {
  providerId: string | null;
  status: string | null;
  rows: FrytoInvoiceRow[];
  totalRows: number;
  currency: "TOMAN";
}

export interface FrytoAuditPayload {
  providerId: string | null;
  events: FrytoAuditEvent[];
}

const PROVIDERS_BASE: Omit<FrytoProviderMetric, "sharePct">[] = [
  {
    id: "prov-farapakhsh",
    name: "تامین‌کننده فراپخش",
    shortName: "فراپخش",
    category: "مواد خشک، روغن و بسته‌بندی",
    netSpend: 184_500_000,
    prevNetSpend: 168_200_000,
    orderCount: 46,
    onTimeRate: 96.4,
  },
  {
    id: "prov-aria",
    name: "گوشت و پروتئین آریا",
    shortName: "پروتئین آریا",
    category: "گوشت قرمز و مرغ منجمد",
    netSpend: 162_800_000,
    prevNetSpend: 151_900_000,
    orderCount: 38,
    onTimeRate: 94.1,
  },
  {
    id: "prov-bahar",
    name: "پخش بهار",
    shortName: "پخش بهار",
    category: "لبنیات، سیب‌زمینی و نان",
    netSpend: 98_400_000,
    prevNetSpend: 102_600_000,
    orderCount: 34,
    onTimeRate: 91.8,
  },
  {
    id: "prov-mehr",
    name: "سبزیجات تازه مهر",
    shortName: "سبزیجات مهر",
    category: "صیفی‌جات و اقلام تازه",
    netSpend: 54_300_000,
    prevNetSpend: 49_800_000,
    orderCount: 42,
    onTimeRate: 97.2,
  },
];

const WEEKLY_TREND_BASE: FrytoWeeklyPoint[] = [
  { week: "W01", label: "هفته ۱", spend: 92_400_000, orderCount: 31 },
  { week: "W02", label: "هفته ۲", spend: 98_100_000, orderCount: 33 },
  { week: "W03", label: "هفته ۳", spend: 95_600_000, orderCount: 32 },
  { week: "W04", label: "هفته ۴", spend: 104_200_000, orderCount: 35 },
  { week: "W05", label: "هفته ۵", spend: 108_900_000, orderCount: 36 },
  { week: "W06", label: "هفته ۶", spend: 103_500_000, orderCount: 34 },
  { week: "W07", label: "هفته ۷", spend: 112_800_000, orderCount: 38 },
  { week: "W08", label: "هفته ۸", spend: 116_400_000, orderCount: 39 },
  { week: "W09", label: "هفته ۹", spend: 118_700_000, orderCount: 37 },
  { week: "W10", label: "هفته ۱۰", spend: 124_300_000, orderCount: 40 },
  { week: "W11", label: "هفته ۱۱", spend: 126_900_000, orderCount: 41 },
  { week: "W12", label: "هفته ۱۲", spend: 130_100_000, orderCount: 42 },
];

const ITEMS_BASE: Omit<FrytoItemMetric, "sharePct">[] = [
  {
    id: "item-oil",
    label: "روغن سرخ‌کردنی ۱۰ لیتری",
    providerId: "prov-farapakhsh",
    providerName: "تامین‌کننده فراپخش",
    value: 92_400_000,
    quantity: 140,
  },
  {
    id: "item-chicken",
    label: "سینه مرغ منجمد بسته‌بندی",
    providerId: "prov-aria",
    providerName: "گوشت و پروتئین آریا",
    value: 86_200_000,
    quantity: 320,
  },
  {
    id: "item-beef",
    label: "فیله گوساله تازه",
    providerId: "prov-aria",
    providerName: "گوشت و پروتئین آریا",
    value: 76_600_000,
    quantity: 118,
  },
  {
    id: "item-fries",
    label: "سیب‌زمینی خلالی نیمه‌آماده",
    providerId: "prov-bahar",
    providerName: "پخش بهار",
    value: 52_800_000,
    quantity: 410,
  },
  {
    id: "item-cheese",
    label: "پنیر موتزارلا پروسس",
    providerId: "prov-bahar",
    providerName: "پخش بهار",
    value: 45_600_000,
    quantity: 165,
  },
  {
    id: "item-packaging",
    label: "جعبه و بسته‌بندی بیرون‌بر",
    providerId: "prov-farapakhsh",
    providerName: "تامین‌کننده فراپخش",
    value: 54_100_000,
    quantity: 5200,
  },
  {
    id: "item-mayo",
    label: "سس مایونز و کچاپ صنعتی",
    providerId: "prov-farapakhsh",
    providerName: "تامین‌کننده فراپخش",
    value: 38_000_000,
    quantity: 190,
  },
  {
    id: "item-mushroom",
    label: "قارچ اسلایس تازه",
    providerId: "prov-mehr",
    providerName: "سبزیجات تازه مهر",
    value: 29_400_000,
    quantity: 245,
  },
  {
    id: "item-greens",
    label: "کاهو و صیفی‌جات روزانه",
    providerId: "prov-mehr",
    providerName: "سبزیجات تازه مهر",
    value: 24_900_000,
    quantity: 380,
  },
];

const INVOICES_BASE: FrytoInvoiceRow[] = [
  {
    id: "inv-1042",
    invoiceNo: "FRY-1405-1042",
    providerId: "prov-farapakhsh",
    providerName: "تامین‌کننده فراپخش",
    issueDate: "2026-12-30",
    amount: 24_800_000,
    itemsCount: 14,
    status: "pending",
    statusLabel: "در انتظار پرداخت",
  },
  {
    id: "inv-1041",
    invoiceNo: "FRY-1405-1041",
    providerId: "prov-aria",
    providerName: "گوشت و پروتئین آریا",
    issueDate: "2026-12-29",
    amount: 31_400_000,
    itemsCount: 6,
    status: "verified",
    statusLabel: "تایید مالی",
  },
  {
    id: "inv-1040",
    invoiceNo: "FRY-1405-1040",
    providerId: "prov-mehr",
    providerName: "سبزیجات تازه مهر",
    issueDate: "2026-12-28",
    amount: 6_950_000,
    itemsCount: 11,
    status: "paid",
    statusLabel: "تسویه‌شده",
  },
  {
    id: "inv-1039",
    invoiceNo: "FRY-1405-1039",
    providerId: "prov-bahar",
    providerName: "پخش بهار",
    issueDate: "2026-12-27",
    amount: 18_200_000,
    itemsCount: 9,
    status: "paid",
    statusLabel: "تسویه‌شده",
  },
  {
    id: "inv-1038",
    invoiceNo: "FRY-1405-1038",
    providerId: "prov-farapakhsh",
    providerName: "تامین‌کننده فراپخش",
    issueDate: "2026-12-25",
    amount: 27_600_000,
    itemsCount: 16,
    status: "paid",
    statusLabel: "تسویه‌شده",
  },
  {
    id: "inv-1037",
    invoiceNo: "FRY-1405-1037",
    providerId: "prov-aria",
    providerName: "گوشت و پروتئین آریا",
    issueDate: "2026-12-23",
    amount: 29_100_000,
    itemsCount: 5,
    status: "paid",
    statusLabel: "تسویه‌شده",
  },
  {
    id: "inv-1036",
    invoiceNo: "FRY-1405-1036",
    providerId: "prov-bahar",
    providerName: "پخش بهار",
    issueDate: "2026-12-21",
    amount: 14_750_000,
    itemsCount: 7,
    status: "verified",
    statusLabel: "تایید مالی",
  },
  {
    id: "inv-1035",
    invoiceNo: "FRY-1405-1035",
    providerId: "prov-mehr",
    providerName: "سبزیجات تازه مهر",
    issueDate: "2026-12-19",
    amount: 5_840_000,
    itemsCount: 10,
    status: "paid",
    statusLabel: "تسویه‌شده",
  },
];

const AUDIT_EVENTS_BASE: FrytoAuditEvent[] = [
  {
    id: "evt-01",
    timestamp: "2026-12-30T14:20:00Z",
    providerId: "prov-farapakhsh",
    title: "صدور فاکتور FRY-1405-1042",
    actor: "سیستم فرایتو",
    summary:
      "فاکتور به مبلغ ۲۴٬۸۰۰٬۰۰۰ تومان ثبت و در وضعیت در انتظار پرداخت قرار گرفت.",
    severity: "info",
  },
  {
    id: "evt-02",
    timestamp: "2026-12-29T17:45:00Z",
    providerId: "prov-aria",
    title: "تایید مالی سفارش پروتئین",
    actor: "واحد مالی",
    summary: "فاکتور FRY-1405-1041 پس از کنترل وزن و کیفیت تحویل تایید شد.",
    severity: "success",
  },
  {
    id: "evt-03",
    timestamp: "2026-12-28T11:10:00Z",
    providerId: "prov-bahar",
    title: "هشدار تاخیر در ارسال",
    actor: "مانیتورینگ لجستیک",
    summary:
      "سفارش پخش بهار با ۳۵ دقیقه تاخیر نسبت به پنجره زمانی تحویل داده شد.",
    severity: "warning",
  },
  {
    id: "evt-04",
    timestamp: "2026-12-27T09:05:00Z",
    providerId: "prov-farapakhsh",
    title: "به‌روزرسانی لیست قیمت روغن",
    actor: "پایش تامین",
    summary: "نرخ هر گالن روغن سرخ‌کردنی ۱۰ لیتری ۴.۲٪ افزایش یافته است.",
    severity: "warning",
  },
  {
    id: "evt-05",
    timestamp: "2026-12-26T16:30:00Z",
    providerId: "prov-mehr",
    title: "تسویه کامل دوره هفتگی",
    actor: "خزانه‌داری",
    summary:
      "تمامی فاکتورهای تحویل‌شده سبزیجات تازه مهر تا پایان هفته ۱۱ تسویه شدند.",
    severity: "success",
  },
];

function getRangeMultiplier(range: string): {
  spendFactor: number;
  orderFactor: number;
  weeksCount: number;
  normalizedRange: string;
} {
  switch (range) {
    case "7d":
      return {
        spendFactor: 0.25,
        orderFactor: 0.25,
        weeksCount: 2,
        normalizedRange: "7d",
      };
    case "4w":
      return {
        spendFactor: 0.92,
        orderFactor: 0.92,
        weeksCount: 4,
        normalizedRange: "4w",
      };
    case "8w":
      return {
        spendFactor: 1.85,
        orderFactor: 1.85,
        weeksCount: 8,
        normalizedRange: "8w",
      };
    case "90d":
    case "12w":
      return {
        spendFactor: 2.66,
        orderFactor: 2.65,
        weeksCount: 12,
        normalizedRange: range,
      };
    default:
      return {
        spendFactor: 1,
        orderFactor: 1,
        weeksCount: 12,
        normalizedRange: "30d",
      };
  }
}

export function resolveProviderFilter(
  raw: unknown,
): Omit<FrytoProviderMetric, "sharePct"> | null {
  if (typeof raw !== "string" || !raw.trim()) {
    return null;
  }
  const needle = raw.trim().toLowerCase();
  return (
    PROVIDERS_BASE.find(
      (provider) =>
        provider.id.toLowerCase() === needle ||
        provider.name.toLowerCase().includes(needle) ||
        provider.shortName.toLowerCase().includes(needle),
    ) ?? null
  );
}

function pctChange(current: number, previous: number): number {
  if (previous <= 0) {
    return 0;
  }
  return Number((((current - previous) / previous) * 100).toFixed(1));
}

function parseLimit(raw: unknown, fallback: number, max: number): number {
  if (typeof raw !== "number" && typeof raw !== "string") {
    return fallback;
  }
  const parsed = Number(raw);
  if (!Number.isFinite(parsed) || parsed <= 0) {
    return fallback;
  }
  return Math.min(Math.floor(parsed), max);
}

export function getFrytoSnapshotTimestamp(): string {
  return new Date().toISOString();
}

export function getFrytoKpis(params: Record<string, unknown>): FrytoKpiPayload {
  const { spendFactor, orderFactor, normalizedRange } = getRangeMultiplier(
    typeof params.range === "string" ? params.range : "30d",
  );
  const selectedProvider = resolveProviderFilter(
    params.providerId ?? params.provider,
  );
  const targetProviders = selectedProvider
    ? [selectedProvider]
    : PROVIDERS_BASE;

  const netSpend = Math.round(
    targetProviders.reduce((sum, p) => sum + p.netSpend, 0) * spendFactor,
  );
  const prevNetSpend = Math.round(
    targetProviders.reduce((sum, p) => sum + p.prevNetSpend, 0) * spendFactor,
  );
  const orderCount = Math.max(
    1,
    Math.round(
      targetProviders.reduce((sum, p) => sum + p.orderCount, 0) * orderFactor,
    ),
  );
  const prevOrderCount = Math.max(
    1,
    Math.round(orderCount * (selectedProvider ? 0.94 : 0.93)),
  );
  const avgOrderValue = Math.round(netSpend / orderCount);
  const prevAvgOrderValue = Math.round(prevNetSpend / prevOrderCount);

  return {
    range: normalizedRange,
    providerId: selectedProvider?.id ?? null,
    providerName: selectedProvider?.name ?? null,
    netSpend,
    prevNetSpend,
    netSpendDeltaPct: pctChange(netSpend, prevNetSpend),
    orderCount,
    prevOrderCount,
    orderCountDeltaPct: pctChange(orderCount, prevOrderCount),
    activeSuppliers: targetProviders.length,
    avgOrderValue,
    prevAvgOrderValue,
    aovDeltaPct: pctChange(avgOrderValue, prevAvgOrderValue),
    excludedDraftAndCanceled: true,
    currency: "TOMAN",
  };
}

export function getFrytoProvidersCompare(
  params: Record<string, unknown>,
): FrytoProvidersComparePayload {
  const { spendFactor, orderFactor, normalizedRange } = getRangeMultiplier(
    typeof params.range === "string" ? params.range : "30d",
  );
  const selectedProvider = resolveProviderFilter(
    params.providerId ?? params.provider,
  );
  const sourceRows = selectedProvider ? [selectedProvider] : PROVIDERS_BASE;

  const scaled = sourceRows.map((p) => ({
    ...p,
    netSpend: Math.round(p.netSpend * spendFactor),
    prevNetSpend: Math.round(p.prevNetSpend * spendFactor),
    orderCount: Math.max(1, Math.round(p.orderCount * orderFactor)),
  }));

  const totalSpend = scaled.reduce((sum, p) => sum + p.netSpend, 0);
  const prevTotalSpend = scaled.reduce((sum, p) => sum + p.prevNetSpend, 0);

  const providers: FrytoProviderMetric[] = scaled.map((p) => ({
    ...p,
    sharePct:
      totalSpend > 0 ? Number(((p.netSpend / totalSpend) * 100).toFixed(1)) : 0,
  }));

  return {
    range: normalizedRange,
    totalSpend,
    prevTotalSpend,
    deltaPct: pctChange(totalSpend, prevTotalSpend),
    providers,
    currency: "TOMAN",
  };
}

export function getFrytoOrdersTrend(
  params: Record<string, unknown>,
): FrytoOrdersTrendPayload {
  const { weeksCount, normalizedRange } = getRangeMultiplier(
    typeof params.range === "string" ? params.range : "12w",
  );
  const selectedProvider = resolveProviderFilter(
    params.providerId ?? params.provider,
  );

  const allSpend = PROVIDERS_BASE.reduce((sum, p) => sum + p.netSpend, 0);
  const share = selectedProvider ? selectedProvider.netSpend / allSpend : 1;

  const points = WEEKLY_TREND_BASE.slice(-weeksCount).map((pt) => ({
    ...pt,
    spend: Math.round(pt.spend * share),
    orderCount: Math.max(1, Math.round(pt.orderCount * share)),
  }));

  return {
    range: normalizedRange,
    providerId: selectedProvider?.id ?? null,
    points,
    totalSpend: points.reduce((sum, p) => sum + p.spend, 0),
    totalOrders: points.reduce((sum, p) => sum + p.orderCount, 0),
    currency: "TOMAN",
  };
}

export function getFrytoTopItems(
  params: Record<string, unknown>,
): FrytoItemsPayload {
  const selectedProvider = resolveProviderFilter(
    params.providerId ?? params.provider,
  );
  const limit = parseLimit(params.limit, 6, 20);

  const filtered = selectedProvider
    ? ITEMS_BASE.filter((item) => item.providerId === selectedProvider.id)
    : ITEMS_BASE;

  const sorted = [...filtered].sort((a, b) => b.value - a.value);
  const totalSpend = sorted.reduce((sum, item) => sum + item.value, 0);
  const sliced = sorted.slice(0, limit).map((item) => ({
    ...item,
    sharePct:
      totalSpend > 0 ? Number(((item.value / totalSpend) * 100).toFixed(1)) : 0,
  }));

  return {
    providerId: selectedProvider?.id ?? null,
    items: sliced,
    totalSpend,
    currency: "TOMAN",
  };
}

export function getFrytoInvoices(
  params: Record<string, unknown>,
): FrytoInvoicesPayload {
  const selectedProvider = resolveProviderFilter(
    params.providerId ?? params.provider,
  );
  const status =
    typeof params.status === "string" &&
    ["paid", "verified", "pending"].includes(params.status)
      ? params.status
      : null;
  const limit = parseLimit(params.limit, 8, 50);

  let rows = INVOICES_BASE;
  if (selectedProvider) {
    rows = rows.filter((row) => row.providerId === selectedProvider.id);
  }
  if (status) {
    rows = rows.filter((row) => row.status === status);
  }

  return {
    providerId: selectedProvider?.id ?? null,
    status,
    rows: rows.slice(0, limit),
    totalRows: rows.length,
    currency: "TOMAN",
  };
}

export function getFrytoAuditTimeline(
  params: Record<string, unknown>,
): FrytoAuditPayload {
  const selectedProvider = resolveProviderFilter(
    params.providerId ?? params.provider,
  );
  const limit = parseLimit(params.limit, 10, 30);

  const filtered = selectedProvider
    ? AUDIT_EVENTS_BASE.filter((evt) => evt.providerId === selectedProvider.id)
    : AUDIT_EVENTS_BASE;

  return {
    providerId: selectedProvider?.id ?? null,
    events: filtered.slice(0, limit),
  };
}

export function queryFrytoCapability(
  capabilityId: string,
  params: Record<string, unknown> = {},
): CapabilityQueryResponse {
  const capability = FRYTO_MANIFEST.capabilities.find(
    (entry) => entry.capabilityId === capabilityId,
  );
  if (!capability) {
    throw new NotFoundException(
      `Capability "${capabilityId}" not found in source "${FRYTO_SOURCE_ID}"`,
    );
  }

  if (capability.mutating !== false) {
    throw new BadRequestException(
      `Capability "${capabilityId}" is blocked because only read-only capabilities are permitted`,
    );
  }

  const parsedMethod = ReadOnlyHttpMethodSchema.safeParse(
    capability.httpMethod,
  );
  if (!parsedMethod.success) {
    throw new BadRequestException(
      `HTTP method "${capability.httpMethod}" is not permitted for read-only adapters`,
    );
  }

  let payload: unknown;
  switch (capabilityId) {
    case "kpis.overview":
      payload = getFrytoKpis(params);
      break;
    case "providers.compare":
      payload = getFrytoProvidersCompare(params);
      break;
    case "orders.trend":
      payload = getFrytoOrdersTrend(params);
      break;
    case "items.top_breakdown":
      payload = getFrytoTopItems(params);
      break;
    case "invoices.list":
      payload = getFrytoInvoices(params);
      break;
    case "audit.timeline":
      payload = getFrytoAuditTimeline(params);
      break;
    default:
      throw new NotFoundException(
        `Adapter handler for "${capabilityId}" is not implemented`,
      );
  }

  return {
    sourceId: FRYTO_SOURCE_ID,
    capabilityId,
    dataMode: "snapshot",
    asOf: getFrytoSnapshotTimestamp(),
    payload,
  };
}

export function getFrytoManifestVersion(): string {
  return FRYTO_MANIFEST_VERSION;
}
