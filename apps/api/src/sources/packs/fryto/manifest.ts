import { SourceManifest, SourceManifestSchema } from "@buildup/shared";

export const FRYTO_SOURCE_ID = "fryto-prod";
export const FRYTO_PACK_ID = "fryto";
export const FRYTO_MANIFEST_VERSION = "1.0.0";
export const FRYTO_BASE_URL = "https://panel.fryto.ir";

export const FRYTO_MANIFEST: SourceManifest = SourceManifestSchema.parse({
  sourceId: FRYTO_SOURCE_ID,
  packId: FRYTO_PACK_ID,
  version: FRYTO_MANIFEST_VERSION,
  name: {
    fa: "فرایتو — لجستیک رستورانی",
    en: "Fryto — Restaurant Logistics",
  },
  baseUrl: FRYTO_BASE_URL,
  timezone: "Asia/Tehran",
  defaultCurrency: "TOMAN",
  authType: "user_pass",
  readOnly: true,
  routes: [
    {
      routeId: "dashboard",
      pathPattern: "/dashboard",
      label: {
        fa: "داشبورد",
        en: "Dashboard",
      },
      description:
        "Executive overview of monthly net spend, order volume, active suppliers, and average order value.",
      parentRouteId: null,
      queryParams: ["range"],
      requiresAuth: true,
      backingEndpoints: ["GET /api/v1/reports/kpis"],
    },
    {
      routeId: "providers",
      pathPattern: "/providers",
      label: {
        fa: "تامین‌کنندگان",
        en: "Suppliers",
      },
      description:
        "Supplier comparison, share of net spend, on-time delivery rate, and fulfillment counts.",
      parentRouteId: "dashboard",
      queryParams: ["range", "providerId"],
      requiresAuth: true,
      backingEndpoints: ["GET /api/v1/providers/compare"],
    },
    {
      routeId: "orders",
      pathPattern: "/orders",
      label: {
        fa: "سفارش‌ها",
        en: "Orders",
      },
      description:
        "Weekly purchase volume trend and order frequency across active suppliers (excluding canceled/draft).",
      parentRouteId: "dashboard",
      queryParams: ["range", "providerId"],
      requiresAuth: true,
      backingEndpoints: ["GET /api/v1/orders/trend"],
    },
    {
      routeId: "invoices",
      pathPattern: "/invoices",
      label: {
        fa: "فاکتورها و تراکنش‌ها",
        en: "Invoices & Transactions",
      },
      description:
        "Settled, verified, and pending invoices with supplier reference, issue date, and net Toman amount.",
      parentRouteId: "orders",
      queryParams: ["status", "providerId", "limit"],
      requiresAuth: true,
      backingEndpoints: ["GET /api/v1/invoices"],
    },
    {
      routeId: "items",
      pathPattern: "/items",
      label: {
        fa: "اقلام و کالاها",
        en: "Items & SKUs",
      },
      description:
        "Most frequently ordered and highest-spend restaurant supplies with share percentage.",
      parentRouteId: "orders",
      queryParams: ["range", "providerId", "limit"],
      requiresAuth: true,
      backingEndpoints: ["GET /api/v1/items/top"],
    },
  ],
  capabilities: [
    {
      capabilityId: "kpis.overview",
      title: {
        fa: "شاخص‌های کلیدی خرید",
        en: "Overview KPIs",
      },
      description:
        "Returns net purchase amount, completed order count, active supplier count, and average order value in Toman (excluding canceled and draft orders).",
      mutating: false,
      httpMethod: "GET",
      endpointPath: "/api/v1/reports/kpis",
      parameters: [
        {
          name: "range",
          type: "string",
          description: "Time window (7d, 30d, 90d, 12w).",
          required: false,
          enumValues: ["7d", "30d", "90d", "4w", "8w", "12w"],
        },
        {
          name: "providerId",
          type: "string",
          description: "Optional supplier ID or name filter.",
          required: false,
        },
      ],
      recommendedWidgets: ["kpi_card"],
      unit: "TOMAN",
      cacheTtlSeconds: 300,
    },
    {
      capabilityId: "providers.compare",
      title: {
        fa: "مقایسه تامین‌کنندگان",
        en: "Supplier Comparison",
      },
      description:
        "Compares net spend, order count, share percentage, and on-time delivery rate across active suppliers.",
      mutating: false,
      httpMethod: "GET",
      endpointPath: "/api/v1/providers/compare",
      parameters: [
        {
          name: "range",
          type: "string",
          description: "Time window for aggregation.",
          required: false,
          enumValues: ["7d", "30d", "90d", "4w", "8w", "12w"],
        },
        {
          name: "providerId",
          type: "string",
          description: "Optional supplier ID or name filter.",
          required: false,
        },
      ],
      recommendedWidgets: ["bar_chart", "donut_chart"],
      unit: "TOMAN",
      cacheTtlSeconds: 300,
    },
    {
      capabilityId: "orders.trend",
      title: {
        fa: "روند خرید هفتگی",
        en: "Weekly Order Trend",
      },
      description:
        "Returns weekly net spend and order counts over the selected window (up to 12 weeks).",
      mutating: false,
      httpMethod: "GET",
      endpointPath: "/api/v1/orders/trend",
      parameters: [
        {
          name: "range",
          type: "string",
          description: "Time window (4w, 8w, 12w, 30d, 90d).",
          required: false,
          enumValues: ["7d", "30d", "90d", "4w", "8w", "12w"],
        },
        {
          name: "providerId",
          type: "string",
          description: "Optional supplier ID or name filter.",
          required: false,
        },
      ],
      recommendedWidgets: ["line_chart"],
      unit: "TOMAN",
      cacheTtlSeconds: 300,
    },
    {
      capabilityId: "items.top_breakdown",
      title: {
        fa: "اقلام پرتکرار و پرفروش",
        en: "Top Items Breakdown",
      },
      description:
        "Ranks top purchased restaurant items by net spend in Toman and share percentage.",
      mutating: false,
      httpMethod: "GET",
      endpointPath: "/api/v1/items/top",
      parameters: [
        {
          name: "providerId",
          type: "string",
          description: "Optional supplier ID or name filter.",
          required: false,
        },
        {
          name: "limit",
          type: "number",
          description: "Maximum number of items to return (1-20).",
          required: false,
        },
      ],
      recommendedWidgets: ["bar_list"],
      unit: "TOMAN",
      cacheTtlSeconds: 300,
    },
    {
      capabilityId: "invoices.list",
      title: {
        fa: "فهرست فاکتورها و تراکنش‌ها",
        en: "Invoices List",
      },
      description:
        "Lists recent invoices and payment settlements with status, supplier, date, and net Toman amount.",
      mutating: false,
      httpMethod: "GET",
      endpointPath: "/api/v1/invoices",
      parameters: [
        {
          name: "providerId",
          type: "string",
          description: "Optional supplier ID or name filter.",
          required: false,
        },
        {
          name: "status",
          type: "string",
          description: "Optional invoice status filter.",
          required: false,
          enumValues: ["paid", "pending", "verified"],
        },
        {
          name: "limit",
          type: "number",
          description: "Maximum number of rows to return (1-50).",
          required: false,
        },
      ],
      recommendedWidgets: ["data_table"],
      unit: "TOMAN",
      cacheTtlSeconds: 120,
    },
    {
      capabilityId: "audit.timeline",
      title: {
        fa: "خط زمانی رخدادها و ممیزی",
        en: "Audit Timeline",
      },
      description:
        "Returns recent operational and reconciliation events including price updates, settlements, and delivery alerts.",
      mutating: false,
      httpMethod: "GET",
      endpointPath: "/api/v1/audit/timeline",
      parameters: [
        {
          name: "providerId",
          type: "string",
          description: "Optional supplier ID or name filter.",
          required: false,
        },
        {
          name: "limit",
          type: "number",
          description: "Maximum number of events to return (1-30).",
          required: false,
        },
      ],
      recommendedWidgets: ["timeline"],
      unit: "NONE",
      cacheTtlSeconds: 120,
    },
  ],
  docs: [
    {
      topic: "glossary",
      title: {
        fa: "واژه‌نامه دامنه فرایتو",
        en: "Fryto Domain Glossary",
      },
      summary:
        "Core definitions for net spend, suppliers, orders, invoices, and Toman units.",
    },
    {
      topic: "metrics",
      title: {
        fa: "تعاریف شاخص‌ها و فرمول‌ها",
        en: "Metric Definitions & Rules",
      },
      summary:
        "Calculation rules for KPIs, weekly trends, AOV, and exclusion of canceled/draft orders.",
    },
    {
      topic: "pages/providers",
      title: {
        fa: "راهنمای صفحه تامین‌کنندگان",
        en: "Suppliers Page Guide",
      },
      summary:
        "Details on supplier comparison metrics, share percentages, and on-time delivery tracking.",
    },
    {
      topic: "pages/transactions",
      title: {
        fa: "راهنمای فاکتورها و تراکنش‌ها",
        en: "Invoices & Transactions Guide",
      },
      summary:
        "Invoice lifecycle statuses, settlement reconciliation, and read-only audit timeline notes.",
    },
  ],
  examplePrompts: [
    {
      prompt: {
        fa: "خرید ۴ تامین‌کننده اصلی را در ماه گذشته مقایسه کن",
        en: "Compare spend across the top 4 suppliers last month",
      },
      expectedCapabilityId: "providers.compare",
      expectedWidgetType: "bar_chart",
    },
    {
      prompt: {
        fa: "روند خرید ۱۲ هفته گذشته چگونه بوده است؟",
        en: "How has our weekly purchase trend changed over the last 12 weeks?",
      },
      expectedCapabilityId: "orders.trend",
      expectedWidgetType: "line_chart",
    },
    {
      prompt: {
        fa: "پرفروش‌ترین و پرتکرارترین اقلام خریداری‌شده چیست؟",
        en: "Show the top purchased items by spend",
      },
      expectedCapabilityId: "items.top_breakdown",
      expectedWidgetType: "bar_list",
    },
    {
      prompt: {
        fa: "آخرین فاکتورها و تراکنش‌های ثبت‌شده را نشان بده",
        en: "List the latest invoices and transactions",
      },
      expectedCapabilityId: "invoices.list",
      expectedWidgetType: "data_table",
    },
  ],
});
