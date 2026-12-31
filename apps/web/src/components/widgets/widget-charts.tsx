"use client";

import type { Locale, WidgetSpec, WidgetUnit } from "@buildup/shared";
import { Skeleton } from "@manovaspace/ui";
import { useEffect, useState } from "react";
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Line,
  LineChart,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";

import {
  formatCompactMetric,
  formatDeltaPercent,
  formatMetricValue,
} from "@/lib/format";

const CHART_COLORS = [
  "var(--chart-1)",
  "var(--chart-2)",
  "var(--chart-3)",
  "var(--chart-4)",
  "var(--chart-5)",
] as const;

type BarChartSpec = Extract<WidgetSpec, { type: "bar_chart" }>;
type LineChartSpec = Extract<WidgetSpec, { type: "line_chart" }>;
type DonutChartSpec = Extract<WidgetSpec, { type: "donut_chart" }>;

interface TooltipPayloadEntry {
  name?: string;
  value?: number | string | null;
  color?: string;
  dataKey?: string | number;
}

interface CustomTooltipProps {
  active?: boolean;
  payload?: TooltipPayloadEntry[];
  label?: string | number;
  locale: Locale;
  unit: WidgetUnit;
}

function ChartTooltip({
  active,
  payload,
  label,
  locale,
  unit,
}: CustomTooltipProps) {
  if (!active || !payload || payload.length === 0) {
    return null;
  }

  return (
    <div
      dir={locale === "fa" ? "rtl" : "ltr"}
      className="min-w-32 rounded-md border border-border bg-popover px-3 py-2 text-xs text-popover-foreground shadow-md"
    >
      {label !== undefined && label !== "" && (
        <div className="mb-1.5 font-medium text-foreground">
          {String(label)}
        </div>
      )}
      <div className="flex flex-col gap-1">
        {payload.map((entry, idx) => {
          const numeric =
            typeof entry.value === "number"
              ? entry.value
              : Number(entry.value ?? 0);
          return (
            <div
              key={`${String(entry.dataKey ?? idx)}`}
              className="flex items-center justify-between gap-4"
            >
              <span className="inline-flex min-w-0 items-center gap-1.5 text-muted-foreground">
                <span
                  aria-hidden="true"
                  className="size-2 shrink-0 rounded-full"
                  style={{ backgroundColor: entry.color ?? "var(--chart-1)" }}
                />
                <span className="truncate">{entry.name}</span>
              </span>
              <span className="shrink-0 font-medium text-foreground tabular-nums">
                {Number.isFinite(numeric)
                  ? formatMetricValue(numeric, unit, locale)
                  : "—"}
              </span>
            </div>
          );
        })}
      </div>
    </div>
  );
}

function ChartLegend({
  items,
}: {
  items: Array<{ key: string; label: string; color: string }>;
}) {
  if (items.length <= 1) {
    return null;
  }

  return (
    <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs text-muted-foreground">
      {items.map((item) => (
        <span key={item.key} className="inline-flex items-center gap-1.5">
          <span
            aria-hidden="true"
            className="size-2.5 shrink-0 rounded-sm"
            style={{ backgroundColor: item.color }}
          />
          <span>{item.label}</span>
        </span>
      ))}
    </div>
  );
}

function useIsMounted(): boolean {
  const [mounted, setMounted] = useState(false);
  useEffect(() => {
    setMounted(true);
  }, []);
  return mounted;
}

function shortenAxisLabel(raw: unknown): string {
  const text = String(raw ?? "").trim();
  return text.length > 18 ? `${text.slice(0, 17)}…` : text;
}

