import {
  randomBytes,
  randomUUID,
  scryptSync,
  timingSafeEqual,
} from "node:crypto";
import {
  AgentThread,
  AgentThreadMessage,
  AgentThreadSummary,
  AgentToolTrace,
  AuthUser,
  DashboardPage,
  DashboardWidgetRecord,
  DataMode,
  SourceSummary,
  WidgetSpec,
  WidgetSpecSchema,
} from "@buildup/shared";
import { Injectable, Logger } from "@nestjs/common";

import {
  getFrytoInvoices,
  getFrytoKpis,
  getFrytoOrdersTrend,
  getFrytoProvidersCompare,
  getFrytoSnapshotTimestamp,
  getFrytoTopItems,
} from "../sources/packs/fryto/adapter.js";
import {
  FRYTO_MANIFEST,
  FRYTO_MANIFEST_VERSION,
  FRYTO_SOURCE_ID,
} from "../sources/packs/fryto/manifest.js";

export interface StoredUserRecord extends AuthUser {
  passwordHash: string;
}

export interface SessionRecord {
  token: string;
  userId: string;
  createdAt: number;
  expiresAt: number;
}

export interface ReadAuditLogEntry {
  id: string;
  timestamp: string;
  userId: string | null;
  sourceId: string;
  capabilityId: string;
  params: Record<string, unknown>;
  dataMode: DataMode;
  durationMs: number;
}

interface StoredAgentThread extends AgentThread {
  ownerUserId: string | null;
}

export const SESSION_TTL_MS = 1000 * 60 * 60 * 24;
const MAX_AUDIT_ENTRIES = 500;

function hashPassword(password: string): string {
  const salt = randomBytes(16).toString("hex");
  const hash = scryptSync(password, salt, 64).toString("hex");
  return `${salt}:${hash}`;
}

function verifyPassword(password: string, storedHash: string): boolean {
  const [salt, expectedHex] = storedHash.split(":");
  if (!salt || !expectedHex) {
    return false;
  }
  const actual = scryptSync(password, salt, 64);
  const expected = Buffer.from(expectedHex, "hex");
  if (actual.length !== expected.length) {
    return false;
  }
  return timingSafeEqual(actual, expected);
}

function formatToman(value: number): string {
  return `${new Intl.NumberFormat("fa-IR").format(value)} تومان`;
}

