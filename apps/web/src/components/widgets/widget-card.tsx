"use client";

import type {
  Locale,
  SourceRef,
  WidgetDrilldown,
  WidgetType,
} from "@buildup/shared";
import {
  Alert,
  AlertDescription,
  AlertTitle,
  Button,
  cn,
  EmptyState,
  Skeleton,
} from "@manovaspace/ui";
import {
  AlertTriangleIcon,
  ChartBarIcon,
  CheckIcon,
  ExternalLinkIcon,
  HistoryIcon,
  PlusIcon,
  TrashIcon,
} from "@manovaspace/ui/icons";
import type { ReactNode } from "react";

import { formatAsOf, getWidgetGridSpanClass } from "@/lib/format";

export type WidgetCardState = "loading" | "empty" | "error" | "success";

export interface WidgetCardProps {
  type: WidgetType;
  title: string;
  subtitle?: string;
  locale: Locale;
  sourceRef?: SourceRef;
  drilldown?: WidgetDrilldown;
  state?: WidgetCardState;
  emptyTitle?: string;
  emptyDescription?: string;
  errorMessage?: string;
  onRetry?: () => void;
  onPin?: () => void;
  onRemove?: () => void;
  onRefresh?: () => void;
  onDrilldown?: (drilldown: WidgetDrilldown) => void;
  pinned?: boolean;
  busy?: boolean;
  className?: string;
  children?: ReactNode;
}

function WidgetLoadingSkeleton({ type }: { type: WidgetType }) {
  switch (type) {
    case "kpi_card":
      return (
        <div className="flex flex-col gap-2">
          <Skeleton className="h-6 w-20" />
          <Skeleton className="h-4 w-14" />
        </div>
      );
    case "bar_chart":
    case "line_chart":
    case "donut_chart":
      return <Skeleton className="h-48 w-full sm:h-60" />;
    case "bar_list":
      return (
        <div className="flex flex-col gap-3">
          <Skeleton className="h-7 w-full" />
          <Skeleton className="h-7 w-full" />
          <Skeleton className="h-7 w-full" />
        </div>
      );
    case "data_table":
      return (
        <div className="flex flex-col gap-2">
          <Skeleton className="h-8 w-full" />
          <Skeleton className="h-10 w-full" />
          <Skeleton className="h-10 w-full" />
        </div>
      );
    case "timeline":
      return (
        <div className="flex flex-col gap-3">
          <Skeleton className="h-11 w-full" />
          <Skeleton className="h-11 w-full" />
        </div>
      );
    case "callout":
      return <Skeleton className="h-14 w-full" />;
  }
}

