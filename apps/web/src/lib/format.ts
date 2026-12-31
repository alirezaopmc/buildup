import type { Locale, WidgetType, WidgetUnit } from "@buildup/shared";
import { formatToman, persianizeDigits, shortAmount } from "@manovaspace/ui";
import { formatPersianDate } from "@manovaspace/ui/experimental";

const TEHRAN_TZ = "Asia/Tehran";

function formatNumber(
  value: number,
  locale: Locale,
  maximumFractionDigits = 2,
): string {
  if (!Number.isFinite(value)) {
    return locale === "fa" ? "—" : "-";
  }
  const intlLocale = locale === "fa" ? "fa-IR" : "en-US";
  const formatted = new Intl.NumberFormat(intlLocale, {
    maximumFractionDigits,
  }).format(value);
  return locale === "fa" ? persianizeDigits(formatted) : formatted;
}

export function formatMetricValue(
  value: number,
  unit: WidgetUnit,
  locale: Locale,
): string {
  if (!Number.isFinite(value)) {
    return locale === "fa" ? "—" : "-";
  }

  switch (unit) {
    case "TOMAN": {
      const rounded = Math.round(value);
      const formatted = formatToman(rounded, { showUnit: true, locale });
      return locale === "fa" ? persianizeDigits(formatted) : formatted;
    }
    case "RIAL": {
      const num = formatNumber(Math.round(value), locale, 0);
      return locale === "fa" ? `${num} ریال` : `${num} IRR`;
    }
    case "COUNT":
      return formatNumber(value, locale, 0);
    case "PERCENT": {
      const num = formatNumber(value, locale, 1);
      return locale === "fa" ? `${num}٪` : `${num}%`;
    }
    case "HOURS": {
      const num = formatNumber(value, locale, 1);
      return locale === "fa" ? `${num} ساعت` : `${num} h`;
    }
    case "DAYS": {
      const num = formatNumber(value, locale, 1);
      return locale === "fa" ? `${num} روز` : `${num} d`;
    }
    case "NONE":
      return formatNumber(value, locale, 2);
  }
}

export function formatCompactMetric(
  value: number,
  unit: WidgetUnit,
  locale: Locale,
  includeUnit = true,
): string {
  if (!Number.isFinite(value)) {
    return locale === "fa" ? "—" : "-";
  }

  if (locale === "fa") {
    switch (unit) {
      case "TOMAN":
      case "RIAL": {
        const abs = Math.abs(value);
        if (abs >= 1_000_000_000) {
          return `${formatNumber(value / 1_000_000_000, "fa", 1)} میلیارد`;
        }
        if (abs >= 1_000_000) {
          return `${formatNumber(value / 1_000_000, "fa", abs >= 100_000_000 ? 0 : 1)} میلیون`;
        }
        if (abs >= 1_000) {
          return `${formatNumber(value / 1_000, "fa", 0)} هزار`;
        }
        return shortAmount(value) || persianizeDigits(0);
      }
      case "PERCENT":
        return `${formatNumber(value, "fa", 1)}٪`;
      case "HOURS":
        return `${formatNumber(value, "fa", 1)} س`;
      case "DAYS":
        return `${formatNumber(value, "fa", 1)} ر`;
      case "COUNT":
      case "NONE":
        return Math.abs(value) >= 1000
          ? shortAmount(value)
          : formatNumber(value, "fa", unit === "COUNT" ? 0 : 1);
    }
  }

  const compact = new Intl.NumberFormat("en-US", {
    notation: "compact",
    maximumFractionDigits: 1,
  }).format(value);

  switch (unit) {
    case "TOMAN":
      return includeUnit ? `${compact} T` : compact;
    case "RIAL":
      return includeUnit ? `${compact} IRR` : compact;
    case "PERCENT":
      return `${formatNumber(value, "en", 1)}%`;
    case "HOURS":
      return `${formatNumber(value, "en", 1)}h`;
    case "DAYS":
      return `${formatNumber(value, "en", 1)}d`;
    case "COUNT":
    case "NONE":
      return compact;
  }
}

export function formatDeltaPercent(pct: number, locale: Locale): string {
  if (!Number.isFinite(pct)) {
    return locale === "fa" ? "—" : "-";
  }
  const abs = Math.abs(pct);
  const formatted = formatNumber(abs, locale, 1);
  return locale === "fa" ? `${formatted}٪` : `${formatted}%`;
}

export function formatShortDate(iso: string, locale: Locale): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) {
    return iso;
  }
  if (locale === "fa") {
    const formatted = formatPersianDate(date, {
      format: "short",
      timeZone: TEHRAN_TZ,
    });
    return formatted ? persianizeDigits(formatted) : iso;
  }
  return new Intl.DateTimeFormat("en-US", {
    month: "short",
    day: "numeric",
    timeZone: TEHRAN_TZ,
  }).format(date);
}

export function formatAsOf(iso: string, locale: Locale): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) {
    return iso;
  }

  if (locale === "fa") {
    const datePart = formatPersianDate(date, {
      format: "short",
      timeZone: TEHRAN_TZ,
    });
    let timePart = "";
    try {
      timePart = persianizeDigits(
        new Intl.DateTimeFormat("fa-IR", {
          hour: "2-digit",
          minute: "2-digit",
          hour12: false,
          timeZone: TEHRAN_TZ,
        }).format(date),
      );
    } catch {
      timePart = "";
    }
    if (datePart && timePart) {
      return `${persianizeDigits(datePart)} · ${timePart}`;
    }
    return datePart ? persianizeDigits(datePart) : iso;
  }

  return new Intl.DateTimeFormat("en-US", {
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
    timeZone: TEHRAN_TZ,
  }).format(date);
}

export function getWidgetGridSpanClass(type: WidgetType): string {
  switch (type) {
    case "kpi_card":
      return "col-span-6 md:col-span-3";
    case "bar_chart":
    case "line_chart":
    case "donut_chart":
    case "bar_list":
      return "col-span-12 lg:col-span-6";
    case "data_table":
    case "timeline":
    case "callout":
      return "col-span-12";
  }
}

export function formatUnitLabel(unit: WidgetUnit, locale: Locale): string {
  switch (unit) {
    case "TOMAN":
      return locale === "fa" ? "تومان" : "Toman";
    case "RIAL":
      return locale === "fa" ? "ریال" : "IRR";
    case "PERCENT":
      return "%";
    case "HOURS":
      return locale === "fa" ? "ساعت" : "hours";
    case "DAYS":
      return locale === "fa" ? "روز" : "days";
    case "COUNT":
    case "NONE":
      return "";
  }
}
