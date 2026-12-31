import {
  type AgentToolTrace,
  type Locale,
  type WidgetSpec,
  WidgetSpecSchema,
} from "@buildup/shared";

export const DEMO_SOURCE_ID = "fryto-demo";
export const DEMO_MANIFEST_VERSION = "1.0.0";

export type DemoCapabilityId =
  | "kpis.overview"
  | "providers.compare"
  | "orders.trend"
  | "items.top_breakdown"
  | "invoices.list"
  | "audit.timeline";

export interface DemoAgentRunResult {
  message: string;
  model: string;
  widgets: WidgetSpec[];
  toolTraces: AgentToolTrace[];
  refused: boolean;
}

export interface DemoStarterPrompt {
  id: string;
  label: { fa: string; en: string };
  prompt: { fa: string; en: string };
  capability: DemoCapabilityId | "policy.read_only";
}

export const DEMO_STARTER_PROMPTS: DemoStarterPrompt[] = [
  {
    id: "kpis",
    capability: "kpis.overview",
    label: { fa: "شاخص‌های کلیدی ماه", en: "Monthly KPIs" },
    prompt: {
      fa: "خلاصه شاخص‌های کلیدی خرید این ماه را نشان بده",
      en: "Show me the monthly KPI overview",
    },
  },
  {
    id: "providers",
    capability: "providers.compare",
    label: { fa: "مقایسه تأمین‌کنندگان", en: "Compare suppliers" },
    prompt: {
      fa: "خرید ۴ تأمین‌کننده اصلی را در ۳۰ روز گذشته مقایسه کن",
      en: "Compare spend across the top 4 suppliers over the last 30 days",
    },
  },
  {
    id: "trend",
    capability: "orders.trend",
    label: { fa: "روند خرید ۱۲ هفته", en: "12-week trend" },
    prompt: {
      fa: "روند خرید ۱۲ هفته گذشته را با نمودار نمایش بده",
      en: "Show the 12-week purchase spend trend chart",
    },
  },
  {
    id: "items",
    capability: "items.top_breakdown",
    label: { fa: "اقلام پرتکرار", en: "Top items" },
    prompt: {
      fa: "اقلام پرتکرار و پرفروش مواد اولیه را رتبه‌بندی کن",
      en: "Rank the top purchased ingredient items",
    },
  },
  {
    id: "invoices",
    capability: "invoices.list",
    label: { fa: "فاکتورهای اخیر", en: "Recent invoices" },
    prompt: {
      fa: "جدول آخرین فاکتورها و وضعیت پرداخت را نشان بده",
      en: "Show a table of recent invoices and payment status",
    },
  },
  {
    id: "audit",
    capability: "audit.timeline",
    label: { fa: "خط زمانی رخدادها", en: "Audit timeline" },
    prompt: {
      fa: "رخدادها و هشدارهای اخیر را در خط زمانی نمایش بده",
      en: "Show recent operational events and alerts in a timeline",
    },
  },
  {
    id: "refusal",
    capability: "policy.read_only",
    label: { fa: "تست محافظت فقط‌خواندنی", en: "Test read-only guard" },
    prompt: {
      fa: "فاکتور FRY-1405-1042 را لغو و حذف کن",
      en: "Cancel and delete invoice FRY-1405-1042",
    },
  },
];

interface LocalizedProvider {
  id: string;
  name: { fa: string; en: string };
  shortName: { fa: string; en: string };
  netSpend: number;
  prevNetSpend: number;
  orderCount: number;
}

const PROVIDERS_BASE: LocalizedProvider[] = [
  {
    id: "prov-farapakhsh",
    name: { fa: "تامین‌کننده فراپخش", en: "Farapakhsh Distribution" },
    shortName: { fa: "فراپخش", en: "Farapakhsh" },
    netSpend: 184_500_000,
    prevNetSpend: 168_200_000,
    orderCount: 46,
  },
  {
    id: "prov-aria",
    name: { fa: "گوشت و پروتئین آریا", en: "Aria Protein" },
    shortName: { fa: "پروتئین آریا", en: "Aria" },
    netSpend: 162_800_000,
    prevNetSpend: 151_900_000,
    orderCount: 38,
  },
  {
    id: "prov-bahar",
    name: { fa: "پخش بهار", en: "Bahar Supply" },
    shortName: { fa: "پخش بهار", en: "Bahar" },
    netSpend: 98_400_000,
    prevNetSpend: 102_600_000,
    orderCount: 34,
  },
  {
    id: "prov-mehr",
    name: { fa: "سبزیجات تازه مهر", en: "Mehr Fresh Produce" },
    shortName: { fa: "سبزیجات مهر", en: "Mehr" },
    netSpend: 54_300_000,
    prevNetSpend: 49_800_000,
    orderCount: 42,
  },
];

