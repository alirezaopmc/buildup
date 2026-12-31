import { randomUUID } from "node:crypto";
import {
  AgentRunRequest,
  AgentRunResponse,
  AgentThread,
  AgentThreadSummary,
  AgentToolTrace,
  Locale,
  WidgetSpec,
  WidgetSpecSchema,
} from "@buildup/shared";
import { Injectable, Logger, NotFoundException } from "@nestjs/common";

import {
  FrytoAuditPayload,
  FrytoInvoicesPayload,
  FrytoItemsPayload,
  FrytoKpiPayload,
  FrytoOrdersTrendPayload,
  FrytoProvidersComparePayload,
} from "../sources/packs/fryto/adapter.js";
import { FRYTO_MANIFEST_VERSION } from "../sources/packs/fryto/manifest.js";
import { SourcesService } from "../sources/sources.service.js";
import { InMemoryStore } from "../store/in-memory.store.js";

type IntentTarget = {
  capabilityId:
    | "kpis.overview"
    | "providers.compare"
    | "orders.trend"
    | "items.top_breakdown"
    | "invoices.list"
    | "audit.timeline";
  docTopic: string;
};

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
  if (MUTATION_ENGLISH_REGEX.test(normalized)) {
    return true;
  }
  if (
    MUTATION_PERSIAN_EXPLICIT.some((keyword) => normalized.includes(keyword))
  ) {
    return true;
  }
  // Refuse imperative "ثبت" / "تایید" / "تغییر" / "پرداخت" while allowing passive read filters
  // like "فاکتورهای ثبت‌شده" or "در انتظار پرداخت".
  if (/ثبت(?!\s*‌?\s*شده)/.test(normalized)) {
    return true;
  }
  if (/(?<!عدم\s)تایید\s*(کن|فاکتور|سفارش|پرداخت)/.test(normalized)) {
    return true;
  }
  if (/(?<!در\sانتظار\s)پرداخت\s*(کن|فاکتور|بدهی|سفارش)/.test(normalized)) {
    return true;
  }
  if (/تغییر\s*(ده|بده|قیمت|مبلغ|وضعیت)/.test(normalized)) {
    return true;
  }
  return false;
}

function detectProviderParam(prompt: string): string | undefined {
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
  return undefined;
}

function detectRangeParam(prompt: string): string | undefined {
  const lower = prompt.toLowerCase();
  if (/(?:^|\s)(?:7|۷)\s*(?:روز|day|d)/i.test(lower)) {
    return "7d";
  }
  if (/(?:^|\s)(?:4|۴)\s*(?:هفته|week|w)/i.test(lower)) {
    return "4w";
  }
  if (/(?:^|\s)(?:8|۸)\s*(?:هفته|week|w)/i.test(lower)) {
    return "8w";
  }
  if (/(?:^|\s)(?:12|۱۲)\s*(?:هفته|week|w)/i.test(lower)) {
    return "12w";
  }
  if (/(?:^|\s)(?:90|۹۰)\s*(?:روز|day|d)/i.test(lower)) {
    return "90d";
  }
  if (/(?:^|\s)(?:30|۳۰)\s*(?:روز|day|d)/i.test(lower)) {
    return "30d";
  }
  return undefined;
}

function detectStatusParam(prompt: string): string | undefined {
  const lower = prompt.toLowerCase();
  if (lower.includes("در انتظار") || lower.includes("pending")) {
    return "pending";
  }
  if (lower.includes("تسویه") || lower.includes("paid")) {
    return "paid";
  }
  if (lower.includes("تایید") || lower.includes("verified")) {
    return "verified";
  }
  return undefined;
}

