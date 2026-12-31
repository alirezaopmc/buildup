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
import { SelectablePill } from "@manovaspace/ui/experimental";
import {
  ChatBubbleLeftIcon,
  PlusIcon,
  RectangleStackIcon,
  SlidersIcon,
  TrashIcon,
} from "@manovaspace/ui/icons";
import { useLocale, useTranslations } from "next-intl";
import { use, useState } from "react";

import { WidgetGrid, WidgetRenderer } from "@/components/widgets";
import { useWorkspace } from "@/components/workspace/workspace-context";
import { useRouter } from "@/i18n/navigation";

export default function CustomWorkspacePage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = use(params);
  const decodedSlug = decodeURIComponent(slug);

  const locale = useLocale() as Locale;
  const router = useRouter();
  const tPages = useTranslations("pages");
  const tCopilot = useTranslations("copilot");
  const tCommon = useTranslations("common");

  const {
    pages,
    activeManifest,
    loading,
    setCreatePageOpen,
    openCopilotWithPrompt,
    removeCustomPage,
    removeWidgetFromPage,
  } = useWorkspace();

  const [confirmDeleteOpen, setConfirmDeleteOpen] = useState(false);
  const [editMode, setEditMode] = useState(false);

  const page = pages.find((item) => item.slug === decodedSlug) ?? null;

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
      <div className="flex flex-col gap-4">
        <Skeleton className="h-9 w-full" />
        <Skeleton className="h-64 w-full" />
      </div>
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
    <div className="flex flex-col gap-4">
      {/* Mobile-first horizontal page switcher strip */}
      <div className="flex items-center gap-2 overflow-x-auto pb-1">
        {pages.map((item) => (
          <SelectablePill
            key={item.id}
            selected={item.id === page.id}
            onClick={() =>
              router.push(
                item.isDefault ? "/workspace" : `/workspace/pages/${item.slug}`,
              )
            }
            className="shrink-0"
          >
            {item.title}
          </SelectablePill>
        ))}
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="shrink-0"
          onClick={() => setCreatePageOpen(true)}
        >
          <PlusIcon className="size-4" aria-hidden />
          <span>{tPages("create")}</span>
        </Button>
      </div>

      {/* Page Header Actions */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="min-w-0">
          <h2 className="truncate text-lg font-semibold text-foreground">
            {page.title}
          </h2>
          <p className="text-xs text-muted-foreground">
            {tPages("widgetCount", { count: page.widgets.length })}
          </p>
        </div>
        <div className="flex items-center gap-1.5">
          {page.widgets.length > 0 ? (
            <Button
              type="button"
              variant={editMode ? "secondary" : "ghost"}
              size="icon-sm"
              aria-label={tCommon("edit")}
              onClick={() => setEditMode((prev) => !prev)}
            >
              <SlidersIcon className="size-4" aria-hidden />
            </Button>
          ) : null}
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => openCopilotWithPrompt()}
          >
            <ChatBubbleLeftIcon className="size-4" aria-hidden />
            <span>{tCopilot("title")}</span>
          </Button>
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
                onClick={() => openCopilotWithPrompt(prompt)}
              >
                <ChatBubbleLeftIcon className="size-3.5" aria-hidden />
                <span>{prompt}</span>
              </Button>
            ))}
          </div>
        </div>
      ) : (
        <WidgetGrid>
          {page.widgets.map((widget) => (
            <WidgetRenderer
              key={widget.id}
              spec={widget.spec}
              locale={locale}
              onRemove={
                editMode
                  ? () => {
                      void removeWidgetFromPage(page.id, widget.id);
                    }
                  : undefined
              }
            />
          ))}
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
    </div>
  );
}