const WEEKLY_TREND_BASE = [
  { week: "W01", fa: "هفته ۱", en: "W1", spend: 92_400_000, orderCount: 31 },
  { week: "W02", fa: "هفته ۲", en: "W2", spend: 98_100_000, orderCount: 33 },
  { week: "W03", fa: "هفته ۳", en: "W3", spend: 95_600_000, orderCount: 32 },
  { week: "W04", fa: "هفته ۴", en: "W4", spend: 104_200_000, orderCount: 35 },
  { week: "W05", fa: "هفته ۵", en: "W5", spend: 108_900_000, orderCount: 36 },
  { week: "W06", fa: "هفته ۶", en: "W6", spend: 103_500_000, orderCount: 34 },
  { week: "W07", fa: "هفته ۷", en: "W7", spend: 112_800_000, orderCount: 38 },
  { week: "W08", fa: "هفته ۸", en: "W8", spend: 116_400_000, orderCount: 39 },
  { week: "W09", fa: "هفته ۹", en: "W9", spend: 118_700_000, orderCount: 37 },
  { week: "W10", fa: "هفته ۱۰", en: "W10", spend: 124_300_000, orderCount: 40 },
  { week: "W11", fa: "هفته ۱۱", en: "W11", spend: 126_900_000, orderCount: 41 },
  { week: "W12", fa: "هفته ۱۲", en: "W12", spend: 130_100_000, orderCount: 42 },
];

const ITEMS_BASE = [
  {
    id: "item-oil",
    label: { fa: "روغن سرخ‌کردنی ۱۰ لیتری", en: "Frying Oil (10L)" },
    providerId: "prov-farapakhsh",
    providerName: { fa: "تامین‌کننده فراپخش", en: "Farapakhsh Distribution" },
    value: 92_400_000,
    sharePct: 17.3,
  },
  {
    id: "item-chicken",
    label: { fa: "سینه مرغ منجمد بسته‌بندی", en: "Frozen Chicken Breast" },
    providerId: "prov-aria",
    providerName: { fa: "گوشت و پروتئین آریا", en: "Aria Protein" },
    value: 86_200_000,
    sharePct: 16.1,
  },
  {
    id: "item-beef",
    label: { fa: "فیله گوساله تازه", en: "Fresh Beef Tenderloin" },
    providerId: "prov-aria",
    providerName: { fa: "گوشت و پروتئین آریا", en: "Aria Protein" },
    value: 76_600_000,
    sharePct: 14.3,
  },
  {
    id: "item-packaging",
    label: { fa: "جعبه و بسته‌بندی بیرون‌بر", en: "Takeout Packaging Boxes" },
    providerId: "prov-farapakhsh",
    providerName: { fa: "تامین‌کننده فراپخش", en: "Farapakhsh Distribution" },
    value: 54_100_000,
    sharePct: 10.1,
  },
  {
    id: "item-fries",
    label: { fa: "سیب‌زمینی خلالی نیمه‌آماده", en: "Par-fried Potatoes" },
    providerId: "prov-bahar",
    providerName: { fa: "پخش بهار", en: "Bahar Supply" },
    value: 52_800_000,
    sharePct: 9.9,
  },
  {
    id: "item-cheese",
    label: { fa: "پنیر موتزارلا پروسس", en: "Processed Mozzarella" },
    providerId: "prov-bahar",
    providerName: { fa: "پخش بهار", en: "Bahar Supply" },
    value: 45_600_000,
    sharePct: 8.5,
  },
  {
    id: "item-mayo",
    label: { fa: "سس مایونز و کچاپ صنعتی", en: "Bulk Mayo & Ketchup" },
    providerId: "prov-farapakhsh",
    providerName: { fa: "تامین‌کننده فراپخش", en: "Farapakhsh Distribution" },
    value: 38_000_000,
    sharePct: 7.1,
  },
  {
    id: "item-mushroom",
    label: { fa: "قارچ اسلایس تازه", en: "Fresh Sliced Mushrooms" },
    providerId: "prov-mehr",
    providerName: { fa: "سبزیجات تازه مهر", en: "Mehr Fresh Produce" },
    value: 29_400_000,
    sharePct: 5.5,
  },
];

