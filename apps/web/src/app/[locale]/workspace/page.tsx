"use client";

import type { Locale } from "@buildup/shared";
import {
  Alert,
  AlertDescription,
  AlertTitle,
  Button,
  EmptyState,
  Skeleton,
} from "@manovaspace/ui";
import {
  AlertTriangleIcon,
  ChartBarIcon,
  ChatBubbleLeftIcon,
  ChevronLeftIcon,
  ChevronRightIcon,
  SlidersIcon,
} from "@manovaspace/ui/icons";
import { useLocale, useTranslations } from "next-intl";
import { useState } from "react";

import { WidgetGrid, WidgetRenderer } from "@/components/widgets";
import { useWorkspace } from "@/components/workspace/workspace-context";
import { formatAsOf } from "@/lib/format";

export default function WorkspaceOverviewPage() {
  const locale = useLocale() as Locale;
  const isFa = locale === "fa";
  const t = useTranslations("workspace");
  const tCommon = useTranslations("common");

  const {
    activeSource,
    pages,
    loading,
    error,
    refreshWorkspace,
    openCopilotWithPrompt,
    removeWidgetFromPage,
    setInspectorOpen,
  } = useWorkspace();

  const [editMode, setEditMode] = useState(false);

  const overviewPage = pages.find((page) => page.isDefault) ?? pages[0] ?? null;
  const Chevron = isFa ? ChevronLeftIcon : ChevronRightIcon;

  if (loading) {
    return (
      <div className="flex flex-col gap-3">
        <Skeleton className="h-9 w-full rounded-xl" />
        <div className="grid grid-cols-12 gap-3 sm:gap-4">
          <Skeleton className="col-span-6 h-24 rounded-2xl md:col-span-3" />
          <Skeleton className="col-span-6 h-24 rounded-2xl md:col-span-3" />
          <Skeleton className="col-span-6 h-24 rounded-2xl md:col-span-3" />
          <Skeleton className="col-span-6 h-24 rounded-2xl md:col-span-3" />
          <Skeleton className="col-span-12 h-64 rounded-2xl lg:col-span-6" />
          <Skeleton className="col-span-12 h-64 rounded-2xl lg:col-span-6" />
        </div>
      </div>
    );
  }

  if (error) {
    return (
      <Alert variant="destructive">
        <AlertTriangleIcon className="size-4" aria-hidden />
        <AlertTitle>{tCommon("error")}</AlertTitle>
        <AlertDescription>
          <div className="flex flex-col items-start gap-3">
            <span>{error}</span>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => void refreshWorkspace()}
            >
              {tCommon("retry")}
            </Button>
          </div>
        </AlertDescription>
      </Alert>
    );
  }

  const isSnapshot = activeSource?.status === "snapshot_fallback";
  const isDegraded =
    activeSource?.status === "degraded" ||
    activeSource?.status === "needs_reauth";

  const statusText = isDegraded
    ? t("sourceStatus.degraded")
    : isSnapshot
      ? t("sourceStatus.snapshot")
      : t("sourceStatus.live");

  const dotClass = isDegraded
    ? "bg-destructive"
    : isSnapshot
      ? "bg-status-warning"
      : "bg-status-success";

  return (
    <div className="flex flex-col gap-3 sm:gap-4">
      {/* Slim single-line provenance strip + quiet edit toggle */}
      <div className="flex items-center justify-between gap-2">
        {activeSource ? (
          <button
            type="button"
            onClick={() => setInspectorOpen(true)}
            className="flex min-w-0 items-center gap-2 rounded-xl border border-border/60 bg-card/80 px-3 py-1.5 text-[11px] text-muted-foreground transition-colors hover:bg-card"
          >
            <span
              aria-hidden="true"
              className={`size-1.5 shrink-0 rounded-full ${dotClass}`}
            />
            <span className="shrink-0 font-medium text-foreground">
              {statusText}
            </span>
            {activeSource.lastSyncedAt ? (
              <>
                <span aria-hidden="true" className="text-border">
                  ·
                </span>
                <span className="truncate tabular-nums">
                  {formatAsOf(activeSource.lastSyncedAt, locale)}
                </span>
              </>
            ) : null}
            <Chevron className="size-3.5 shrink-0" aria-hidden />
          </button>
        ) : (
          <div />
        )}

        {overviewPage && overviewPage.widgets.length > 0 ? (
          <Button
            type="button"
            variant={editMode ? "secondary" : "outline"}
            size="sm"
            onClick={() => setEditMode((prev) => !prev)}
          >
            <SlidersIcon className="size-3.5" aria-hidden />
            <span>{editMode ? tCommon("confirm") : tCommon("edit")}</span>
          </Button>
        ) : null}
      </div>

      {!overviewPage || overviewPage.widgets.length === 0 ? (
        <EmptyState
          icon={<ChartBarIcon className="size-6" aria-hidden />}
          title={t("emptyOverviewTitle")}
          description={t("emptyOverviewDescription")}
          action={
            <Button type="button" onClick={() => openCopilotWithPrompt()}>
              <ChatBubbleLeftIcon className="size-4" aria-hidden />
              <span>{t("openAssistant")}</span>
            </Button>
          }
        />
      ) : (
        <WidgetGrid>
          {(() => {
            const halfWidthTypes = new Set([
              "bar_chart",
              "line_chart",
              "donut_chart",
              "bar_list",
            ]);
            const halfCount = overviewPage.widgets.filter((w) =>
              halfWidthTypes.has(w.spec.type),
            ).length;
            const lastHalfId =
              halfCount % 2 === 1
                ? [...overviewPage.widgets]
                    .reverse()
                    .find((w) => halfWidthTypes.has(w.spec.type))?.id
                : null;

            return overviewPage.widgets.map((widget) => (
              <WidgetRenderer
                key={widget.id}
                spec={widget.spec}
                locale={locale}
                className={
                  widget.id === lastHalfId ? "lg:col-span-12" : undefined
                }
                onRemove={
                  editMode
                    ? () => {
                        void removeWidgetFromPage(overviewPage.id, widget.id);
                      }
                    : undefined
                }
              />
            ));
          })()}
        </WidgetGrid>
      )}
    </div>
  );
}