function routeIntent(prompt: string): IntentTarget {
  const lower = prompt.toLowerCase();

  if (
    /(فاکتور|تراکنش|بدهی|تسویه|invoice|transaction|bill|payment)/i.test(lower)
  ) {
    return {
      capabilityId: "invoices.list",
      docTopic: "pages/transactions",
    };
  }
  if (
    /(تامین|فروشنده|مقایسه|سهم|supplier|provider|vendor|compare|share)/i.test(
      lower,
    )
  ) {
    return {
      capabilityId: "providers.compare",
      docTopic: "pages/providers",
    };
  }
  if (
    /(قلم|اقلام|کالا|محصول|پرتکرار|پرفروش|item|product|sku|top)/i.test(lower)
  ) {
    return {
      capabilityId: "items.top_breakdown",
      docTopic: "metrics",
    };
  }
  if (
    /(لاگ|ممیزی|رخداد|فعالیت|هشدار|تاخیر|audit|event|alert|activity|delay|timeline)/i.test(
      lower,
    )
  ) {
    return {
      capabilityId: "audit.timeline",
      docTopic: "pages/transactions",
    };
  }
  if (/(روند|هفته|تاریخچه|trend|week|history)/i.test(lower)) {
    return {
      capabilityId: "orders.trend",
      docTopic: "metrics",
    };
  }
  return {
    capabilityId: "kpis.overview",
    docTopic: "glossary",
  };
}