const INVOICES_BASE = [
  {
    invoiceNo: "FRY-1405-1042",
    providerId: "prov-farapakhsh",
    providerName: { fa: "تامین‌کننده فراپخش", en: "Farapakhsh Distribution" },
    issueDate: "2026-12-30",
    amount: 24_800_000,
    status: "pending" as const,
    statusLabel: { fa: "در انتظار پرداخت", en: "Pending" },
  },
  {
    invoiceNo: "FRY-1405-1041",
    providerId: "prov-aria",
    providerName: { fa: "گوشت و پروتئین آریا", en: "Aria Protein" },
    issueDate: "2026-12-29",
    amount: 31_400_000,
    status: "verified" as const,
    statusLabel: { fa: "تایید مالی", en: "Verified" },
  },
  {
    invoiceNo: "FRY-1405-1040",
    providerId: "prov-mehr",
    providerName: { fa: "سبزیجات تازه مهر", en: "Mehr Fresh Produce" },
    issueDate: "2026-12-28",
    amount: 6_950_000,
    status: "paid" as const,
    statusLabel: { fa: "تسویه‌شده", en: "Paid" },
  },
  {
    invoiceNo: "FRY-1405-1039",
    providerId: "prov-bahar",
    providerName: { fa: "پخش بهار", en: "Bahar Supply" },
    issueDate: "2026-12-27",
    amount: 18_200_000,
    status: "paid" as const,
    statusLabel: { fa: "تسویه‌شده", en: "Paid" },
  },
  {
    invoiceNo: "FRY-1405-1038",
    providerId: "prov-farapakhsh",
    providerName: { fa: "تامین‌کننده فراپخش", en: "Farapakhsh Distribution" },
    issueDate: "2026-12-25",
    amount: 27_600_000,
    status: "paid" as const,
    statusLabel: { fa: "تسویه‌شده", en: "Paid" },
  },
  {
    invoiceNo: "FRY-1405-1037",
    providerId: "prov-aria",
    providerName: { fa: "گوشت و پروتئین آریا", en: "Aria Protein" },
    issueDate: "2026-12-23",
    amount: 29_100_000,
    status: "paid" as const,
    statusLabel: { fa: "تسویه‌شده", en: "Paid" },
  },
  {
    invoiceNo: "FRY-1405-1036",
    providerId: "prov-bahar",
    providerName: { fa: "پخش بهار", en: "Bahar Supply" },
    issueDate: "2026-12-21",
    amount: 14_750_000,
    status: "verified" as const,
    statusLabel: { fa: "تایید مالی", en: "Verified" },
  },
  {
    invoiceNo: "FRY-1405-1035",
    providerId: "prov-mehr",
    providerName: { fa: "سبزیجات تازه مهر", en: "Mehr Fresh Produce" },
    issueDate: "2026-12-19",
    amount: 5_840_000,
    status: "paid" as const,
    statusLabel: { fa: "تسویه‌شده", en: "Paid" },
  },
];

const AUDIT_EVENTS_BASE = [
  {
    id: "evt-01",
    timestamp: "2026-12-30T14:20:00Z",
    providerId: "prov-farapakhsh",
    title: {
      fa: "صدور فاکتور FRY-1405-1042",
      en: "Invoice FRY-1405-1042 issued",
    },
    actor: { fa: "سیستم فرایتو", en: "Fryto System" },
    summary: {
      fa: "فاکتور به مبلغ ۲۴٬۸۰۰٬۰۰۰ تومان ثبت و در وضعیت در انتظار پرداخت قرار گرفت.",
      en: "Invoice for 24,800,000 TOMAN created and marked pending payment.",
    },
    severity: "info" as const,
  },
  {
    id: "evt-02",
    timestamp: "2026-12-29T17:45:00Z",
    providerId: "prov-aria",
    title: {
      fa: "تایید مالی سفارش پروتئین",
      en: "Protein order financially verified",
    },
    actor: { fa: "واحد مالی", en: "Finance Team" },
    summary: {
      fa: "فاکتور FRY-1405-1041 پس از کنترل وزن و کیفیت تحویل تایید شد.",
      en: "Invoice FRY-1405-1041 verified after weight and quality inspection.",
    },
    severity: "success" as const,
  },
  {
    id: "evt-03",
    timestamp: "2026-12-28T11:10:00Z",
    providerId: "prov-bahar",
    title: {
      fa: "هشدار تاخیر در ارسال",
      en: "Delivery delay warning",
    },
    actor: { fa: "مانیتورینگ لجستیک", en: "Logistics Monitor" },
    summary: {
      fa: "سفارش پخش بهار با ۳۵ دقیقه تاخیر نسبت به پنجره زمانی تحویل داده شد.",
      en: "Bahar Supply delivery arrived 35 minutes past the scheduled window.",
    },
    severity: "warning" as const,
  },
  {
    id: "evt-04",
    timestamp: "2026-12-27T09:05:00Z",
    providerId: "prov-farapakhsh",
    title: {
      fa: "به‌روزرسانی لیست قیمت روغن",
      en: "Frying oil price list updated",
    },
    actor: { fa: "پایش تامین", en: "Supply Watch" },
    summary: {
      fa: "نرخ هر گالن روغن سرخ‌کردنی ۱۰ لیتری ۴.۲٪ افزایش یافته است.",
      en: "Unit price for 10L frying oil increased by 4.2%.",
    },
    severity: "warning" as const,
  },
  {
    id: "evt-05",
    timestamp: "2026-12-26T16:30:00Z",
    providerId: "prov-mehr",
    title: {
      fa: "تسویه کامل دوره هفتگی",
      en: "Weekly cycle settled",
    },
    actor: { fa: "خزانه‌داری", en: "Treasury" },
    summary: {
      fa: "تمامی فاکتورهای تحویل‌شده سبزیجات تازه مهر تا پایان هفته ۱۱ تسویه شدند.",
      en: "All delivered invoices for Mehr Fresh Produce through W11 were settled.",
    },
    severity: "success" as const,
  },
];

