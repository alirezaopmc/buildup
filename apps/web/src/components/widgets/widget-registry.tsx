"use client";

import type {
  Locale,
  WidgetDrilldown,
  WidgetSpec,
  WidgetUnit,
} from "@buildup/shared";
import {
  Alert,
  AlertDescription,
  Badge,
  BarList,
  type BarListItem,
  cn,
  persianizeDigits,
  Row,
  RowList,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@manovaspace/ui";
import {
  AlertTriangleIcon,
  CheckIcon,
  InformationCircleIcon,
} from "@manovaspace/ui/icons";
import type { ReactNode } from "react";

import {
  formatAsOf,
  formatCompactMetric,
  formatDeltaPercent,
  formatMetricValue,
  formatShortDate,
  formatUnitLabel,
} from "@/lib/format";

import { WidgetCard, type WidgetCardState } from "./widget-card";
import { BarChartView, DonutChartView, LineChartView } from "./widget-charts";

type KpiCardSpec = Extract<WidgetSpec, { type: "kpi_card" }>;
type BarListSpec = Extract<WidgetSpec, { type: "bar_list" }>;
type DataTableSpec = Extract<WidgetSpec, { type: "data_table" }>;
type TimelineSpec = Extract<WidgetSpec, { type: "timeline" }>;
type CalloutSpec = Extract<WidgetSpec, { type: "callout" }>;

export interface WidgetRendererProps {
  spec: WidgetSpec;
  locale?: Locale;
  state?: WidgetCardState;
  errorMessage?: string;
  onRetry?: () => void;
  onPin?: () => void;
  onRemove?: () => void;
  onRefresh?: () => void;
  onDrilldown?: (drilldown: WidgetDrilldown) => void;
  pinned?: boolean;
  busy?: boolean;
  className?: string;
}

export interface WidgetGridProps {
  children: ReactNode;
  className?: string;
}

const HALF_WIDTH_WIDGET_TYPES = new Set<WidgetSpec["type"]>([
  "bar_chart",
  "line_chart",
  "donut_chart",
  "bar_list",
]);

/**
 * Returns the ID of the trailing half-width widget when the count is odd,
 * allowing it to expand cleanly to full width (`lg:col-span-12`).
 */
export function getLastOddHalfWidthWidgetId(
  widgets: ReadonlyArray<{ id: string; spec: Pick<WidgetSpec, "type"> }>,
): string | null {
  const halfWidgets = widgets.filter((w) =>
    HALF_WIDTH_WIDGET_TYPES.has(w.spec.type),
  );
  if (halfWidgets.length % 2 === 1) {
    return halfWidgets[halfWidgets.length - 1]?.id ?? null;
  }
  return null;
}

export function WidgetGrid({ children, className }: WidgetGridProps) {
  return (
    <div className={cn("grid grid-cols-12 gap-3 sm:gap-4", className)}>
      {children}
    </div>
  );
}

function KpiCardContent({
  spec,
  locale,
}: {
  spec: KpiCardSpec;
  locale: Locale;
}) {
  const { value, comparisonLabel, delta } = spec.data;
  const displayValue = formatCompactMetric(value, spec.unit, locale, false);
  const unitHint =
    spec.unit === "TOMAN" || spec.unit === "RIAL"
      ? formatUnitLabel(spec.unit, locale)
      : "";

  const comparisonText = comparisonLabel?.trim() || delta?.label;

  const isSpendMetric = /spend|aov|خرید|مبلغ/i.test(`${spec.id} ${spec.title}`);
  const isUp = delta?.direction === "up";
  const isDown = delta?.direction === "down";
  const deltaArrow = isUp ? "↑" : isDown ? "↓" : "→";

  return (
    <div className="flex min-w-0 flex-1 flex-col justify-between gap-2.5">
      <div
        className="flex min-w-0 items-baseline gap-1"
        title={formatMetricValue(value, spec.unit, locale)}
      >
        <span
          className={cn(
            "truncate text-lg font-bold tracking-tight text-foreground xl:text-2xl",
            locale === "en" && "tabular-nums",
          )}
        >
          {displayValue}
        </span>
        {unitHint ? (
          <span className="shrink-0 text-[11px] font-medium text-muted-foreground">
            {unitHint}
          </span>
        ) : null}
      </div>

      {delta || comparisonText ? (
        <div className="flex min-w-0 items-center justify-between gap-1.5 text-[11px]">
          {delta ? (
            <span
              className={cn(
                "inline-flex shrink-0 items-center gap-0.5 rounded-full px-1.5 py-0.5 font-semibold",
                locale === "en" && "tabular-nums",
                isSpendMetric
                  ? "bg-muted text-foreground"
                  : isUp
                    ? "bg-status-success/12 text-status-success"
                    : isDown
                      ? "bg-destructive/12 text-destructive"
                      : "bg-muted text-muted-foreground",
              )}
            >
              <span aria-hidden="true">{deltaArrow}</span>
              <span>
                {delta.pct !== null
                  ? formatDeltaPercent(delta.pct, locale)
                  : formatCompactMetric(delta.abs, spec.unit, locale)}
              </span>
            </span>
          ) : null}
          {comparisonText ? (
            <span className="truncate text-muted-foreground">
              {comparisonText}
            </span>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

function BarListContent({
  spec,
  locale,
}: {
  spec: BarListSpec;
  locale: Locale;
}) {
  const hasSharePct = spec.data.items.some(
    (item) =>
      typeof item.sharePct === "number" && Number.isFinite(item.sharePct),
  );

  // When explicit share percentages are provided, scale each bar directly to 0–100%
  // rather than stretching the largest share to fill the entire track.
  if (hasSharePct) {
    return (
      <ol aria-label={spec.title} className="flex flex-col gap-3">
        {spec.data.items.map((item) => {
          const pct = Math.min(100, Math.max(0, item.sharePct ?? 0));
          const formatted = formatCompactMetric(item.value, spec.unit, locale);
          const valueLabel =
            item.sharePct !== undefined
              ? `${formatted} (${formatDeltaPercent(item.sharePct, locale)})`
              : formatted;
          return (
            <li key={item.id} className="flex flex-col gap-1.5">
              <div className="flex items-baseline justify-between gap-3 text-sm">
                <div className="min-w-0">
                  <div className="truncate text-foreground">{item.label}</div>
                  {item.subtitle ? (
                    <div className="truncate text-xs text-muted-foreground">
                      {item.subtitle}
                    </div>
                  ) : null}
                </div>
                <span className="shrink-0 font-medium text-foreground tabular-nums">
                  {valueLabel}
                </span>
              </div>
              <div className="h-2 w-full overflow-hidden rounded-full bg-muted">
                {pct > 0 ? (
                  <div
                    aria-hidden="true"
                    className="h-full rounded-full bg-primary"
                    style={{ inlineSize: `${pct}%` }}
                  />
                ) : null}
              </div>
            </li>
          );
        })}
      </ol>
    );
  }

  const items: BarListItem[] = spec.data.items.map((item) => ({
    key: item.id,
    label: item.label,
    value: item.value,
    valueLabel: formatCompactMetric(item.value, spec.unit, locale),
    description: item.subtitle,
  }));

  return <BarList items={items} label={spec.title} />;
}

function getTableStatusBadgeVariant(
  label: string,
): "success" | "warning" | "danger" | "secondary" | "neutral" {
  const normalized = label
    .trim()
    .toLowerCase()
    .replace(/\u200c/g, " ");
  if (
    normalized.includes("پرداخت نشده") ||
    normalized.includes("پرداختنشده") ||
    normalized.includes("تسویه نشده") ||
    normalized.includes("تسویهنشده") ||
    normalized.includes("unpaid") ||
    normalized.includes("unsettled") ||
    normalized.includes("overdue") ||
    normalized.includes("گذشته از موعد") ||
    normalized.includes("سررسید گذشته") ||
    normalized.includes("ناموفق") ||
    normalized.includes("failed") ||
    normalized.includes("لغو") ||
    normalized.includes("cancelled")
  ) {
    return "danger";
  }
  if (
    normalized.includes("پرداخت") ||
    normalized.includes("تسویه") ||
    normalized.includes("paid") ||
    normalized.includes("settled")
  ) {
    return "success";
  }
  if (
    normalized.includes("در انتظار") ||
    normalized.includes("pending") ||
    normalized.includes("معلق")
  ) {
    return "warning";
  }
  if (
    normalized.includes("تایید") ||
    normalized.includes("تأیید") ||
    normalized.includes("verified") ||
    normalized.includes("approved")
  ) {
    return "secondary";
  }
  return "neutral";
}

function formatTableCellValue(
  raw: string | number | null | undefined,
  kind: DataTableSpec["data"]["columns"][number]["kind"],
  unit: WidgetUnit,
  locale: Locale,
): string {
  if (raw === null || raw === undefined || raw === "") {
    return locale === "fa" ? "—" : "-";
  }
  switch (kind) {
    case "currency": {
      const numeric = typeof raw === "number" ? raw : Number(raw);
      return Number.isFinite(numeric)
        ? formatMetricValue(
            numeric,
            unit === "TOMAN" || unit === "RIAL" ? unit : "TOMAN",
            locale,
          )
        : String(raw);
    }
    case "number": {
      const numeric = typeof raw === "number" ? raw : Number(raw);
      return Number.isFinite(numeric)
        ? formatMetricValue(numeric, "COUNT", locale)
        : String(raw);
    }
    case "date":
      return formatShortDate(String(raw), locale);
    case "badge":
    case "text":
      return String(raw);
  }
}

function DataTableContent({
  spec,
  locale,
}: {
  spec: DataTableSpec;
  locale: Locale;
}) {
  const { columns, rows, totalRows } = spec.data;
  const primaryCol = columns[0];
  const secondaryCols = columns.slice(1);
  const isFa = locale === "fa";

  const showTotalNote =
    totalRows !== undefined && totalRows > rows.length && rows.length > 0;

  return (
    <div className="flex w-full min-w-0 flex-col gap-2">
      {/* Mobile-first stacked row cards */}
      <div className="md:hidden">
        <RowList variant="flush" bleed={false}>
          {rows.map((row, rowIndex) => {
            const primaryRaw = primaryCol ? row[primaryCol.key] : undefined;
            const primaryText = primaryCol
              ? formatTableCellValue(
                  primaryRaw,
                  primaryCol.kind,
                  spec.unit,
                  locale,
                )
              : "";
            const rowKey = `${String(primaryRaw ?? rowIndex)}-${rowIndex}`;

            return (
              <Row key={rowKey} gutter="sm">
                <div className="flex w-full min-w-0 flex-col gap-1.5 py-1">
                  <div className="flex items-center justify-between gap-2">
                    {primaryCol?.kind === "badge" ? (
                      <Badge variant={getTableStatusBadgeVariant(primaryText)}>
                        {primaryText}
                      </Badge>
                    ) : (
                      <span className="truncate text-sm font-medium text-foreground">
                        {primaryText}
                      </span>
                    )}
                  </div>
                  {secondaryCols.length > 0 && (
                    <dl className="grid grid-cols-2 gap-x-4 gap-y-1.5 text-xs">
                      {secondaryCols.map((col) => {
                        const cellText = formatTableCellValue(
                          row[col.key],
                          col.kind,
                          spec.unit,
                          locale,
                        );
                        return (
                          <div
                            key={col.key}
                            className="flex min-w-0 flex-col gap-0.5 text-start"
                          >
                            <dt className="truncate text-muted-foreground">
                              {col.kind === "currency"
                                ? col.label.replace(/\s*\([^)]*\)\s*$/u, "")
                                : col.label}
                            </dt>
                            <dd
                              className={cn(
                                "min-w-0 break-words [overflow-wrap:anywhere] text-foreground",
                                (col.kind === "number" ||
                                  col.kind === "currency") &&
                                  "font-medium tabular-nums",
                              )}
                            >
                              {col.kind === "badge" ? (
                                <Badge
                                  variant={getTableStatusBadgeVariant(cellText)}
                                >
                                  {cellText}
                                </Badge>
                              ) : (
                                cellText
                              )}
                            </dd>
                          </div>
                        );
                      })}
                    </dl>
                  )}
                </div>
              </Row>
            );
          })}
        </RowList>
      </div>

      {/* Desktop semantic table */}
      <div className="hidden overflow-x-auto md:block">
        <Table className="w-full">
          <TableHeader>
            <TableRow>
              {columns.map((col) => {
                const isNumeric =
                  col.kind === "number" || col.kind === "currency";
                const cleanLabel =
                  col.kind === "currency"
                    ? col.label.replace(/\s*\([^)]*\)\s*$/u, "")
                    : col.label;
                return (
                  <TableHead
                    key={col.key}
                    className={cn(isNumeric && "text-end")}
                  >
                    {cleanLabel}
                  </TableHead>
                );
              })}
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.map((row, rowIndex) => {
              const firstVal = primaryCol ? row[primaryCol.key] : rowIndex;
              const rowKey = `${String(firstVal ?? rowIndex)}-${rowIndex}`;
              return (
                <TableRow key={rowKey}>
                  {columns.map((col) => {
                    const isNumeric =
                      col.kind === "number" || col.kind === "currency";
                    const text = formatTableCellValue(
                      row[col.key],
                      col.kind,
                      spec.unit,
                      locale,
                    );
                    return (
                      <TableCell
                        key={col.key}
                        className={cn(isNumeric && "text-end")}
                      >
                        {col.kind === "badge" ? (
                          <Badge variant={getTableStatusBadgeVariant(text)}>
                            {text}
                          </Badge>
                        ) : isNumeric ? (
                          <span className="font-medium tabular-nums">
                            {text}
                          </span>
                        ) : (
                          text
                        )}
                      </TableCell>
                    );
                  })}
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
      </div>

      {showTotalNote && (
        <p className="text-xs text-muted-foreground tabular-nums">
          {isFa
            ? `نمایش ${persianizeDigits(rows.length)} از ${persianizeDigits(totalRows)} ردیف`
            : `Showing ${rows.length} of ${totalRows} rows`}
        </p>
      )}
    </div>
  );
}

function mapSeverityBadge(
  severity: TimelineSpec["data"]["events"][number]["severity"],
  locale: Locale,
): {
  variant: "success" | "warning" | "danger" | "neutral";
  label: string;
} {
  const isFa = locale === "fa";
  switch (severity) {
    case "success":
      return { variant: "success", label: isFa ? "موفق" : "OK" };
    case "warning":
      return { variant: "warning", label: isFa ? "هشدار" : "Warning" };
    case "error":
      return { variant: "danger", label: isFa ? "خطا" : "Error" };
    default:
      return { variant: "neutral", label: isFa ? "رویداد" : "Info" };
  }
}

function TimelineContent({
  spec,
  locale,
}: {
  spec: TimelineSpec;
  locale: Locale;
}) {
  return (
    <ol className="flex flex-col gap-3">
      {spec.data.events.map((event) => {
        const badge = mapSeverityBadge(event.severity, locale);
        return (
          <li
            key={event.id}
            className="flex flex-col gap-1 border-s-2 border-border ps-3"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex min-w-0 flex-wrap items-center gap-2">
                <span className="text-sm font-medium text-foreground">
                  {event.title}
                </span>
                {event.severity && (
                  <Badge variant={badge.variant}>{badge.label}</Badge>
                )}
              </div>
              <time className="shrink-0 text-xs text-muted-foreground tabular-nums">
                {formatAsOf(event.timestamp, locale)}
              </time>
            </div>
            {(event.actor || event.summary) && (
              <p className="text-xs leading-relaxed text-muted-foreground">
                {event.actor && (
                  <span className="font-medium text-foreground">
                    {event.actor}
                    {event.summary ? " · " : ""}
                  </span>
                )}
                {event.summary}
              </p>
            )}
          </li>
        );
      })}
    </ol>
  );
}

function CalloutContent({ spec }: { spec: CalloutSpec }) {
  const variant = spec.data.variant === "info" ? "default" : spec.data.variant;
  const Icon =
    spec.data.variant === "success"
      ? CheckIcon
      : spec.data.variant === "warning" || spec.data.variant === "destructive"
        ? AlertTriangleIcon
        : InformationCircleIcon;

  return (
    <Alert variant={variant}>
      <div className="flex items-start gap-2.5">
        <Icon className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
        <div className="flex min-w-0 flex-col gap-0.5">
          <span className="text-sm font-semibold text-foreground">
            {spec.title}
          </span>
          <AlertDescription>{spec.data.body}</AlertDescription>
        </div>
      </div>
    </Alert>
  );
}

function isSpecEmpty(spec: WidgetSpec): boolean {
  switch (spec.type) {
    case "bar_chart":
    case "line_chart":
    case "data_table":
      return spec.data.rows.length === 0;
    case "bar_list":
      return spec.data.items.length === 0;
    case "donut_chart":
      return spec.data.slices.length === 0;
    case "timeline":
      return spec.data.events.length === 0;
    case "kpi_card":
    case "callout":
      return false;
  }
}

export function WidgetRenderer({
  spec,
  locale,
  state,
  errorMessage,
  onRetry,
  onPin,
  onRemove,
  onRefresh,
  onDrilldown,
  pinned,
  busy,
  className,
}: WidgetRendererProps) {
  const resolvedLocale: Locale = locale ?? spec.locale ?? "fa";
  const resolvedState: WidgetCardState =
    state ?? (isSpecEmpty(spec) ? "empty" : "success");

  let body: ReactNode = null;
  switch (spec.type) {
    case "kpi_card":
      body = <KpiCardContent spec={spec} locale={resolvedLocale} />;
      break;
    case "bar_chart":
      body = <BarChartView spec={spec} locale={resolvedLocale} />;
      break;
    case "line_chart":
      body = <LineChartView spec={spec} locale={resolvedLocale} />;
      break;
    case "donut_chart":
      body = <DonutChartView spec={spec} locale={resolvedLocale} />;
      break;
    case "bar_list":
      body = <BarListContent spec={spec} locale={resolvedLocale} />;
      break;
    case "data_table":
      body = <DataTableContent spec={spec} locale={resolvedLocale} />;
      break;
    case "timeline":
      body = <TimelineContent spec={spec} locale={resolvedLocale} />;
      break;
    case "callout":
      body = <CalloutContent spec={spec} />;
      break;
  }

  return (
    <WidgetCard
      type={spec.type}
      title={spec.title}
      subtitle={spec.subtitle}
      locale={resolvedLocale}
      sourceRef={spec.sourceRef}
      drilldown={spec.drilldown}
      state={resolvedState}
      errorMessage={errorMessage}
      onRetry={onRetry}
      onPin={onPin}
      onRemove={onRemove}
      onRefresh={onRefresh}
      onDrilldown={onDrilldown}
      pinned={pinned}
      busy={busy}
      className={className}
    >
      {body}
    </WidgetCard>
  );
}
