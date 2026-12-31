"use client";

import type { Locale } from "@buildup/shared";
import {
  Alert,
  AlertDescription,
  AlertTitle,
  Badge,
  Button,
  ConfirmDialog,
  EmptyState,
  persianizeDigits,
  Skeleton,
} from "@manovaspace/ui";
import {
  AlertTriangleIcon,
  HomeIcon,
  PlusIcon,
  RectangleStackIcon,
  TrashIcon,
} from "@manovaspace/ui/icons";
import { useLocale, useTranslations } from "next-intl";
import { useState } from "react";

import { useWorkspace } from "@/components/workspace/workspace-context";
import { Link } from "@/i18n/navigation";

import { EditModeButton } from "./edit-mode-button";

export default function WorkspacePagesIndexPage() {
  const locale = useLocale() as Locale;
  const tPages = useTranslations("pages");
  const tCommon = useTranslations("common");
  const tWs = useTranslations("workspace");

  const {
    pages,
    loading,
    error,
    refreshWorkspace,
    setCreatePageOpen,
    removeCustomPage,
  } = useWorkspace();

  const [editMode, setEditMode] = useState(false);
  const [deleteTargetId, setDeleteTargetId] = useState<string | null>(null);

  if (loading) {
    return (
      <div className="flex flex-col gap-4">
        <div className="flex items-center justify-between gap-3">
          <Skeleton className="h-7 w-40 rounded-lg" />
          <Skeleton className="h-9 w-28 rounded-lg" />
        </div>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
          <Skeleton className="h-28 rounded-2xl" />
          <Skeleton className="h-28 rounded-2xl" />
          <Skeleton className="h-28 rounded-2xl" />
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
            <AlertTitle>{tPages("errorTitle")}</AlertTitle>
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

  async function handleConfirmDelete() {
    if (!deleteTargetId) return;
    await removeCustomPage(deleteTargetId);
    setDeleteTargetId(null);
  }

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <h2 className="text-lg font-semibold text-foreground">
            {tPages("title")}
          </h2>
          <p className="text-xs text-muted-foreground">{tPages("subtitle")}</p>
        </div>
        <div className="flex items-center gap-2">
          <EditModeButton
            editing={editMode}
            onToggle={() => setEditMode((prev) => !prev)}
          />
          {editMode ? (
            <Button
              type="button"
              size="sm"
              onClick={() => setCreatePageOpen(true)}
            >
              <PlusIcon className="size-4" aria-hidden />
              <span>{tPages("create")}</span>
            </Button>
          ) : null}
        </div>
      </div>

      {pages.length === 0 ? (
        <EmptyState
          icon={<RectangleStackIcon className="size-6" aria-hidden />}
          title={tPages("emptyTitle")}
          description={tPages("emptyDescription")}
        />
      ) : (
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {pages.map((page) => {
            const href = page.isDefault
              ? "/workspace"
              : `/workspace/pages/${page.slug}`;
            const Icon = page.isDefault ? HomeIcon : RectangleStackIcon;

            return (
              <div
                key={page.id}
                className="flex flex-col justify-between gap-4 rounded-2xl border border-border/70 bg-card p-4 text-card-foreground shadow-xs transition-colors hover:border-border"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="flex min-w-0 items-start gap-2.5">
                    <div className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary">
                      <Icon className="size-4" aria-hidden />
                    </div>
                    <div className="min-w-0">
                      <Link
                        href={href}
                        className="block truncate text-sm font-semibold text-foreground hover:underline"
                      >
                        {page.title}
                      </Link>
                      <p className="mt-0.5 text-xs text-muted-foreground tabular-nums">
                        {tPages("widgetCount", {
                          count:
                            locale === "fa"
                              ? persianizeDigits(page.widgets.length)
                              : page.widgets.length,
                        })}
                      </p>
                    </div>
                  </div>
                  {page.isDefault ? (
                    <Badge variant="neutral">{tWs("tabs.overview")}</Badge>
                  ) : null}
                </div>

                <div className="flex items-center justify-between gap-2 border-t border-border/70 pt-3">
                  <Button asChild variant="outline" size="sm">
                    <Link href={href}>{tPages("openPage")}</Link>
                  </Button>
                  {editMode && !page.isDefault ? (
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon-sm"
                      aria-label={tPages("delete")}
                      onClick={() => setDeleteTargetId(page.id)}
                    >
                      <TrashIcon className="size-4" aria-hidden />
                    </Button>
                  ) : null}
                </div>
              </div>
            );
          })}
        </div>
      )}

      <ConfirmDialog
        open={Boolean(deleteTargetId)}
        onOpenChange={(open) => {
          if (!open) setDeleteTargetId(null);
        }}
        title={tPages("deleteConfirmTitle")}
        description={tPages("deleteConfirmDescription")}
        confirmLabel={tPages("confirmDelete")}
        cancelLabel={tPages("cancel")}
        variant="destructive"
        onConfirm={() => void handleConfirmDelete()}
      />
    </div>
  );
}
