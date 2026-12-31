import type { DashboardPage, Locale, WidgetSpec } from "@buildup/shared";

const PAGE_TITLE_EN: Record<string, string> = {
  "نمای کلی فرایتو": "Fryto Overview",
  "تحلیل تامین‌کنندگان": "Supplier Analysis",
};

const TEXT_EN: Record<string, string> = {
  // Widget titles & subtitles
  "خالص خرید ماه": "Monthly Net Spend",
  "بدون سفارش‌های لغو و پیش‌نویس": "Excludes canceled and draft orders",
  "تعداد سفارش‌ها": "Total Orders",
  "سفارش‌های نهایی‌شده ماه جاری": "Completed orders this month",
  "تعداد تامین‌کنندگان فعال": "Active Suppliers",
  "دارای حداقل یک سفارش قطعی": "With at least one confirmed order",
  "میانگین مبلغ سفارش": "Average Order Value",
  "خالص خرید تقسیم بر سفارش‌های قطعی": "Net spend divided by confirmed orders",
  "مقایسه خرید ۴ تامین‌کننده اصلی": "Top 4 Suppliers Spend",
  "خالص خرید ۳۰ روز گذشته به تومان": "Net spend over the last 30 days (Toman)",
  "روند خرید ۱۲ هفته گذشته": "12-Week Spend Trend",
  "مجموع خرید هفتگی بر حسب تومان": "Weekly spend total (Toman)",
  "اقلام پرتکرار و پرفروش": "Top Purchased Items",
  "بیشترین سهم خرید مواد اولیه": "Highest share of ingredient spend",
  "آخرین فاکتورها و تراکنش‌ها": "Recent Invoices",
  "فاکتورهای صادرشده اخیر (فقط-خواندنی)": "Latest issued invoices (read-only)",
  "مقایسه حجم خرید تامین‌کنندگان": "Supplier Spend Comparison",
  "مقایسه دوره جاری و دوره قبل (تومان)": "Current vs previous period (Toman)",
  "سهم هر تامین‌کننده از کل خرید": "Supplier Share of Spend",
  "توزیع خالص خرید ۳۰ روزه": "Distribution of 30-day net spend",

  // Comparison & delta labels
  "نسبت به ماه گذشته": "vs last month",
  "پایدار نسبت به ماه گذشته": "vs last month",
  "ماه قبل": "last month",
  "دوره قبل": "previous period",

  // Drilldown labels
  "مشاهده خلاصه در فرایتو": "View summary in Fryto",
  "مشاهده سفارش‌ها": "View orders",
  "مشاهده تامین‌کنندگان": "View suppliers",
  "بررسی جزئیات سفارش": "View order details",
  "تحلیل تامین‌کنندگان": "Analyze suppliers",
  "جزئیات روند سفارش‌ها": "Order trend details",
  "مشاهده لیست کامل اقلام": "View all items",
  "مشاهده همه فاکتورها": "View all invoices",
  "جزئیات تامین‌کنندگان": "Supplier details",
  "تحلیل سهم تامین‌کنندگان": "Analyze supplier share",

  // Chart series & donut center
  "خالص خرید (تومان)": "Net spend",
  "خرید هفتگی (تومان)": "Weekly spend",
  "دوره جاری": "Current period",
  "کل خرید ماه": "Total spend",

  // Table headers
  "شماره فاکتور": "Invoice #",
  تامین‌کننده: "Supplier",
  تاریخ: "Date",
  "مبلغ (تومان)": "Amount",
  مبلغ: "Amount",
  وضعیت: "Status",

  // Invoice statuses
  پرداخت‌شده: "Paid",
  "پرداخت شده": "Paid",
  تسویه‌شده: "Settled",
  "تسویه شده": "Settled",
  تایید‌شده: "Approved",
  "تایید شده": "Approved",
  تأیید‌شده: "Approved",
  "تأیید شده": "Approved",
  "تایید مالی": "Finance approved",
  "تأیید مالی": "Finance approved",
  "در انتظار پرداخت": "Pending",
  "در انتظار تایید": "Pending approval",
  "در انتظار تأیید": "Pending approval",
  "در انتظار": "Pending",
};