export function BarChartView({
  spec,
  locale,
}: {
  spec: BarChartSpec;
  locale: Locale;
}) {
  const mounted = useIsMounted();
  const isFa = locale === "fa";
  const { xKey, series, rows } = spec.data;

  const legendItems = series.map((s, idx) => ({
    key: s.key,
    label: s.label,
    color: CHART_COLORS[idx % CHART_COLORS.length] ?? "var(--chart-1)",
  }));

  if (!mounted) {
    return <Skeleton className="h-48 w-full sm:h-60" />;
  }

  return (
    <div className="flex w-full min-w-0 flex-col">
      <div className="h-48 w-full min-w-0 sm:h-60" dir="ltr">
        <ResponsiveContainer width="100%" height="100%" minWidth={0}>
          <BarChart
            data={rows}
            margin={
              isFa
                ? { top: 8, right: 0, left: 4, bottom: 0 }
                : { top: 8, right: 4, left: 0, bottom: 0 }
            }
          >
            <CartesianGrid
              strokeDasharray="3 3"
              vertical={false}
              stroke="var(--border)"
              strokeOpacity={0.6}
            />
            <XAxis
              dataKey={xKey}
              reversed={isFa}
              tickLine={false}
              axisLine={false}
              tickMargin={8}
              minTickGap={8}
              interval="preserveStartEnd"
              tickFormatter={shortenAxisLabel}
              tick={{ fill: "var(--muted-foreground)", fontSize: 10 }}
            />
            <YAxis
              orientation={isFa ? "right" : "left"}
              width={64}
              tickLine={false}
              axisLine={false}
              tick={{ fill: "var(--muted-foreground)", fontSize: 10 }}
              tickFormatter={(value) =>
                formatCompactMetric(Number(value), spec.unit, locale)
              }
            />
            <Tooltip
              cursor={{ fill: "var(--border)", fillOpacity: 0.25 }}
              content={<ChartTooltip locale={locale} unit={spec.unit} />}
            />
            {series.map((s, idx) => (
              <Bar
                key={s.key}
                dataKey={s.key}
                name={s.label}
                fill={
                  CHART_COLORS[idx % CHART_COLORS.length] ?? "var(--chart-1)"
                }
                radius={[6, 6, 0, 0]}
                maxBarSize={36}
              />
            ))}
          </BarChart>
        </ResponsiveContainer>
      </div>
      <ChartLegend items={legendItems} />
    </div>
  );
}

export function LineChartView({
  spec,
  locale,
}: {
  spec: LineChartSpec;
  locale: Locale;
}) {
  const mounted = useIsMounted();
  const isFa = locale === "fa";
  const { xKey, series, rows, variant } = spec.data;

  const legendItems = series.map((s, idx) => ({
    key: s.key,
    label: s.label,
    color: CHART_COLORS[idx % CHART_COLORS.length] ?? "var(--chart-1)",
  }));

  if (!mounted) {
    return <Skeleton className="h-48 w-full sm:h-60" />;
  }

  const margin = isFa
    ? { top: 8, right: 0, left: 4, bottom: 0 }
    : { top: 8, right: 4, left: 0, bottom: 0 };

  return (
    <div className="flex w-full min-w-0 flex-col">
      <div className="h-48 w-full min-w-0 sm:h-60" dir="ltr">
        <ResponsiveContainer width="100%" height="100%" minWidth={0}>
          {variant === "area" ? (
            <AreaChart data={rows} margin={margin}>
              <CartesianGrid
                strokeDasharray="3 3"
                vertical={false}
                stroke="var(--border)"
              />
              <XAxis
                dataKey={xKey}
                reversed={isFa}
                tickLine={false}
                axisLine={false}
                tickMargin={8}
                minTickGap={8}
                tick={{ fill: "var(--muted-foreground)", fontSize: 10 }}
              />
              <YAxis
                orientation={isFa ? "right" : "left"}
                width={68}
                tickLine={false}
                axisLine={false}
                tick={{ fill: "var(--muted-foreground)", fontSize: 10 }}
                tickFormatter={(value) =>
                  formatCompactMetric(Number(value), spec.unit, locale)
                }
              />
              <Tooltip
                content={<ChartTooltip locale={locale} unit={spec.unit} />}
              />
              {series.map((s, idx) => {
                const color =
                  CHART_COLORS[idx % CHART_COLORS.length] ?? "var(--chart-1)";
                return (
                  <Area
                    key={s.key}
                    type="monotone"
                    dataKey={s.key}
                    name={s.label}
                    stroke={color}
                    fill={color}
                    fillOpacity={0.16}
                    strokeWidth={2}
                  />
                );
              })}
            </AreaChart>
          ) : (
            <LineChart data={rows} margin={margin}>
              <CartesianGrid
                strokeDasharray="3 3"
                vertical={false}
                stroke="var(--border)"
              />
              <XAxis
                dataKey={xKey}
                reversed={isFa}
                tickLine={false}
                axisLine={false}
                tickMargin={8}
                minTickGap={8}
                tick={{ fill: "var(--muted-foreground)", fontSize: 10 }}
              />
              <YAxis
                orientation={isFa ? "right" : "left"}
                width={68}
                tickLine={false}
                axisLine={false}
                tick={{ fill: "var(--muted-foreground)", fontSize: 10 }}
                tickFormatter={(value) =>
                  formatCompactMetric(Number(value), spec.unit, locale)
                }
              />
              <Tooltip
                content={<ChartTooltip locale={locale} unit={spec.unit} />}
              />
              {series.map((s, idx) => {
                const color =
                  CHART_COLORS[idx % CHART_COLORS.length] ?? "var(--chart-1)";
                return (
                  <Line
                    key={s.key}
                    type="monotone"
                    dataKey={s.key}
                    name={s.label}
                    stroke={color}
                    strokeWidth={2}
                    dot={{ r: 3, fill: color }}
                    activeDot={{ r: 5 }}
                  />
                );
              })}
            </LineChart>
          )}
        </ResponsiveContainer>
      </div>
      <ChartLegend items={legendItems} />
    </div>
  );
}