export function WidgetCard({
  type,
  title,
  subtitle,
  locale,
  sourceRef,
  drilldown,
  state = "success",
  emptyTitle,
  emptyDescription,
  errorMessage,
  onRetry,
  onPin,
  onRemove,
  onRefresh,
  onDrilldown,
  pinned = false,
  busy = false,
  className,
  children,
}: WidgetCardProps) {
  const isFa = locale === "fa";
  const isKpi = type === "kpi_card";
  const isCallout = type === "callout";
  const hasActions = Boolean(onPin || onRemove || onRefresh);
  const showFooter =
    !isKpi &&
    !isCallout &&
    state !== "loading" &&
    Boolean(sourceRef || (drilldown && onDrilldown));

  const labels = isFa
    ? {
        live: "زنده",
        snapshot: "اسنپ‌شات",
        emptyTitle: "داده‌ای موجود نیست",
        emptyDescription: "در بازه انتخاب‌شده رکوردی ثبت نشده است.",
        errorTitle: "خطا در بارگذاری ویجت",
        errorFallback: "دریافت داده‌ها با مشکل مواجه شد.",
        retry: "تلاش مجدد",
        pin: "افزودن به صفحه",
        pinned: "سنجاق شد",
        remove: "حذف",
        refresh: "به‌روزرسانی",
      }
    : {
        live: "Live",
        snapshot: "Snapshot",
        emptyTitle: "No data available",
        emptyDescription: "No records found for this range.",
        errorTitle: "Unable to load widget",
        errorFallback: "Failed to fetch widget data.",
        retry: "Retry",
        pin: "Pin to page",
        pinned: "Pinned",
        remove: "Remove",
        refresh: "Refresh",
      };

  // Callout widgets render directly as clean Alerts without redundant outer card chrome.
  if (isCallout && state === "success") {
    return (
      <div className={cn(getWidgetGridSpanClass(type), "min-w-0", className)}>
        {children}
      </div>
    );
  }

  return (
    <section
      className={cn(
        getWidgetGridSpanClass(type),
        "flex h-full min-w-0 flex-col rounded-2xl border border-border/70 bg-card text-card-foreground shadow-xs transition-colors",
        isKpi ? "gap-2 p-3.5 sm:p-4" : "gap-3 p-4 sm:p-5",
        className,
      )}
    >
      {/* Clean semantic header — avoids oversized 30px CardTitle */}
      <div className="flex min-w-0 items-start justify-between gap-2">
        <div className="flex min-w-0 flex-1 flex-col gap-0.5">
          <h3
            className={cn(
              "min-w-0 truncate",
              isKpi
                ? "text-xs font-medium text-muted-foreground"
                : "text-sm font-semibold leading-snug text-foreground sm:text-[15px]",
            )}
            title={title}
          >
            {title}
          </h3>
          {!isKpi && subtitle ? (
            <p className="line-clamp-1 text-xs text-muted-foreground">
              {subtitle}
            </p>
          ) : null}
        </div>

        {hasActions ? (
          <div className="-me-1 -mt-0.5 flex shrink-0 items-center gap-0.5">
            {onRefresh ? (
              <Button
                type="button"
                variant="ghost"
                size="icon-xs"
                onClick={onRefresh}
                disabled={busy}
                aria-label={labels.refresh}
                title={labels.refresh}
              >
                <HistoryIcon className="size-3.5" aria-hidden="true" />
              </Button>
            ) : null}
            {onPin ? (
              <Button
                type="button"
                variant={pinned ? "secondary" : "ghost"}
                size="icon-xs"
                onClick={onPin}
                disabled={busy || pinned}
                aria-label={pinned ? labels.pinned : labels.pin}
                title={pinned ? labels.pinned : labels.pin}
              >
                {pinned ? (
                  <CheckIcon className="size-3.5" aria-hidden="true" />
                ) : (
                  <PlusIcon className="size-3.5" aria-hidden="true" />
                )}
              </Button>
            ) : null}
            {onRemove ? (
              isKpi ? (
                <Button
                  type="button"
                  variant="outline"
                  size="icon-xs"
                  onClick={onRemove}
                  disabled={busy}
                  aria-label={labels.remove}
                  title={labels.remove}
                >
                  <TrashIcon className="size-3.5" aria-hidden="true" />
                </Button>
              ) : (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={onRemove}
                  disabled={busy}
                  aria-label={labels.remove}
                >
                  <TrashIcon className="size-3.5" aria-hidden="true" />
                  <span>{labels.remove}</span>
                </Button>
              )
            ) : null}
          </div>
        ) : null}
      </div>

      {/* Body */}
      <div className="flex min-w-0 flex-1 flex-col">
        {state === "loading" ? <WidgetLoadingSkeleton type={type} /> : null}

        {state === "empty" ? (
          <EmptyState
            icon={<ChartBarIcon className="size-5" aria-hidden="true" />}
            title={emptyTitle ?? labels.emptyTitle}
            description={emptyDescription ?? labels.emptyDescription}
            className="w-full"
          />
        ) : null}

        {state === "error" ? (
          <Alert variant="destructive">
            <div className="flex items-start gap-2.5">
              <AlertTriangleIcon
                className="mt-0.5 size-4 shrink-0"
                aria-hidden="true"
              />
              <div className="flex min-w-0 flex-1 flex-col gap-2">
                <div>
                  <AlertTitle>{labels.errorTitle}</AlertTitle>
                  <AlertDescription>
                    {errorMessage ?? labels.errorFallback}
                  </AlertDescription>
                </div>
                {onRetry ? (
                  <div className="flex">
                    <Button
                      type="button"
                      variant="outline"
                      size="xs"
                      onClick={onRetry}
                      disabled={busy}
                    >
                      {labels.retry}
                    </Button>
                  </div>
                ) : null}
              </div>
            </div>
          </Alert>
        ) : null}

        {state === "success" ? children : null}
      </div>

      {/* Quiet provenance footer on non-KPI cards only */}
      {showFooter ? (
        <div className="mt-auto flex min-w-0 flex-wrap items-center justify-between gap-2 border-t border-border/50 pt-2.5 text-[11px] text-muted-foreground">
          <div className="flex min-w-0 items-center gap-2">
            {sourceRef ? (
              <>
                <span className="inline-flex items-center gap-1.5 font-medium">
                  <span
                    aria-hidden="true"
                    className={cn(
                      "size-1.5 rounded-full",
                      sourceRef.dataMode === "live"
                        ? "bg-status-success"
                        : "bg-status-warning",
                    )}
                  />
                  <span>
                    {sourceRef.dataMode === "live"
                      ? labels.live
                      : labels.snapshot}
                  </span>
                </span>
                <span aria-hidden="true" className="text-border">
                  ·
                </span>
                <span className="truncate tabular-nums">
                  {formatAsOf(sourceRef.asOf, locale)}
                </span>
              </>
            ) : null}
          </div>

          {drilldown && onDrilldown ? (
            <Button
              type="button"
              variant="ghost"
              size="xs"
              onClick={() => onDrilldown(drilldown)}
            >
              <span>{drilldown.label}</span>
              <ExternalLinkIcon className="size-3" aria-hidden="true" />
            </Button>
          ) : null}
        </div>
      ) : null}
    </section>
  );
}