function formatCount(value: number): string {
  return new Intl.NumberFormat("fa-IR").format(value);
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
export class InMemoryStore {
  private readonly logger = new Logger(InMemoryStore.name);
  private readonly users = new Map<string, StoredUserRecord>();
  private readonly sessions = new Map<string, SessionRecord>();
  private readonly sources = new Map<string, SourceSummary>();
  private readonly pages = new Map<string, DashboardPage>();
  private readonly threads = new Map<string, StoredAgentThread>();
  private readonly auditLog: ReadAuditLogEntry[] = [];

  constructor() {
    this.seedDemoUser();
    this.seedSources();
    this.seedPages();
  }

  private seedSources(): void {
    this.sources.set(FRYTO_SOURCE_ID, {
      id: FRYTO_MANIFEST.sourceId,
      packId: FRYTO_MANIFEST.packId,
      name: FRYTO_MANIFEST.name,
      baseUrl: FRYTO_MANIFEST.baseUrl,
      authType: FRYTO_MANIFEST.authType,
      status: "snapshot_fallback",
      readOnly: true,
      manifestVersion: FRYTO_MANIFEST.version,
      capabilityCount: FRYTO_MANIFEST.capabilities.length,
      routeCount: FRYTO_MANIFEST.routes.length,
      lastSyncedAt: getFrytoSnapshotTimestamp(),
    });
  }

  private seedDemoUser(): void {
    const email = (
      process.env.DEMO_MANAGER_EMAIL?.trim() || "manager@buildup.local"
    ).toLowerCase();
    const envPassword = process.env.DEMO_MANAGER_PASSWORD?.trim();
    const isProd = process.env.NODE_ENV === "production";

    let password: string;
    if (envPassword) {
      password = envPassword;
    } else if (!isProd) {
      password = "demo1234";
      this.logger.warn(
        `DEMO_MANAGER_PASSWORD is unset; seeded non-production demo account (${email}) with default dev password. Set DEMO_MANAGER_PASSWORD in environment for custom credentials.`,
      );
    } else {
      password = randomBytes(24).toString("base64url");
      this.logger.error(
        `DEMO_MANAGER_PASSWORD is unset in production; generated an ephemeral random password for ${email}. Configure DEMO_MANAGER_PASSWORD to enable login.`,
      );
    }

    const now = new Date().toISOString();
    const user: StoredUserRecord = {
      id: "user-manager-demo",
      username: "manager",
      email,
      displayName: "مدیر رستوران فرایتو",
      role: "manager",
      locale: "fa",
      isActive: true,
      lastLoginAt: null,
      createdAt: now,
      updatedAt: now,
      passwordHash: hashPassword(password),
    };
    this.users.set(user.id, user);
  }

  private seedPages(): void {
    const asOf = getFrytoSnapshotTimestamp();
    const kpis = getFrytoKpis({ range: "30d" });
    const providers = getFrytoProvidersCompare({ range: "30d" });
    const trend = getFrytoOrdersTrend({ range: "12w" });
    const items = getFrytoTopItems({ limit: 6 });
    const invoices = getFrytoInvoices({ limit: 6 });

    const overviewSpecs: Array<{
      id: string;
      spec: WidgetSpec;
      queryParams: Record<string, unknown>;
    }> = [
      {
        id: "w-kpi-net-spend",
        queryParams: { range: "30d" },
        spec: WidgetSpecSchema.parse({
          id: "w-kpi-net-spend",
          type: "kpi_card",
          title: "خالص خرید ماه",
          subtitle: "بدون سفارش‌های لغو و پیش‌نویس",
          locale: "fa",
          unit: "TOMAN",
          sourceRef: {
            sourceId: FRYTO_SOURCE_ID,
            capabilityId: "kpis.overview",
            manifestVersion: FRYTO_MANIFEST_VERSION,
            dataMode: "snapshot",
            asOf,
          },
          drilldown: {
            routeId: "dashboard",
            label: "مشاهده خلاصه در فرایتو",
            params: { range: "30d" },
          },
          data: {
            value: kpis.netSpend,
            formattedValue: formatToman(kpis.netSpend),
            comparisonLabel: "نسبت به ماه گذشته",
            delta: makeDelta(
              kpis.netSpend,
              kpis.prevNetSpend,
              kpis.netSpendDeltaPct,
              "ماه قبل",
            ),
          },
        }),
      },
      {
        id: "w-kpi-orders-count",
        queryParams: { range: "30d" },
        spec: WidgetSpecSchema.parse({
          id: "w-kpi-orders-count",
          type: "kpi_card",
          title: "تعداد سفارش‌ها",
          subtitle: "سفارش‌های نهایی‌شده ماه جاری",
          locale: "fa",
          unit: "COUNT",
          sourceRef: {
            sourceId: FRYTO_SOURCE_ID,
            capabilityId: "kpis.overview",
            manifestVersion: FRYTO_MANIFEST_VERSION,
            dataMode: "snapshot",
            asOf,
          },
          drilldown: {
            routeId: "orders",
            label: "مشاهده سفارش‌ها",
            params: { range: "30d" },
          },
          data: {
            value: kpis.orderCount,
            formattedValue: formatCount(kpis.orderCount),
            comparisonLabel: "نسبت به ماه گذشته",
            delta: makeDelta(
              kpis.orderCount,
              kpis.prevOrderCount,
              kpis.orderCountDeltaPct,
              "ماه قبل",
            ),
          },
        }),
      },
      {
        id: "w-kpi-active-suppliers",
        queryParams: { range: "30d" },
        spec: WidgetSpecSchema.parse({
          id: "w-kpi-active-suppliers",
          type: "kpi_card",
          title: "تعداد تامین‌کنندگان فعال",
          subtitle: "دارای حداقل یک سفارش قطعی",
          locale: "fa",
          unit: "COUNT",
          sourceRef: {
            sourceId: FRYTO_SOURCE_ID,
            capabilityId: "kpis.overview",
            manifestVersion: FRYTO_MANIFEST_VERSION,
            dataMode: "snapshot",
            asOf,
          },
          drilldown: {
            routeId: "providers",
            label: "مشاهده تامین‌کنندگان",
            params: { range: "30d" },
          },
          data: {
            value: kpis.activeSuppliers,
            formattedValue: formatCount(kpis.activeSuppliers),
            comparisonLabel: "پایدار نسبت به ماه گذشته",
            delta: makeDelta(
              kpis.activeSuppliers,
              kpis.activeSuppliers,
              0,
              "ماه قبل",
            ),
          },
        }),
      },
      {
        id: "w-kpi-aov",
        queryParams: { range: "30d" },
        spec: WidgetSpecSchema.parse({
          id: "w-kpi-aov",
          type: "kpi_card",
          title: "میانگین مبلغ سفارش",
          subtitle: "خالص خرید تقسیم بر سفارش‌های قطعی",
          locale: "fa",
          unit: "TOMAN",
          sourceRef: {
            sourceId: FRYTO_SOURCE_ID,
            capabilityId: "kpis.overview",
            manifestVersion: FRYTO_MANIFEST_VERSION,
            dataMode: "snapshot",
            asOf,
          },
          drilldown: {
            routeId: "orders",
            label: "بررسی جزئیات سفارش",
            params: { range: "30d" },
          },
          data: {
            value: kpis.avgOrderValue,
            formattedValue: formatToman(kpis.avgOrderValue),
            comparisonLabel: "نسبت به ماه گذشته",
            delta: makeDelta(
              kpis.avgOrderValue,
              kpis.prevAvgOrderValue,
              kpis.aovDeltaPct,
              "ماه قبل",
            ),
          },
        }),
      },
      {
        id: "w-bar-providers",
        queryParams: { range: "30d" },
        spec: WidgetSpecSchema.parse({
          id: "w-bar-providers",
          type: "bar_chart",
          title: "مقایسه خرید ۴ تامین‌کننده اصلی",
          subtitle: "خالص خرید ۳۰ روز گذشته به تومان",
          locale: "fa",
          unit: "TOMAN",
          sourceRef: {
            sourceId: FRYTO_SOURCE_ID,
            capabilityId: "providers.compare",
            manifestVersion: FRYTO_MANIFEST_VERSION,
            dataMode: "snapshot",
            asOf,
          },
          drilldown: {
            routeId: "providers",
            label: "تحلیل تامین‌کنندگان",
            params: { range: "30d" },
          },
          data: {
            xKey: "name",
            series: [{ key: "netSpend", label: "خالص خرید (تومان)" }],
            rows: providers.providers.map((p) => ({
              name: p.shortName,
              netSpend: p.netSpend,
            })),
            delta: makeDelta(
              providers.totalSpend,
              providers.prevTotalSpend,
              providers.deltaPct,
              "دوره قبل",
            ),
          },
        }),
      },
      {
        id: "w-line-orders-trend",
        queryParams: { range: "12w" },
        spec: WidgetSpecSchema.parse({
          id: "w-line-orders-trend",
          type: "line_chart",
          title: "روند خرید ۱۲ هفته گذشته",
          subtitle: "مجموع خرید هفتگی بر حسب تومان",
          locale: "fa",
          unit: "TOMAN",
          sourceRef: {
            sourceId: FRYTO_SOURCE_ID,
            capabilityId: "orders.trend",
            manifestVersion: FRYTO_MANIFEST_VERSION,
            dataMode: "snapshot",
            asOf,
          },
          drilldown: {
            routeId: "orders",
            label: "جزئیات روند سفارش‌ها",
            params: { range: "12w" },
          },
          data: {
            xKey: "label",
            variant: "area",
            series: [{ key: "spend", label: "خرید هفتگی (تومان)" }],
            rows: trend.points.map((pt) => ({
              label: pt.label,
              spend: pt.spend,
            })),
          },
        }),
      },
      {
        id: "w-barlist-top-items",
        queryParams: { limit: 6 },
        spec: WidgetSpecSchema.parse({
          id: "w-barlist-top-items",
          type: "bar_list",
          title: "اقلام پرتکرار و پرفروش",
          subtitle: "بیشترین سهم خرید مواد اولیه",
          locale: "fa",
          unit: "TOMAN",
          sourceRef: {
            sourceId: FRYTO_SOURCE_ID,
            capabilityId: "items.top_breakdown",
            manifestVersion: FRYTO_MANIFEST_VERSION,
            dataMode: "snapshot",
            asOf,
          },
          drilldown: {
            routeId: "items",
            label: "مشاهده لیست کامل اقلام",
            params: { limit: 6 },
          },
          data: {
            items: items.items.map((item) => ({
              id: item.id,
              label: item.label,
              value: item.value,
              sharePct: item.sharePct,
              subtitle: item.providerName,
            })),
          },
        }),
      },
      {
        id: "w-table-recent-invoices",
        queryParams: { limit: 6 },
        spec: WidgetSpecSchema.parse({
          id: "w-table-recent-invoices",
          type: "data_table",
          title: "آخرین فاکتورها و تراکنش‌ها",
          subtitle: "فاکتورهای صادرشده اخیر (فقط-خواندنی)",
          locale: "fa",
          unit: "TOMAN",
          sourceRef: {
            sourceId: FRYTO_SOURCE_ID,
            capabilityId: "invoices.list",
            manifestVersion: FRYTO_MANIFEST_VERSION,
            dataMode: "snapshot",
            asOf,
          },
          drilldown: {
            routeId: "invoices",
            label: "مشاهده همه فاکتورها",
            params: { limit: 20 },
          },
          data: {
            columns: [
              { key: "invoiceNo", label: "شماره فاکتور", kind: "text" },
              { key: "providerName", label: "تامین‌کننده", kind: "text" },
              { key: "issueDate", label: "تاریخ", kind: "date" },
              { key: "amount", label: "مبلغ (تومان)", kind: "currency" },
              { key: "statusLabel", label: "وضعیت", kind: "badge" },
            ],
            rows: invoices.rows.map((row) => ({
              invoiceNo: row.invoiceNo,
              providerName: row.providerName,
              issueDate: row.issueDate,
              amount: row.amount,
              statusLabel: row.statusLabel,
            })),
            totalRows: invoices.totalRows,
          },
        }),
      },
    ];

    const overviewPageId = "page-fryto-overview";
    this.pages.set(overviewPageId, {
      id: overviewPageId,
      sourceId: FRYTO_SOURCE_ID,
      slug: "overview",
      title: "نمای کلی فرایتو",
      layoutOrder: 0,
      isDefault: true,
      widgets: overviewSpecs.map((entry, index) => ({
        id: entry.id,
        pageId: overviewPageId,
        position: index,
        spec: entry.spec,
        queryParams: entry.queryParams,
        updatedAt: asOf,
      })),
    });

    const suppliersPageId = "page-fryto-suppliers";
    const supplierWidgets: DashboardWidgetRecord[] = [
      {
        id: "w-sup-bar-compare",
        pageId: suppliersPageId,
        position: 0,
        queryParams: { range: "30d" },
        updatedAt: asOf,
        spec: WidgetSpecSchema.parse({
          id: "w-sup-bar-compare",
          type: "bar_chart",
          title: "مقایسه حجم خرید تامین‌کنندگان",
          subtitle: "مقایسه دوره جاری و دوره قبل (تومان)",
          locale: "fa",
          unit: "TOMAN",
          sourceRef: {
            sourceId: FRYTO_SOURCE_ID,
            capabilityId: "providers.compare",
            manifestVersion: FRYTO_MANIFEST_VERSION,
            dataMode: "snapshot",
            asOf,
          },
          drilldown: {
            routeId: "providers",
            label: "جزئیات تامین‌کنندگان",
            params: { range: "30d" },
          },
          data: {
            xKey: "name",
            series: [
              { key: "netSpend", label: "دوره جاری" },
              { key: "prevNetSpend", label: "دوره قبل" },
            ],
            rows: providers.providers.map((p) => ({
              name: p.shortName,
              netSpend: p.netSpend,
              prevNetSpend: p.prevNetSpend,
            })),
          },
        }),
      },
      {
        id: "w-sup-donut-share",
        pageId: suppliersPageId,
        position: 1,
        queryParams: { range: "30d" },
        updatedAt: asOf,
        spec: WidgetSpecSchema.parse({
          id: "w-sup-donut-share",
          type: "donut_chart",
          title: "سهم هر تامین‌کننده از کل خرید",
          subtitle: "توزیع خالص خرید ۳۰ روزه",
          locale: "fa",
          unit: "TOMAN",
          sourceRef: {
            sourceId: FRYTO_SOURCE_ID,
            capabilityId: "providers.compare",
            manifestVersion: FRYTO_MANIFEST_VERSION,
            dataMode: "snapshot",
            asOf,
          },
          drilldown: {
            routeId: "providers",
            label: "تحلیل سهم تامین‌کنندگان",
            params: { range: "30d" },
          },
          data: {
            centerLabel: "کل خرید ماه",
            slices: providers.providers.map((p) => ({
              id: p.id,
              label: p.shortName,
              value: p.netSpend,
            })),
          },
        }),
      },
    ];

    this.pages.set(suppliersPageId, {
      id: suppliersPageId,
      sourceId: FRYTO_SOURCE_ID,
      slug: "suppliers",
      title: "تحلیل تامین‌کنندگان",
      layoutOrder: 1,
      isDefault: false,
      widgets: supplierWidgets,
    });
  }

  // --- Users & Auth ---

  authenticateUser(email: string, password: string): AuthUser | null {
    const normalizedEmail = email.trim().toLowerCase();
    for (const user of this.users.values()) {
      if (
        user.email === normalizedEmail &&
        verifyPassword(password, user.passwordHash)
      ) {
        return this.toPublicUser(user);
      }
    }
    return null;
  }

  findUserById(userId: string): AuthUser | null {
    const user = this.users.get(userId);
    return user ? this.toPublicUser(user) : null;
  }

  private toPublicUser(user: StoredUserRecord): AuthUser {
    return {
      id: user.id,
      username: user.username,
      email: user.email,
      displayName: user.displayName,
      role: user.role,
      locale: user.locale,
      isActive: user.isActive,
      lastLoginAt: user.lastLoginAt,
      createdAt: user.createdAt,
      updatedAt: user.updatedAt,
    };
  }

  // --- Sessions ---

  createSession(userId: string): SessionRecord {
    const now = Date.now();
    const record: SessionRecord = {
      token: randomBytes(32).toString("base64url"),
      userId,
      createdAt: now,
      expiresAt: now + SESSION_TTL_MS,
    };
    this.sessions.set(record.token, record);
    return record;
  }

  getSession(token: string): SessionRecord | null {
    const session = this.sessions.get(token);
    if (!session) {
      return null;
    }
    if (session.expiresAt <= Date.now()) {
      this.sessions.delete(token);
      return null;
    }
    return session;
  }

  deleteSession(token: string): void {
    this.sessions.delete(token);
  }

  // --- Sources ---

  listSources(): SourceSummary[] {
    return [...this.sources.values()].map((source) => structuredClone(source));
  }

  getSource(sourceId: string): SourceSummary | null {
    const source = this.sources.get(sourceId);
    return source ? structuredClone(source) : null;
  }

  hasSource(sourceId: string): boolean {
    return this.sources.has(sourceId);
  }

  upsertSource(source: SourceSummary): SourceSummary {
    const saved = structuredClone(source);
    this.sources.set(saved.id, saved);
    return structuredClone(saved);
  }

  // --- Dashboard Pages & Widgets ---

  listPages(): DashboardPage[] {
    return [...this.pages.values()]
      .sort((a, b) => a.layoutOrder - b.layoutOrder)
      .map((page) => this.clonePage(page));
  }

  getPageByIdOrSlug(idOrSlug: string): DashboardPage | null {
    const direct = this.pages.get(idOrSlug);
    if (direct) {
      return this.clonePage(direct);
    }
    for (const page of this.pages.values()) {
      if (page.slug === idOrSlug) {
        return this.clonePage(page);
      }
    }
    return null;
  }

  private findRawPage(idOrSlug: string): DashboardPage | null {
    const direct = this.pages.get(idOrSlug);
    if (direct) {
      return direct;
    }
    for (const page of this.pages.values()) {
      if (page.slug === idOrSlug) {
        return page;
      }
    }
    return null;
  }

  createPage(input: {
    sourceId: string;
    title: string;
    slug: string;
  }): DashboardPage {
    const nextOrder =
      [...this.pages.values()].reduce(
        (max, page) => Math.max(max, page.layoutOrder),
        -1,
      ) + 1;
    const page: DashboardPage = {
      id: `page-${randomUUID().slice(0, 8)}`,
      sourceId: input.sourceId,
      slug: input.slug,
      title: input.title,
      layoutOrder: nextOrder,
      isDefault: false,
      widgets: [],
    };
    this.pages.set(page.id, page);
    return this.clonePage(page);
  }

  deletePage(idOrSlug: string): boolean {
    const page = this.findRawPage(idOrSlug);
    if (!page) {
      return false;
    }
    this.pages.delete(page.id);
    return true;
  }

  pinWidget(
    pageIdOrSlug: string,
    input: {
      spec: WidgetSpec;
      queryParams: Record<string, unknown>;
      position?: number;
    },
  ): DashboardWidgetRecord | null {
    const page = this.findRawPage(pageIdOrSlug);
    if (!page) {
      return null;
    }
    const widgetId = `w-${randomUUID().slice(0, 8)}`;
    const position = input.position ?? page.widgets.length;
    const validatedSpec = WidgetSpecSchema.parse({
      ...input.spec,
      id: widgetId,
    });
    const widget: DashboardWidgetRecord = {
      id: widgetId,
      pageId: page.id,
      position,
      spec: validatedSpec,
      queryParams: input.queryParams,
      updatedAt: new Date().toISOString(),
    };
    page.widgets.push(widget);
    page.widgets.sort((a, b) => a.position - b.position);
    return structuredClone(widget);
  }

  updateWidget(
    pageIdOrSlug: string,
    widgetId: string,
    patch: {
      position?: number;
      spec?: WidgetSpec;
      queryParams?: Record<string, unknown>;
    },
  ): DashboardWidgetRecord | null {
    const page = this.findRawPage(pageIdOrSlug);
    if (!page) {
      return null;
    }
    const widget = page.widgets.find((item) => item.id === widgetId);
    if (!widget) {
      return null;
    }
    if (patch.position !== undefined) {
      widget.position = patch.position;
    }
    if (patch.spec !== undefined) {
      widget.spec = WidgetSpecSchema.parse({ ...patch.spec, id: widget.id });
    }
    if (patch.queryParams !== undefined) {
      widget.queryParams = patch.queryParams;
    }
    widget.updatedAt = new Date().toISOString();
    page.widgets.sort((a, b) => a.position - b.position);
    return structuredClone(widget);
  }

  deleteWidget(pageIdOrSlug: string, widgetId: string): boolean {
    const page = this.findRawPage(pageIdOrSlug);
    if (!page) {
      return false;
    }
    const idx = page.widgets.findIndex((item) => item.id === widgetId);
    if (idx === -1) {
      return false;
    }
    page.widgets.splice(idx, 1);
    return true;
  }

  private clonePage(page: DashboardPage): DashboardPage {
    return structuredClone({
      ...page,
      widgets: [...page.widgets].sort((a, b) => a.position - b.position),
    });
  }

  // --- Agent Conversation Threads ---

  private toThreadSummary(thread: StoredAgentThread): AgentThreadSummary {
    return {
      id: thread.id,
      sourceId: thread.sourceId,
      ...(thread.pageId ? { pageId: thread.pageId } : {}),
      title: thread.title,
      messageCount: thread.messages.length,
      createdAt: thread.createdAt,
      updatedAt: thread.updatedAt,
    };
  }

  private toPublicThread(thread: StoredAgentThread): AgentThread {
    return structuredClone({
      ...this.toThreadSummary(thread),
      messages: thread.messages,
    });
  }

  listThreads(userId: string | null, sourceId?: string): AgentThreadSummary[] {
    return [...this.threads.values()]
      .filter((thread) => thread.ownerUserId === userId)
      .filter((thread) => (!sourceId ? true : thread.sourceId === sourceId))
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
      .map((thread) => this.toThreadSummary(thread));
  }

  getThread(threadId: string, userId: string | null): AgentThread | null {
    const thread = this.threads.get(threadId);
    if (!thread || thread.ownerUserId !== userId) {
      return null;
    }
    return this.toPublicThread(thread);
  }

  appendThreadExchange(input: {
    threadId?: string;
    userId: string | null;
    sourceId: string;
    pageId?: string;
    prompt: string;
    assistantMessage: string;
    model: string;
    widgets: WidgetSpec[];
    toolTraces: AgentToolTrace[];
    refused: boolean;
  }): AgentThread {
    const now = new Date().toISOString();
    let thread = input.threadId ? this.threads.get(input.threadId) : undefined;

    if (thread && thread.ownerUserId !== input.userId) {
      thread = undefined;
    }

    if (!thread) {
      const id =
        input.threadId && !this.threads.has(input.threadId)
          ? input.threadId
          : `thr-${randomUUID().slice(0, 8)}`;
      const trimmedPrompt = input.prompt.trim().replace(/\s+/g, " ");
      const title =
        trimmedPrompt.length > 60
          ? `${trimmedPrompt.slice(0, 57)}…`
          : trimmedPrompt;
      thread = {
        id,
        ownerUserId: input.userId,
        sourceId: input.sourceId,
        ...(input.pageId ? { pageId: input.pageId } : {}),
        title: title || "New conversation",
        messageCount: 0,
        createdAt: now,
        updatedAt: now,
        messages: [],
      };
      this.threads.set(id, thread);
    }

    const userMsg: AgentThreadMessage = {
      id: `u-${randomUUID().slice(0, 8)}`,
      role: "user",
      text: input.prompt,
      createdAt: now,
    };

    const assistantMsg: AgentThreadMessage = {
      id: `a-${randomUUID().slice(0, 8)}`,
      role: "assistant",
      text: input.assistantMessage,
      model: input.model,
      widgets: input.widgets,
      toolTraces: input.toolTraces,
      refused: input.refused,
      createdAt: now,
    };

    thread.messages.push(userMsg, assistantMsg);
    thread.messageCount = thread.messages.length;
    thread.updatedAt = now;
    if (input.pageId) {
      thread.pageId = input.pageId;
    }

    return this.toPublicThread(thread);
  }

  deleteThread(threadId: string, userId: string | null): boolean {
    const thread = this.threads.get(threadId);
    if (!thread || thread.ownerUserId !== userId) {
      return false;
    }
    this.threads.delete(threadId);
    return true;
  }

  // --- Read Audit Log ---

  recordAuditLog(entry: Omit<ReadAuditLogEntry, "id" | "timestamp">): void {
    this.auditLog.push({
      ...entry,
      id: `audit-${randomUUID().slice(0, 8)}`,
      timestamp: new Date().toISOString(),
    });
    if (this.auditLog.length > MAX_AUDIT_ENTRIES) {
      this.auditLog.splice(0, this.auditLog.length - MAX_AUDIT_ENTRIES);
    }
  }

  getAuditLog(limit = 50): ReadAuditLogEntry[] {
    return structuredClone(this.auditLog.slice(-limit).reverse());
  }
}