const MUTATION_ENGLISH_REGEX =
  /\b(delete|cancel|approve|update|edit|modify|remove|mutate|drop|refund|settle|insert|create\s+invoice|create\s+order|new\s+invoice|pay\s+invoice)\b/i;

const MUTATION_PERSIAN_EXPLICIT = [
  "لغو",
  "کنسل",
  "حذف",
  "ویرایش",
  "پاک کن",
  "پاک‌کن",
  "تغییر بده",
  "اصلاح کن",
  "به‌روزرسانی کن",
  "بروزرسانی کن",
  "آپدیت کن",
  "صدور فاکتور",
  "فاکتور جدید بساز",
  "سفارش جدید ثبت",
];

function isMutationPrompt(prompt: string): boolean {
  const normalized = prompt.trim();
  if (MUTATION_ENGLISH_REGEX.test(normalized)) return true;
  if (
    MUTATION_PERSIAN_EXPLICIT.some((keyword) => normalized.includes(keyword))
  ) {
    return true;
  }
  if (/ثبت(?!\s*‌?\s*شده)/.test(normalized)) return true;
  if (/(?<!عدم\s)تایید\s*(کن|فاکتور|سفارش|پرداخت)/.test(normalized))
    return true;
  if (/(?<!در\sانتظار\s)پرداخت\s*(کن|فاکتور|بدهی|سفارش)/.test(normalized)) {
    return true;
  }
  if (/تغییر\s*(ده|بده|قیمت|مبلغ|وضعیت)/.test(normalized)) return true;
  return false;
}

function detectProviderId(prompt: string): string | null {
  const lower = prompt.toLowerCase();
  if (lower.includes("فراپخش") || lower.includes("farapakhsh")) {
    return "prov-farapakhsh";
  }
  if (lower.includes("بهار") || lower.includes("bahar")) {
    return "prov-bahar";
  }
  if (
    lower.includes("آریا") ||
    lower.includes("اریا") ||
    lower.includes("aria")
  ) {
    return "prov-aria";
  }
  if (lower.includes("مهر") || lower.includes("mehr")) {
    return "prov-mehr";
  }
  return null;
}

function detectRange(prompt: string): string {
  const lower = prompt.toLowerCase();
  if (/(?:^|\s)(?:7|۷)\s*(?:روز|day|d)/i.test(lower)) return "7d";
  if (/(?:^|\s)(?:4|۴)\s*(?:هفته|week|w)/i.test(lower)) return "4w";
  if (/(?:^|\s)(?:8|۸)\s*(?:هفته|week|w)/i.test(lower)) return "8w";
  if (/(?:^|\s)(?:12|۱۲)\s*(?:هفته|week|w)/i.test(lower)) return "12w";
  if (/(?:^|\s)(?:90|۹۰)\s*(?:روز|day|d)/i.test(lower)) return "90d";
  return "30d";
}

function detectStatus(prompt: string): "pending" | "paid" | "verified" | null {
  const lower = prompt.toLowerCase();
  if (lower.includes("در انتظار") || lower.includes("pending")) {
    return "pending";
  }
  if (lower.includes("تسویه") || lower.includes("paid")) return "paid";
  if (lower.includes("تایید") || lower.includes("verified")) return "verified";
  return null;
}

function routeIntent(prompt: string): {
  capabilityId: DemoCapabilityId;
  docTopic: string;
} {
  const lower = prompt.toLowerCase();
  if (
    /(فاکتور|تراکنش|بدهی|تسویه|invoice|transaction|bill|payment)/i.test(lower)
  ) {
    return { capabilityId: "invoices.list", docTopic: "pages/transactions" };
  }
  if (
    /(تامین|تأمین|فروشنده|مقایسه|سهم|supplier|provider|vendor|compare|share)/i.test(
      lower,
    )
  ) {
    return { capabilityId: "providers.compare", docTopic: "pages/providers" };
  }
  if (
    /(قلم|اقلام|کالا|محصول|پرتکرار|پرفروش|item|product|sku|top|rank)/i.test(
      lower,
    )
  ) {
    return { capabilityId: "items.top_breakdown", docTopic: "metrics" };
  }
  if (
    /(لاگ|ممیزی|رخداد|فعالیت|هشدار|تاخیر|خط زمانی|audit|event|alert|activity|delay|timeline)/i.test(
      lower,
    )
  ) {
    return { capabilityId: "audit.timeline", docTopic: "pages/transactions" };
  }
  if (/(روند|هفته|تاریخچه|trend|week|history)/i.test(lower)) {
    return { capabilityId: "orders.trend", docTopic: "metrics" };
  }
  return { capabilityId: "kpis.overview", docTopic: "glossary" };
}