function tr(value: string, locale: Locale): string {
  if (locale === "fa") return value;
  const trimmed = value.trim();
  return TEXT_EN[trimmed] ?? value;
}

function localizeAxisLabel(label: string, locale: Locale): string {
  if (locale === "fa") return label;
  const weekMatch = label.trim().match(/^هفته\s+([0-9۰-۹٠-٩]+)$/);
  if (weekMatch?.[1]) {
    const latin = weekMatch[1]
      .replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 0x06f0))
      .replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660));
    return `Week ${latin}`;
  }
  return tr(label, locale);
}

export function localizeWidgetSpec(
  spec: WidgetSpec,
  locale: Locale,
): WidgetSpec {
  if (locale === "fa") {
    return spec;
  }

  const base = {
    title: tr(spec.title, locale),
    subtitle: spec.subtitle ? tr(spec.subtitle, locale) : spec.subtitle,
    locale,
    drilldown: spec.drilldown
      ? {
          ...spec.drilldown,
          label: tr(spec.drilldown.label, locale),
        }
      : undefined,
  };

  switch (spec.type) {
    case "kpi_card":
      return {
        ...spec,
        ...base,
        data: {
          ...spec.data,
          comparisonLabel: spec.data.comparisonLabel
            ? tr(spec.data.comparisonLabel, locale)
            : spec.data.comparisonLabel,
          delta: spec.data.delta
            ? {
                ...spec.data.delta,
                label: spec.data.delta.label
                  ? tr(spec.data.delta.label, locale)
                  : spec.data.delta.label,
              }
            : spec.data.delta,
        },
      };
    case "bar_chart":
      return {
        ...spec,
        ...base,
        data: {
          ...spec.data,
          series: spec.data.series.map((s) => ({
            ...s,
            label: tr(s.label, locale),
          })),
          delta: spec.data.delta
            ? {
                ...spec.data.delta,
                label: spec.data.delta.label
                  ? tr(spec.data.delta.label, locale)
                  : spec.data.delta.label,
              }
            : spec.data.delta,
        },
      };
    case "line_chart":
      return {
        ...spec,
        ...base,
        data: {
          ...spec.data,
          series: spec.data.series.map((s) => ({
            ...s,
            label: tr(s.label, locale),
          })),
          rows: spec.data.rows.map((row) => {
            const xVal = row[spec.data.xKey];
            if (typeof xVal !== "string") return row;
            return {
              ...row,
              [spec.data.xKey]: localizeAxisLabel(xVal, locale),
            };
          }),
        },
      };
    case "donut_chart":
      return {
        ...spec,
        ...base,
        data: {
          ...spec.data,
          centerLabel: spec.data.centerLabel
            ? tr(spec.data.centerLabel, locale)
            : spec.data.centerLabel,
        },
      };
    case "data_table":
      return {
        ...spec,
        ...base,
        data: {
          ...spec.data,
          columns: spec.data.columns.map((col) => ({
            ...col,
            label: tr(col.label, locale),
          })),
          rows: spec.data.rows.map((row) => {
            const nextRow = { ...row };
            for (const col of spec.data.columns) {
              if (
                col.kind === "badge" &&
                typeof nextRow[col.key] === "string"
              ) {
                nextRow[col.key] = tr(nextRow[col.key] as string, locale);
              }
            }
            return nextRow;
          }),
        },
      };
    case "bar_list":
    case "timeline":
    case "callout":
      return {
        ...spec,
        ...base,
      };
  }
}

export function localizeDashboardPage(
  page: DashboardPage,
  locale: Locale,
): DashboardPage {
  if (locale === "fa") {
    return page;
  }

  return {
    ...page,
    title: PAGE_TITLE_EN[page.title.trim()] ?? page.title,
    widgets: page.widgets.map((widget) => ({
      ...widget,
      spec: localizeWidgetSpec(widget.spec, locale),
    })),
  };
}
