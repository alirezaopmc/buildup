"use client";

import type { Locale } from "@buildup/shared";
import {
  Alert,
  AlertDescription,
  AlertTitle,
  Button,
  ConfirmDialog,
  EmptyState,
  persianizeDigits,
  Skeleton,
} from "@manovaspace/ui";
import {
  AlertTriangleIcon,
  ChatBubbleLeftIcon,
  ChevronLeftIcon,
  ChevronRightIcon,
  RectangleStackIcon,
  SlidersIcon,
  TrashIcon,
} from "@manovaspace/ui/icons";
import { useLocale, useTranslations } from "next-intl";
import { use, useState } from "react";

import {
  getLastOddHalfWidthWidgetId,
  WidgetGrid,
  WidgetRenderer,
} from "@/components/widgets";
import { SourceStatusBanner } from "@/components/workspace/source-status-banner";
import { useWorkspace } from "@/components/workspace/workspace-context";
import { Link, useRouter } from "@/i18n/navigation";
import { safeDecodePathSegment } from "@/lib/source-prompts";

export default function CustomWorkspacePage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = use(params);
  const decodedSlug = safeDecodePathSegment(slug);

  const locale = useLocale() as Locale;
  const router = useRouter();
  const tPages = useTranslations("pages");
  const tCopilot = useTranslations("copilot");
  const tCommon = useTranslations("common");

  const {
    pages,
    activeManifest,
    loading,
    error,
    refreshWorkspace,
    openAgentWithPrompt,
    removeCustomPage,
    removeWidgetFromPage,
  } = useWorkspace();

  const [confirmDeleteOpen, setConfirmDeleteOpen] = useState(false);
  const [editMode, setEditMode] = useState(false);
  const [pendingRemoveWidget, setPendingRemoveWidget] = useState<{
    id: string;
    title: string;
  } | null>(null);

  const page = pages.find((item) => item.slug === decodedSlug) ?? null;
  const BackChevron = locale === "fa" ? ChevronRightIcon : ChevronLeftIcon;

  const starterPrompts: string[] =
    activeManifest && activeManifest.examplePrompts.length > 0
      ? activeManifest.examplePrompts.map((item) => item.prompt[locale])
      : [
          tCopilot("starterPrompts.spendByProvider"),
          tCopilot("starterPrompts.weeklyOrders"),
          tCopilot("starterPrompts.topProducts"),
        ];

  if (loading) {
    return (
      <div className="flex flex-col gap-3 sm:gap-4">
        <Skeleton className="h-8 w-full rounded-xl" />
        <div className="grid grid-cols-12 gap-3 sm:gap-4">
          <Skeleton className="col-span-12 h-64 rounded-2xl lg:col-span-6" />
          <Skeleton className="col-span-12 h-64 rounded-2xl lg:col-span-6" />
        </div>
      </div>
    );
  }

  if (error) {
    return (
      <Alert variant="destructive">
        <div className="flex items-start gap-2.5">
          <AlertTriangleIcon className="mt-0.5 size-4 shrink-0" aria-hidden />
          <div className="min-w-0 flex-1">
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
          </div>
        </div>
      </Alert>
    );
  }

  if (!page) {
    return (
      <Alert>
        <AlertTitle>{tPages("errorTitle")}</AlertTitle>
        <AlertDescription>
          <div className="flex flex-col items-start gap-3">
            <span>{tPages("emptyDescription")}</span>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => router.replace("/workspace")}
            >
              {tPages("backToPages")}
            </Button>
          </div>
        </AlertDescription>
      </Alert>
    );
  }

  async function handleDeletePage() {
    if (!page) return;
    const ok = await removeCustomPage(page.id);
    if (ok) {
      router.replace("/workspace");
    }
  }

  return (
    <div className="flex flex-col gap-3 sm:gap-4">
      {/* Slim single-line context & actions bar (mirrors /workspace) */}
      <div className="flex min-w-0 items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2 text-xs text-muted-foreground">
          <Link
            href="/workspace/pages"
            className="inline-flex min-w-0 items-center gap-1 rounded-md py-1 text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
          >
            <BackChevron className="size-3.5 shrink-0" aria-hidden />
            <span className="truncate">{tPages("allPages")}</span>
          </Link>
          <span aria-hidden="true" className="text-border">
            ·
          </span>
          <span className="shrink-0 tabular-nums">
            {tPages("widgetCount", {
              count:
                locale === "fa"
                  ? persianizeDigits(page.widgets.length)
                  : page.widgets.length,
            })}
          </span>
        </div>

        <div className="flex shrink-0 items-center gap-1.5">
          {page.widgets.length > 0 ? (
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
          {!page.isDefault ? (
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              aria-label={tPages("delete")}
              onClick={() => setConfirmDeleteOpen(true)}
            >
              <TrashIcon className="size-4" aria-hidden />
            </Button>
          ) : null}
        </div>
      </div>

      <SourceStatusBanner />

      {page.widgets.length === 0 ? (
        <div className="flex flex-col items-center gap-4 rounded-2xl border border-dashed border-border px-4 py-10">
          <EmptyState
            icon={<RectangleStackIcon className="size-6" aria-hidden />}
            title={tCopilot("emptyTitle")}
            description={tCopilot("emptyDescription")}
          />
          <div className="flex flex-wrap justify-center gap-2">
            {starterPrompts.map((prompt) => (
              <Button
                key={prompt}
                type="button"
                variant="outline"
                size="sm"
                onClick={() => openAgentWithPrompt(prompt)}
              >
                <ChatBubbleLeftIcon className="size-3.5" aria-hidden />
                <span>{prompt}</span>
              </Button>
            ))}
          </div>
        </div>
      ) : (
        <WidgetGrid>
          {(() => {
            const lastHalfId = getLastOddHalfWidthWidgetId(page.widgets);

            return page.widgets.map((widget) => (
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
        open={confirmDeleteOpen}
        onOpenChange={setConfirmDeleteOpen}
        title={tPages("deleteConfirmTitle")}
        description={tPages("deleteConfirmDescription")}
        confirmLabel={tPages("confirmDelete")}
        cancelLabel={tPages("cancel")}
        variant="destructive"
        onConfirm={() => void handleDeletePage()}
      />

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
          if (!pendingRemoveWidget) return;
          void removeWidgetFromPage(page.id, pendingRemoveWidget.id);
          setPendingRemoveWidget(null);
        }}
      />
    </div>
  );
}