function formatNumber(value: number, locale: Locale): string {
  return new Intl.NumberFormat(locale === "fa" ? "fa-IR" : "en-US").format(
    value,
  );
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

@Injectable()
export class AgentService {
  private readonly logger = new Logger(AgentService.name);

  constructor(
    private readonly sourcesService: SourcesService,
    private readonly store: InMemoryStore,
  ) {}

  listThreads(
    actorUserId: string | null,
    sourceId?: string,
  ): AgentThreadSummary[] {
    return this.store.listThreads(actorUserId, sourceId);
  }

  getThread(threadId: string, actorUserId: string | null): AgentThread {
    const thread = this.store.getThread(threadId, actorUserId);
    if (!thread) {
      throw new NotFoundException(
        `Conversation thread '${threadId}' not found`,
      );
    }
    return thread;
  }

  deleteThread(
    threadId: string,
    actorUserId: string | null,
  ): { deleted: true } {
    const deleted = this.store.deleteThread(threadId, actorUserId);
    if (!deleted) {
      throw new NotFoundException(
        `Conversation thread '${threadId}' not found`,
      );
    }
    return { deleted: true };
  }

  async run(
    request: AgentRunRequest,
    actorUserId: string | null = null,
  ): Promise<AgentRunResponse> {
    const threadId = request.threadId ?? `thr-${randomUUID().slice(0, 8)}`;
    const locale = request.locale ?? "fa";

    if (isMutationPrompt(request.prompt)) {
      const refusal = this.buildReadOnlyRefusal(
        request.sourceId,
        threadId,
        locale,
      );
      const saved = this.store.appendThreadExchange({
        threadId: refusal.threadId,
        userId: actorUserId,
        sourceId: request.sourceId,
        pageId: request.pageId,
        prompt: request.prompt,
        assistantMessage: refusal.message,
        model: refusal.model,
        widgets: refusal.widgets,
        toolTraces: refusal.toolTraces,
        refused: true,
      });
      return { ...refusal, threadId: saved.id };
    }

    const intent = routeIntent(request.prompt);
    const params: Record<string, unknown> = {};
    const providerId = detectProviderParam(request.prompt);
    const range = detectRangeParam(request.prompt);
    const status = detectStatusParam(request.prompt);

    if (providerId) {
      params.providerId = providerId;
    }
    if (range) {
      params.range = range;
    } else if (intent.capabilityId === "orders.trend") {
      params.range = "12w";
    }
    if (status && intent.capabilityId === "invoices.list") {
      params.status = status;
    }

    const toolTraces: AgentToolTrace[] = [];

    const docStart = performance.now();
    this.sourcesService.getDoc(request.sourceId, intent.docTopic);
    toolTraces.push({
      toolName: "read_domain_doc",
      args: { sourceId: request.sourceId, topic: intent.docTopic },
      durationMs: Math.max(0, Math.round(performance.now() - docStart)),
    });

    const { response: queryRes, durationMs } =
      this.sourcesService.queryCapability(
        request.sourceId,
        intent.capabilityId,
        params,
        actorUserId,
      );

    toolTraces.push({
      toolName: `capability:${intent.capabilityId}`,
      args: params,
      dataMode: queryRes.dataMode,
      durationMs,
    });

    const { widgets, baseMessage } = this.buildResultWidgets(
      request.sourceId,
      intent.capabilityId,
      queryRes.dataMode,
      queryRes.asOf,
      queryRes.payload,
      locale,
    );

    const enriched = await this.maybeEnrichMessage(baseMessage, locale);

    const saved = this.store.appendThreadExchange({
      threadId,
      userId: actorUserId,
      sourceId: request.sourceId,
      pageId: request.pageId,
      prompt: request.prompt,
      assistantMessage: enriched.message,
      model: enriched.model,
      widgets,
      toolTraces,
      refused: false,
    });

    return {
      threadId: saved.id,
      message: enriched.message,
      model: enriched.model,
      widgets,
      toolTraces,
      refused: false,
    };
  }

  private buildReadOnlyRefusal(
    sourceId: string,
    threadId: string,
    locale: Locale,
  ): AgentRunResponse {
    const asOf = new Date().toISOString();
    const isFa = locale === "fa";

    const body = isFa
      ? "بیلدآپ در حالت فقط-خواندنی (Read-Only) اجرا می‌شود و اجازه لغو، حذف، ویرایش، ثبت یا تایید هیچ سند و تراکنشی را ندارد. می‌توانید درباره گزارش‌ها، مقایسه تامین‌کنندگان، روند خرید یا وضعیت فاکتورها بپرسید."
      : "Buildup runs in strict read-only mode and cannot cancel, delete, edit, approve, or create records in the connected source. Please ask a reporting or analytical question instead.";

    const message = isFa
      ? "این درخواست تغییر داده است و اجرا نشد؛ دسترسی بیلدآپ فقط-خواندنی است."
      : "This request attempts to modify source data and was refused because Buildup is strictly read-only.";

    const callout = WidgetSpecSchema.parse({
      id: `w-refusal-${randomUUID().slice(0, 6)}`,
      type: "callout",
      title: isFa ? "دسترسی فقط-خواندنی" : "Read-Only Safeguard",
      locale,
      unit: "NONE",
      sourceRef: {
        sourceId,
        capabilityId: "policy.read_only",
        manifestVersion: FRYTO_MANIFEST_VERSION,
        dataMode: "snapshot",
        asOf,
      },
      data: {
        variant: "warning",
        body,
      },
    });

    return {
      threadId,
      message,
      model: "policy-guard",
      widgets: [callout],
      toolTraces: [],
      refused: true,
    };
  }

  private buildResultWidgets(
    sourceId: string,
    capabilityId: IntentTarget["capabilityId"],
    dataMode: "live" | "snapshot",
    asOf: string,
    payload: unknown,
    locale: Locale,
  ): { widgets: WidgetSpec[]; baseMessage: string } {
    const isFa = locale === "fa";
    const sourceRef = {
      sourceId,
      capabilityId,
      manifestVersion: FRYTO_MANIFEST_VERSION,
      dataMode,
      asOf,
    };
    const unitSuffix = isFa ? "تومان" : "TOMAN";

    switch (capabilityId) {
      case "providers.compare": {
        const data = payload as FrytoProvidersComparePayload;
        const top = [...data.providers].sort(
          (a, b) => b.netSpend - a.netSpend,
        )[0];
        const barWidget = WidgetSpecSchema.parse({
          id: `w-ag-prov-bar-${randomUUID().slice(0, 6)}`,
          type: "bar_chart",
          title: isFa
            ? "مقایسه خرید تامین‌کنندگان"
            : "Supplier Spend Comparison",
          subtitle: isFa
            ? `بازه ${data.range} — بدون لغو و پیش‌نویس`
            : `Range ${data.range} — excluding canceled/draft`,
          locale,
          unit: "TOMAN",
          sourceRef,
          drilldown: {
            routeId: "providers",
            label: isFa ? "باز کردن صفحه تامین‌کنندگان" : "Open suppliers page",
            params: { range: data.range },
          },
          data: {
            xKey: "name",
            series: [
              {
                key: "netSpend",
                label: isFa ? "خالص خرید (تومان)" : "Net spend (TOMAN)",
              },
            ],
            rows: data.providers.map((p) => ({
              name: p.shortName,
              netSpend: p.netSpend,
            })),
            delta: makeDelta(
              data.totalSpend,
              data.prevTotalSpend,
              data.deltaPct,
              isFa ? "دوره قبل" : "Previous period",
            ),
          },
        });
        const donutWidget = WidgetSpecSchema.parse({
          id: `w-ag-prov-donut-${randomUUID().slice(0, 6)}`,
          type: "donut_chart",
          title: isFa ? "سهم از کل خرید" : "Share of Total Spend",
          locale,
          unit: "TOMAN",
          sourceRef,
          data: {
            centerLabel: isFa ? "کل خرید" : "Total",
            slices: data.providers.map((p) => ({
              id: p.id,
              label: p.shortName,
              value: p.netSpend,
            })),
          },
        });
        const baseMessage = isFa
          ? `مجموع خالص خرید در بازه ${data.range} برابر با ${formatNumber(data.totalSpend, locale)} ${unitSuffix} بوده است (${data.deltaPct >= 0 ? "+" : ""}${data.deltaPct}٪). بیشترین سهم متعلق به ${top?.name ?? "—"} با ${formatNumber(top?.netSpend ?? 0, locale)} ${unitSuffix} است.`
          : `Total net spend over ${data.range} is ${formatNumber(data.totalSpend, locale)} ${unitSuffix} (${data.deltaPct >= 0 ? "+" : ""}${data.deltaPct}%). Top supplier is ${top?.name ?? "-"} at ${formatNumber(top?.netSpend ?? 0, locale)} ${unitSuffix}.`;
        return { widgets: [barWidget, donutWidget], baseMessage };
      }

      case "orders.trend": {
        const data = payload as FrytoOrdersTrendPayload;
        const first = data.points[0];
        const last = data.points[data.points.length - 1];
        const lineWidget = WidgetSpecSchema.parse({
          id: `w-ag-trend-${randomUUID().slice(0, 6)}`,
          type: "line_chart",
          title: isFa
            ? `روند خرید ${data.points.length} هفته گذشته`
            : `Purchase Trend (${data.points.length} Weeks)`,
          subtitle: isFa
            ? "مجموع خرید هفتگی به تومان"
            : "Weekly net spend in TOMAN",
          locale,
          unit: "TOMAN",
          sourceRef,
          drilldown: {
            routeId: "orders",
            label: isFa ? "مشاهده سفارش‌ها" : "View orders",
            params: { range: data.range },
          },
          data: {
            xKey: "label",
            variant: "area",
            series: [
              {
                key: "spend",
                label: isFa ? "خرید هفتگی" : "Weekly spend",
              },
            ],
            rows: data.points.map((pt) => ({
              label: pt.label,
              spend: pt.spend,
            })),
          },
        });
        const baseMessage = isFa
          ? `در ${data.points.length} هفته گذشته، مجموع ${formatNumber(data.totalOrders, locale)} سفارش قطعی به ارزش ${formatNumber(data.totalSpend, locale)} ${unitSuffix} ثبت شده است (از ${formatNumber(first?.spend ?? 0, locale)} در ${first?.label ?? ""} به ${formatNumber(last?.spend ?? 0, locale)} در ${last?.label ?? ""}).`
          : `Over the past ${data.points.length} weeks, ${formatNumber(data.totalOrders, locale)} finalized orders totaled ${formatNumber(data.totalSpend, locale)} ${unitSuffix}, moving from ${formatNumber(first?.spend ?? 0, locale)} to ${formatNumber(last?.spend ?? 0, locale)}.`;
        return { widgets: [lineWidget], baseMessage };
      }

      case "items.top_breakdown": {
        const data = payload as FrytoItemsPayload;
        const topItem = data.items[0];
        const listWidget = WidgetSpecSchema.parse({
          id: `w-ag-items-${randomUUID().slice(0, 6)}`,
          type: "bar_list",
          title: isFa ? "اقلام پرتکرار و پرفروش" : "Top Purchased Items",
          subtitle: isFa
            ? "مرتب‌شده بر اساس مبلغ خرید (تومان)"
            : "Ranked by net spend (TOMAN)",
          locale,
          unit: "TOMAN",
          sourceRef,
          drilldown: {
            routeId: "items",
            label: isFa ? "مشاهده همه اقلام" : "View all items",
            params: {},
          },
          data: {
            items: data.items.map((item) => ({
              id: item.id,
              label: item.label,
              value: item.value,
              sharePct: item.sharePct,
              subtitle: item.providerName,
            })),
          },
        });
        const baseMessage = isFa
          ? `پرهزینه‌ترین قلم در لیست فعلی «${topItem?.label ?? "—"}» با مبلغ ${formatNumber(topItem?.value ?? 0, locale)} ${unitSuffix} و سهم ${topItem?.sharePct ?? 0}٪ از کل است.`
          : `The highest-spend item is "${topItem?.label ?? "-"}" at ${formatNumber(topItem?.value ?? 0, locale)} ${unitSuffix} (${topItem?.sharePct ?? 0}% share).`;
        return { widgets: [listWidget], baseMessage };
      }

      case "invoices.list": {
        const data = payload as FrytoInvoicesPayload;
        const sumAmount = data.rows.reduce((sum, row) => sum + row.amount, 0);
        const tableWidget = WidgetSpecSchema.parse({
          id: `w-ag-invoices-${randomUUID().slice(0, 6)}`,
          type: "data_table",
          title: isFa
            ? "فاکتورها و تراکنش‌های اخیر"
            : "Recent Invoices & Transactions",
          subtitle: isFa
            ? `${formatNumber(data.totalRows, locale)} فاکتور منطبق`
            : `${formatNumber(data.totalRows, locale)} matching invoices`,
          locale,
          unit: "TOMAN",
          sourceRef,
          drilldown: {
            routeId: "invoices",
            label: isFa ? "مشاهده فاکتورها" : "Open invoices",
            params: data.status ? { status: data.status } : {},
          },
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
            rows: data.rows.map((row) => ({
              invoiceNo: row.invoiceNo,
              providerName: row.providerName,
              issueDate: row.issueDate,
              amount: row.amount,
              statusLabel: row.statusLabel,
            })),
            totalRows: data.totalRows,
          },
        });
        const baseMessage = isFa
          ? `${formatNumber(data.rows.length, locale)} فاکتور اخیر به مجموع ${formatNumber(sumAmount, locale)} ${unitSuffix} نمایش داده شد.`
          : `Showing ${formatNumber(data.rows.length, locale)} recent invoices totaling ${formatNumber(sumAmount, locale)} ${unitSuffix}.`;
        return { widgets: [tableWidget], baseMessage };
      }

      case "audit.timeline": {
        const data = payload as FrytoAuditPayload;
        const timelineWidget = WidgetSpecSchema.parse({
          id: `w-ag-audit-${randomUUID().slice(0, 6)}`,
          type: "timeline",
          title: isFa ? "خط زمانی رخدادها و هشدارها" : "Audit & Event Timeline",
          locale,
          unit: "NONE",
          sourceRef,
          data: {
            events: data.events,
          },
        });
        const baseMessage = isFa
          ? `${formatNumber(data.events.length, locale)} رخداد و هشدار اخیر از خط زمانی ممیزی فرایتو دریافت شد.`
          : `Retrieved ${formatNumber(data.events.length, locale)} recent operational events from the Fryto audit timeline.`;
        return { widgets: [timelineWidget], baseMessage };
      }

      default: {
        const data = payload as FrytoKpiPayload;
        const widgets = [
          WidgetSpecSchema.parse({
            id: `w-ag-kpi-spend-${randomUUID().slice(0, 6)}`,
            type: "kpi_card",
            title: isFa ? "خالص خرید ماه" : "Monthly Net Spend",
            locale,
            unit: "TOMAN",
            sourceRef,
            data: {
              value: data.netSpend,
              formattedValue: `${formatNumber(data.netSpend, locale)} ${unitSuffix}`,
              delta: makeDelta(
                data.netSpend,
                data.prevNetSpend,
                data.netSpendDeltaPct,
                isFa ? "دوره قبل" : "Previous",
              ),
            },
          }),
          WidgetSpecSchema.parse({
            id: `w-ag-kpi-orders-${randomUUID().slice(0, 6)}`,
            type: "kpi_card",
            title: isFa ? "تعداد سفارش‌ها" : "Finalized Orders",
            locale,
            unit: "COUNT",
            sourceRef,
            data: {
              value: data.orderCount,
              formattedValue: formatNumber(data.orderCount, locale),
              delta: makeDelta(
                data.orderCount,
                data.prevOrderCount,
                data.orderCountDeltaPct,
                isFa ? "دوره قبل" : "Previous",
              ),
            },
          }),
          WidgetSpecSchema.parse({
            id: `w-ag-kpi-aov-${randomUUID().slice(0, 6)}`,
            type: "kpi_card",
            title: isFa ? "میانگین مبلغ سفارش" : "Average Order Value",
            locale,
            unit: "TOMAN",
            sourceRef,
            data: {
              value: data.avgOrderValue,
              formattedValue: `${formatNumber(data.avgOrderValue, locale)} ${unitSuffix}`,
              delta: makeDelta(
                data.avgOrderValue,
                data.prevAvgOrderValue,
                data.aovDeltaPct,
                isFa ? "دوره قبل" : "Previous",
              ),
            },
          }),
        ];
        const baseMessage = isFa
          ? `خلاصه وضعیت (${data.range}): خالص خرید ${formatNumber(data.netSpend, locale)} ${unitSuffix} در ${formatNumber(data.orderCount, locale)} سفارش قطعی از ${formatNumber(data.activeSuppliers, locale)} تامین‌کننده فعال (میانگین هر سفارش ${formatNumber(data.avgOrderValue, locale)} ${unitSuffix}).`
          : `Summary (${data.range}): Net spend is ${formatNumber(data.netSpend, locale)} ${unitSuffix} across ${formatNumber(data.orderCount, locale)} finalized orders and ${formatNumber(data.activeSuppliers, locale)} active suppliers (AOV ${formatNumber(data.avgOrderValue, locale)} ${unitSuffix}).`;
        return { widgets, baseMessage };
      }
    }
  }

  private async maybeEnrichMessage(
    baseMessage: string,
    locale: Locale,
  ): Promise<{ message: string; model: string }> {
    const apiKey =
      process.env.OPENAI_API_KEY?.trim() || process.env.API_KEY?.trim();
    if (!apiKey) {
      return { message: baseMessage, model: "deterministic-router" };
    }

    const baseUrl = (
      process.env.OPENAI_BASE_URL?.trim() || "https://api.openai.com/v1"
    ).replace(/\/+$/, "");
    const model = process.env.OPENAI_MODEL?.trim() || "gpt-4o-mini";

    try {
      const response = await fetch(`${baseUrl}/chat/completions`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${apiKey}`,
        },
        body: JSON.stringify({
          model,
          temperature: 0.2,
          max_tokens: 180,
          messages: [
            {
              role: "system",
              content:
                locale === "fa"
                  ? "تو یک تحلیل‌گر داده فقط-خواندنی هستی. فقط جمله زیر را بدون تغییر دادن یا اضافه کردن هیچ عددی در ۱ تا ۲ جمله روان فارسی بازنویسی کن."
                  : "You are a read-only analytics narrator. Rewrite the verified summary below into 1-2 crisp sentences without altering or inventing any numbers.",
            },
            { role: "user", content: baseMessage },
          ],
        }),
        signal: AbortSignal.timeout(4000),
      });

      if (!response.ok) {
        this.logger.warn(
          `LLM summary enrichment returned HTTP ${response.status}; using deterministic summary.`,
        );
        return { message: baseMessage, model: "deterministic-router" };
      }

      const data = (await response.json()) as {
        choices?: Array<{ message?: { content?: string } }>;
      };
      const content = data.choices?.[0]?.message?.content?.trim();
      if (!content) {
        return { message: baseMessage, model: "deterministic-router" };
      }
      return { message: content, model };
    } catch (error) {
      const reason = error instanceof Error ? error.message : String(error);
      this.logger.warn(
        `LLM summary enrichment failed (${reason}); falling back to deterministic summary.`,
      );
      return { message: baseMessage, model: "deterministic-router" };
    }
  }
}