export function DonutChartView({
  spec,
  locale,
}: {
  spec: DonutChartSpec;
  locale: Locale;
}) {
  const mounted = useIsMounted();
  const { slices, centerLabel } = spec.data;
  const total = slices.reduce(
    (sum, slice) => sum + (Number.isFinite(slice.value) ? slice.value : 0),
    0,
  );

  if (!mounted) {
    return <Skeleton className="h-48 w-full sm:h-56" />;
  }

  return (
    <div className="flex w-full min-w-0 flex-col gap-3">
      <div className="relative h-48 w-full min-w-0 sm:h-56" dir="ltr">
        <ResponsiveContainer width="100%" height="100%" minWidth={0}>
          <PieChart>
            <Pie
              data={slices}
              dataKey="value"
              nameKey="label"
              cx="50%"
              cy="50%"
              innerRadius="58%"
              outerRadius="82%"
              paddingAngle={2}
              stroke="var(--card)"
              strokeWidth={2}
            >
              {slices.map((slice, idx) => (
                <Cell
                  key={slice.id}
                  fill={
                    CHART_COLORS[idx % CHART_COLORS.length] ?? "var(--chart-1)"
                  }
                />
              ))}
            </Pie>
            <Tooltip
              content={<ChartTooltip locale={locale} unit={spec.unit} />}
            />
          </PieChart>
        </ResponsiveContainer>

        <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center px-4 text-center">
          <span className="text-lg font-semibold text-foreground tabular-nums">
            {formatCompactMetric(total, spec.unit, locale)}
          </span>
          {centerLabel && (
            <span className="max-w-28 truncate text-xs text-muted-foreground">
              {centerLabel}
            </span>
          )}
        </div>
      </div>

      <ul className="grid grid-cols-1 gap-x-6 gap-y-2.5 sm:grid-cols-2">
        {slices.map((slice, idx) => {
          const share = total > 0 ? (slice.value / total) * 100 : 0;
          const color =
            CHART_COLORS[idx % CHART_COLORS.length] ?? "var(--chart-1)";
          return (
            <li
              key={slice.id}
              className="flex min-w-0 items-center justify-between gap-2 text-xs"
            >
              <span className="inline-flex min-w-0 items-center gap-1.5">
                <span
                  aria-hidden="true"
                  className="size-2.5 shrink-0 rounded-sm"
                  style={{ backgroundColor: color }}
                />
                <span className="truncate text-foreground">{slice.label}</span>
              </span>
              <span className="inline-flex shrink-0 items-center gap-1 text-muted-foreground tabular-nums">
                <span>
                  {formatCompactMetric(slice.value, spec.unit, locale)}
                </span>
                <span className="text-[11px] opacity-80">
                  ({formatDeltaPercent(share, locale)})
                </span>
              </span>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