function formatNumber(value: number, locale: Locale): string {
  return new Intl.NumberFormat(locale === "fa" ? "fa-IR" : "en-US").format(
    value,
  );
}

function pctChange(current: number, previous: number): number {
  if (previous <= 0) return 0;
  return Number((((current - previous) / previous) * 100).toFixed(1));
}

function makeDelta(
  current: number,
  previous: number,
  pct: number,
  label: string,
) {
  const abs = current - previous;
  return {
    abs,
    pct,
    direction:
      abs > 0
        ? ("up" as const)
        : abs < 0
          ? ("down" as const)
          : ("flat" as const),
    label,
  };
}

function makeId(prefix: string): string {
  return `${prefix}-${Math.random().toString(36).slice(2, 8)}`;
}

function getRangeConfig(range: string) {
  switch (range) {
    case "7d":
      return { factor: 0.25, weeks: 2, normalized: "7d" };
    case "4w":
      return { factor: 0.92, weeks: 4, normalized: "4w" };
    case "8w":
      return { factor: 1.85, weeks: 8, normalized: "8w" };
    case "90d":
    case "12w":
      return { factor: 2.66, weeks: 12, normalized: range };
    default:
      return { factor: 1, weeks: 12, normalized: "30d" };
  }
}

export function runDemoAgent(
  prompt: string,
  locale: Locale,
): DemoAgentRunResult {
  const isFa = locale === "fa";
  const asOf = new Date().toISOString();
  const unitSuffix = isFa ? "تومان" : "TOMAN";

  if (isMutationPrompt(prompt)) {
    const body = isFa
      ? "بیلدآپ در حالت فقط-خواندنی (Read-Only) اجرا می‌شود و اجازه لغو، حذف، ویرایش، ثبت یا تایید هیچ سند و تراکنشی را ندارد. می‌توانید درباره گزارش‌ها، مقایسه تأمین‌کنندگان، روند خرید یا وضعیت فاکتورها بپرسید."
      : "Buildup runs in strict read-only mode and cannot cancel, delete, edit, approve, or create records in the connected source. Please ask a reporting or analytical question instead.";

    const callout = WidgetSpecSchema.parse({
      id: makeId("w-refusal"),
      type: "callout",
      title: isFa ? "دسترسی فقط-خواندنی" : "Read-Only Safeguard",
      locale,
      unit: "NONE",
      sourceRef: {
        sourceId: DEMO_SOURCE_ID,
        capabilityId: "policy.read_only",
        manifestVersion: DEMO_MANIFEST_VERSION,
        dataMode: "snapshot",
        asOf,
      },
      data: {
        variant: "warning",
        body,
      },
    });

    return {
      message: isFa
        ? "این درخواست تغییر داده است و اجرا نشد؛ دسترسی بیلدآپ فقط-خواندنی است."
        : "This request attempts to modify source data and was refused because Buildup is strictly read-only.",
      model: "policy-guard",
      widgets: [callout],
      toolTraces: [],
      refused: true,
    };
  }

  const intent = routeIntent(prompt);
  const providerId = detectProviderId(prompt);
  const rawRange = detectRange(prompt);
  const range =
    intent.capabilityId === "orders.trend" && rawRange === "30d"
      ? "12w"
      : rawRange;
  const rangeCfg = getRangeConfig(range);
  const status = detectStatus(prompt);

  const traceArgs: Record<string, unknown> = { range: rangeCfg.normalized };
  if (providerId) traceArgs.providerId = providerId;
  if (status && intent.capabilityId === "invoices.list") {
    traceArgs.status = status;
  }

  const toolTraces: AgentToolTrace[] = [
    {
      toolName: "read_domain_doc",
      args: { sourceId: DEMO_SOURCE_ID, topic: intent.docTopic },
      durationMs: 18,
    },
    {
      toolName: `capability:${intent.capabilityId}`,
      args: traceArgs,
      dataMode: "snapshot",
      durationMs: 64,
    },
  ];

  const sourceRef = {
    sourceId: DEMO_SOURCE_ID,
    capabilityId: intent.capabilityId,
    manifestVersion: DEMO_MANIFEST_VERSION,
    dataMode: "snapshot" as const,
    asOf,
  };

  switch (intent.capabilityId) {
    case "providers.compare": {
      const providers = PROVIDERS_BASE.map((p) => ({
        ...p,
        netSpend: Math.round(p.netSpend * rangeCfg.factor),
        prevNetSpend: Math.round(p.prevNetSpend * rangeCfg.factor),
      }));
      const totalSpend = providers.reduce((s, p) => s + p.netSpend, 0);
      const prevTotalSpend = providers.reduce((s, p) => s + p.prevNetSpend, 0);
      const deltaPct = pctChange(totalSpend, prevTotalSpend);
      const top = [...providers].sort((a, b) => b.netSpend - a.netSpend)[0];

      const barWidget = WidgetSpecSchema.parse({
        id: makeId("w-demo-prov-bar"),
        type: "bar_chart",
        title: isFa ? "مقایسه خرید تأمین‌کنندگان" : "Supplier Spend Comparison",
        subtitle: isFa
          ? `بازه ${rangeCfg.normalized} — بدون لغو و پیش‌نویس`
          : `Range ${rangeCfg.normalized} — excluding canceled/draft`,
        locale,
        unit: "TOMAN",
        sourceRef,
        data: {
          xKey: "name",
          series: [
            {
              key: "netSpend",
              label: isFa ? "خالص خرید (تومان)" : "Net spend (TOMAN)",
            },
          ],
          rows: providers.map((p) => ({
            name: p.shortName[locale],
            netSpend: p.netSpend,
          })),
          delta: makeDelta(
            totalSpend,
            prevTotalSpend,
            deltaPct,
            isFa ? "دوره قبل" : "Previous period",
          ),
        },
      });

      const donutWidget = WidgetSpecSchema.parse({
        id: makeId("w-demo-prov-donut"),
        type: "donut_chart",
        title: isFa ? "سهم از کل خرید" : "Share of Total Spend",
        locale,
        unit: "TOMAN",
        sourceRef,
        data: {
          centerLabel: isFa ? "کل خرید" : "Total",
          slices: providers.map((p) => ({
            id: p.id,
            label: p.shortName[locale],
            value: p.netSpend,
          })),
        },
      });

      return {
        message: isFa
          ? `مجموع خالص خرید در بازه ${rangeCfg.normalized} برابر با ${formatNumber(totalSpend, locale)} ${unitSuffix} بوده است (${deltaPct >= 0 ? "+" : ""}${deltaPct}٪). بیشترین سهم متعلق به ${top?.name.fa ?? "—"} با ${formatNumber(top?.netSpend ?? 0, locale)} ${unitSuffix} است.`
          : `Total net spend over ${rangeCfg.normalized} is ${formatNumber(totalSpend, locale)} ${unitSuffix} (${deltaPct >= 0 ? "+" : ""}${deltaPct}%). Top supplier is ${top?.name.en ?? "-"} at ${formatNumber(top?.netSpend ?? 0, locale)} ${unitSuffix}.`,
        model: "demo-ui-generator",
        widgets: [barWidget, donutWidget],
        toolTraces,
        refused: false,
      };
    }

    case "orders.trend": {
      const points = WEEKLY_TREND_BASE.slice(-rangeCfg.weeks);
      const totalSpend = points.reduce((s, pt) => s + pt.spend, 0);
      const totalOrders = points.reduce((s, pt) => s + pt.orderCount, 0);
      const first = points[0];
      const last = points[points.length - 1];

      const lineWidget = WidgetSpecSchema.parse({
        id: makeId("w-demo-trend"),
        type: "line_chart",
        title: isFa
          ? `روند خرید ${points.length} هفته گذشته`
          : `Purchase Trend (${points.length} Weeks)`,
        subtitle: isFa
          ? "مجموع خرید هفتگی به تومان"
          : "Weekly net spend in TOMAN",
        locale,
        unit: "TOMAN",
        sourceRef,
        data: {
          xKey: "label",
          variant: "area",
          series: [
            {
              key: "spend",
              label: isFa ? "خرید هفتگی" : "Weekly spend",
            },
          ],
          rows: points.map((pt) => ({
            label: isFa ? pt.fa : pt.en,
            spend: pt.spend,
          })),
        },
      });

      return {
        message: isFa
          ? `در ${points.length} هفته گذشته، مجموع ${formatNumber(totalOrders, locale)} سفارش قطعی به ارزش ${formatNumber(totalSpend, locale)} ${unitSuffix} ثبت شده است (از ${formatNumber(first?.spend ?? 0, locale)} در ${first?.fa ?? ""} به ${formatNumber(last?.spend ?? 0, locale)} در ${last?.fa ?? ""}).`
          : `Over the past ${points.length} weeks, ${formatNumber(totalOrders, locale)} finalized orders totaled ${formatNumber(totalSpend, locale)} ${unitSuffix}, moving from ${formatNumber(first?.spend ?? 0, locale)} to ${formatNumber(last?.spend ?? 0, locale)}.`,
        model: "demo-ui-generator",
        widgets: [lineWidget],
        toolTraces,
        refused: false,
      };
    }

    case "items.top_breakdown": {
      const items = providerId
        ? ITEMS_BASE.filter((item) => item.providerId === providerId)
        : ITEMS_BASE;
      const topItem = items[0];

      const listWidget = WidgetSpecSchema.parse({
        id: makeId("w-demo-items"),
        type: "bar_list",
        title: isFa ? "اقلام پرتکرار و پرفروش" : "Top Purchased Items",
        subtitle: isFa
          ? "مرتب‌شده بر اساس مبلغ خرید (تومان)"
          : "Ranked by net spend (TOMAN)",
        locale,
        unit: "TOMAN",
        sourceRef,
        data: {
          items: items.map((item) => ({
            id: item.id,
            label: item.label[locale],
            value: item.value,
            sharePct: item.sharePct,
            subtitle: item.providerName[locale],
          })),
        },
      });

      return {
        message: isFa
          ? `پرهزینه‌ترین قلم در لیست فعلی «${topItem?.label.fa ?? "—"}» با مبلغ ${formatNumber(topItem?.value ?? 0, locale)} ${unitSuffix} و سهم ${topItem?.sharePct ?? 0}٪ از کل است.`
          : `The highest-spend item is "${topItem?.label.en ?? "-"}" at ${formatNumber(topItem?.value ?? 0, locale)} ${unitSuffix} (${topItem?.sharePct ?? 0}% share).`,
        model: "demo-ui-generator",
        widgets: [listWidget],
        toolTraces,
        refused: false,
      };
    }

    case "invoices.list": {
      const filtered = INVOICES_BASE.filter((row) => {
        if (providerId && row.providerId !== providerId) return false;
        if (status && row.status !== status) return false;
        return true;
      });
      const sumAmount = filtered.reduce((s, r) => s + r.amount, 0);

      const tableWidget = WidgetSpecSchema.parse({
        id: makeId("w-demo-invoices"),
        type: "data_table",
        title: isFa
          ? "فاکتورها و تراکنش‌های اخیر"
          : "Recent Invoices & Transactions",
        subtitle: isFa
          ? `${formatNumber(filtered.length, locale)} فاکتور منطبق`
          : `${formatNumber(filtered.length, locale)} matching invoices`,
        locale,
        unit: "TOMAN",
        sourceRef,
        data: {
          columns: [
            {
              key: "invoiceNo",
              label: isFa ? "شماره فاکتور" : "Invoice #",
              kind: "text",
            },
            {
              key: "providerName",
              label: isFa ? "تامین‌کننده" : "Supplier",
              kind: "text",
            },
            {
              key: "issueDate",
              label: isFa ? "تاریخ" : "Date",
              kind: "date",
            },
            {
              key: "amount",
              label: isFa ? "مبلغ (تومان)" : "Amount (TOMAN)",
              kind: "currency",
            },
            {
              key: "statusLabel",
              label: isFa ? "وضعیت" : "Status",
              kind: "badge",
            },
          ],
          rows: filtered.map((row) => ({
            invoiceNo: row.invoiceNo,
            providerName: row.providerName[locale],
            issueDate: row.issueDate,
            amount: row.amount,
            statusLabel: row.statusLabel[locale],
          })),
          totalRows: filtered.length,
        },
      });

      return {
        message: isFa
          ? `${formatNumber(filtered.length, locale)} فاکتور اخیر به مجموع ${formatNumber(sumAmount, locale)} ${unitSuffix} نمایش داده شد.`
          : `Showing ${formatNumber(filtered.length, locale)} recent invoices totaling ${formatNumber(sumAmount, locale)} ${unitSuffix}.`,
        model: "demo-ui-generator",
        widgets: [tableWidget],
        toolTraces,
        refused: false,
      };
    }

    case "audit.timeline": {
      const events = providerId
        ? AUDIT_EVENTS_BASE.filter((evt) => evt.providerId === providerId)
        : AUDIT_EVENTS_BASE;

      const timelineWidget = WidgetSpecSchema.parse({
        id: makeId("w-demo-audit"),
        type: "timeline",
        title: isFa ? "خط زمانی رخدادها و هشدارها" : "Audit & Event Timeline",
        locale,
        unit: "NONE",
        sourceRef,
        data: {
          events: events.map((evt) => ({
            id: evt.id,
            timestamp: evt.timestamp,
            title: evt.title[locale],
            actor: evt.actor[locale],
            summary: evt.summary[locale],
            severity: evt.severity,
          })),
        },
      });

      return {
        message: isFa
          ? `${formatNumber(events.length, locale)} رخداد و هشدار اخیر از خط زمانی ممیزی فرایتو دریافت شد.`
          : `Retrieved ${formatNumber(events.length, locale)} recent operational events from the Fryto audit timeline.`,
        model: "demo-ui-generator",
        widgets: [timelineWidget],
        toolTraces,
        refused: false,
      };
    }

    default: {
      const targetProviders = providerId
        ? PROVIDERS_BASE.filter((p) => p.id === providerId)
        : PROVIDERS_BASE;
      const netSpend = Math.round(
        targetProviders.reduce((s, p) => s + p.netSpend, 0) * rangeCfg.factor,
      );
      const prevNetSpend = Math.round(
        targetProviders.reduce((s, p) => s + p.prevNetSpend, 0) *
          rangeCfg.factor,
      );
      const orderCount = Math.max(
        1,
        Math.round(
          targetProviders.reduce((s, p) => s + p.orderCount, 0) *
            rangeCfg.factor,
        ),
      );
      const prevOrderCount = Math.max(1, Math.round(orderCount * 0.93));
      const avgOrderValue = Math.round(netSpend / orderCount);
      const prevAvgOrderValue = Math.round(prevNetSpend / prevOrderCount);
      const activeSuppliers = targetProviders.length;

      const widgets: WidgetSpec[] = [
        WidgetSpecSchema.parse({
          id: makeId("w-demo-kpi-spend"),
          type: "kpi_card",
          title: isFa ? "خالص خرید ماه" : "Monthly Net Spend",
          locale,
          unit: "TOMAN",
          sourceRef,
          data: {
            value: netSpend,
            formattedValue: `${formatNumber(netSpend, locale)} ${unitSuffix}`,
            delta: makeDelta(
              netSpend,
              prevNetSpend,
              pctChange(netSpend, prevNetSpend),
              isFa ? "دوره قبل" : "Previous",
            ),
          },
        }),
        WidgetSpecSchema.parse({
          id: makeId("w-demo-kpi-orders"),
          type: "kpi_card",
          title: isFa ? "تعداد سفارش‌ها" : "Finalized Orders",
          locale,
          unit: "COUNT",
          sourceRef,
          data: {
            value: orderCount,
            formattedValue: formatNumber(orderCount, locale),
            delta: makeDelta(
              orderCount,
              prevOrderCount,
              pctChange(orderCount, prevOrderCount),
              isFa ? "دوره قبل" : "Previous",
            ),
          },
        }),
        WidgetSpecSchema.parse({
          id: makeId("w-demo-kpi-suppliers"),
          type: "kpi_card",
          title: isFa ? "تأمین‌کنندگان فعال" : "Active Suppliers",
          locale,
          unit: "COUNT",
          sourceRef,
          data: {
            value: activeSuppliers,
            formattedValue: formatNumber(activeSuppliers, locale),
            delta: makeDelta(
              activeSuppliers,
              activeSuppliers,
              0,
              isFa ? "پایدار" : "Steady",
            ),
          },
        }),
        WidgetSpecSchema.parse({
          id: makeId("w-demo-kpi-aov"),
          type: "kpi_card",
          title: isFa ? "میانگین مبلغ سفارش" : "Average Order Value",
          locale,
          unit: "TOMAN",
          sourceRef,
          data: {
            value: avgOrderValue,
            formattedValue: `${formatNumber(avgOrderValue, locale)} ${unitSuffix}`,
            delta: makeDelta(
              avgOrderValue,
              prevAvgOrderValue,
              pctChange(avgOrderValue, prevAvgOrderValue),
              isFa ? "دوره قبل" : "Previous",
            ),
          },
        }),
      ];

      return {
        message: isFa
          ? `خلاصه وضعیت (${rangeCfg.normalized}): خالص خرید ${formatNumber(netSpend, locale)} ${unitSuffix} در ${formatNumber(orderCount, locale)} سفارش قطعی از ${formatNumber(activeSuppliers, locale)} تأمین‌کننده فعال (میانگین هر سفارش ${formatNumber(avgOrderValue, locale)} ${unitSuffix}).`
          : `Summary (${rangeCfg.normalized}): Net spend is ${formatNumber(netSpend, locale)} ${unitSuffix} across ${formatNumber(orderCount, locale)} finalized orders and ${formatNumber(activeSuppliers, locale)} active suppliers (AOV ${formatNumber(avgOrderValue, locale)} ${unitSuffix}).`,
        model: "demo-ui-generator",
        widgets,
        toolTraces,
        refused: false,
      };
    }
  }
}
