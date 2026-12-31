"use client";

import type { Locale } from "@buildup/shared";
import {
  Alert,
  AlertDescription,
  AlertTitle,
  Button,
  ConfirmDialog,
  EmptyState,
  Skeleton,
} from "@manovaspace/ui";
import {
  AlertTriangleIcon,
  ChartBarIcon,
  ChatBubbleLeftIcon,
  SlidersIcon,
} from "@manovaspace/ui/icons";
import { useLocale, useTranslations } from "next-intl";
import { useState } from "react";

import { WidgetGrid, WidgetRenderer } from "@/components/widgets";
import { SourceStatusBanner } from "@/components/workspace/source-status-banner";
import { useWorkspace } from "@/components/workspace/workspace-context";

export default function WorkspaceOverviewPage() {
  const locale = useLocale() as Locale;
  const t = useTranslations("workspace");
  const tPages = useTranslations("pages");
  const tCommon = useTranslations("common");

  const {
    pages,
    loading,
    error,
    refreshWorkspace,
    openCopilotWithPrompt,
    removeWidgetFromPage,
  } = useWorkspace();

  const [editMode, setEditMode] = useState(false);
  const [pendingRemoveWidget, setPendingRemoveWidget] = useState<{
    id: string;
    title: string;
  } | null>(null);

  const overviewPage = pages.find((page) => page.isDefault) ?? pages[0] ?? null;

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

  return (
    <div className="flex flex-col gap-3 sm:gap-4">
      <SourceStatusBanner />

      {overviewPage && overviewPage.widgets.length > 0 ? (
        <div className="flex items-center justify-end">
          <Button
            type="button"
            variant={editMode ? "secondary" : "outline"}
            size="sm"
            onClick={() => setEditMode((prev) => !prev)}
          >
            <SlidersIcon className="size-3.5" aria-hidden />
            <span>{editMode ? tCommon("confirm") : tCommon("edit")}</span>
          </Button>
        </div>
      ) : null}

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
                        setPendingRemoveWidget({
                          id: widget.id,
                          title: widget.spec.title,
                        });
                      }
                    : undefined
                }
              />
            ));
          })()}
        </WidgetGrid>
      )}

      <ConfirmDialog
        open={pendingRemoveWidget !== null}
        onOpenChange={(open) => {
          if (!open) setPendingRemoveWidget(null);
        }}
        title={tPages("removeWidgetConfirmTitle")}
        description={tPages("removeWidgetConfirmDescription", {
          title: pendingRemoveWidget?.title ?? "",
        })}
        confirmLabel={tPages("confirmDelete")}
        cancelLabel={tPages("cancel")}
        variant="destructive"
        onConfirm={() => {
          if (!overviewPage || !pendingRemoveWidget) return;
          void removeWidgetFromPage(overviewPage.id, pendingRemoveWidget.id);
          setPendingRemoveWidget(null);
        }}
      />
    </div>
  );
}
