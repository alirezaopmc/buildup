"use client";

import type { Locale } from "@buildup/shared";
import {
  Button,
  ConfirmDialog,
  EmptyState,
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
  Skeleton,
} from "@manovaspace/ui";
import {
  ArrowLeftIcon,
  ArrowRightIcon,
  ChatBubbleLeftIcon,
  HistoryIcon,
  PlusIcon,
  TrashIcon,
} from "@manovaspace/ui/icons";
import { useSearchParams } from "next/navigation";
import { useLocale, useTranslations } from "next-intl";
import { Suspense, useCallback, useEffect, useState } from "react";

import { Link, useRouter } from "@/i18n/navigation";
import { formatAsOf } from "@/lib/format";

import { CopilotPanel } from "./copilot-panel";
import { useWorkspace } from "./workspace-context";

function PromptQuerySync({ onPrompt }: { onPrompt: (prompt: string) => void }) {
  const searchParams = useSearchParams();
  const prompt = searchParams.get("prompt");

  useEffect(() => {
    if (prompt?.trim()) {
      onPrompt(prompt.trim());
    }
  }, [onPrompt, prompt]);

  return null;
}

function ThreadList({
  activeThreadId,
  showNewButton = true,
  onSelect,
  onRequestDelete,
}: {
  activeThreadId: string | null;
  showNewButton?: boolean;
  onSelect?: () => void;
  onRequestDelete: (threadId: string) => void;
}) {
  const locale = useLocale() as Locale;
  const t = useTranslations("copilot");
  const { threads, threadsLoading } = useWorkspace();

  return (
    <div className="flex h-full min-h-0 flex-col gap-2.5">
      {showNewButton ? (
        <Button
          asChild
          variant="outline"
          size="sm"
          className="w-full justify-start"
        >
          <Link href="/workspace/assistant" onClick={onSelect}>
            <PlusIcon className="size-4 shrink-0" aria-hidden />
            <span>{t("newConversation")}</span>
          </Link>
        </Button>
      ) : null}

      <div className="min-h-0 flex-1 overflow-y-auto">
        {threadsLoading && threads.length === 0 ? (
          <div className="flex flex-col gap-1.5 px-1">
            <Skeleton className="h-11 w-full rounded-lg" />
            <Skeleton className="h-11 w-full rounded-lg" />
            <Skeleton className="h-11 w-full rounded-lg" />
          </div>
        ) : threads.length === 0 ? (
          <div className="py-6">
            <EmptyState
              icon={<ChatBubbleLeftIcon className="size-5" aria-hidden />}
              title={t("noThreadsTitle")}
              description={t("noThreadsDescription")}
            />
          </div>
        ) : (
          <ul className="flex flex-col gap-0.5">
            {threads.map((thread) => {
              const active = thread.id === activeThreadId;
              return (
                <li
                  key={thread.id}
                  className={`group flex items-center gap-1 rounded-lg px-2.5 py-2 transition-colors ${
                    active ? "bg-muted text-foreground" : "hover:bg-muted/60"
                  }`}
                >
                  <Link
                    href={`/workspace/assistant/${encodeURIComponent(thread.id)}`}
                    onClick={onSelect}
                    aria-current={active ? "page" : undefined}
                    className="flex min-w-0 flex-1 flex-col gap-0.5 text-start"
                  >
                    <span
                      className={`truncate text-sm ${
                        active
                          ? "font-medium text-foreground"
                          : "font-normal text-foreground/90"
                      }`}
                    >
                      {thread.title}
                    </span>
                    <time className="truncate text-[11px] text-muted-foreground tabular-nums">
                      {formatAsOf(thread.updatedAt, locale)}
                    </time>
                  </Link>
                  <div className="shrink-0 transition-opacity lg:opacity-0 lg:group-hover:opacity-100 lg:focus-within:opacity-100">
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon-xs"
                      aria-label={t("deleteThread")}
                      onClick={() => onRequestDelete(thread.id)}
                    >
                      <TrashIcon className="size-3.5" aria-hidden />
                    </Button>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </div>
  );
}

export function AssistantView({ threadId }: { threadId: string | null }) {
  const locale = useLocale() as Locale;
  const isFa = locale === "fa";
  const router = useRouter();
  const t = useTranslations("copilot");
  const tCommon = useTranslations("common");
  const { threads, openCopilotWithPrompt, deleteThread } = useWorkspace();

  const [historyOpen, setHistoryOpen] = useState(false);
  const [deleteTargetId, setDeleteTargetId] = useState<string | null>(null);

  const BackIcon = isFa ? ArrowRightIcon : ArrowLeftIcon;
  const activeThreadTitle = threadId
    ? threads.find((item) => item.id === threadId)?.title
    : undefined;

  const handleSeedPromptFromUrl = useCallback(
    (prompt: string) => {
      openCopilotWithPrompt(prompt);
    },
    [openCopilotWithPrompt],
  );

  const handleThreadChange = useCallback(
    (nextThreadId: string | null) => {
      if (nextThreadId) {
        if (nextThreadId !== threadId) {
          router.replace(
            `/workspace/assistant/${encodeURIComponent(nextThreadId)}`,
            { scroll: false },
          );
        }
        return;
      }
      if (threadId) {
        router.push("/workspace/assistant");
      }
    },
    [router, threadId],
  );

  async function handleConfirmDelete() {
    if (!deleteTargetId) return;
    const deleted = await deleteThread(deleteTargetId);
    const wasCurrent = deleteTargetId === threadId;
    setDeleteTargetId(null);
    if (deleted && wasCurrent) {
      router.replace("/workspace/assistant");
    }
  }

  return (
    <div className="flex h-full min-h-0 w-full bg-background">
      <Suspense fallback={null}>
        <PromptQuerySync onPrompt={handleSeedPromptFromUrl} />
      </Suspense>

      {/* Desktop borderless conversation history rail */}
      <aside className="hidden w-64 shrink-0 flex-col border-e border-border/60 bg-background/60 px-2.5 py-3 lg:flex">
        <div className="mb-2 flex items-center justify-between gap-2 ps-2 pe-0.5">
          <span className="truncate text-xs font-medium text-muted-foreground">
            {t("historyTitle")}
          </span>
          <Button
            asChild
            variant="ghost"
            size="icon-xs"
            aria-label={t("newConversation")}
            title={t("newConversation")}
          >
            <Link href="/workspace/assistant">
              <PlusIcon className="size-3.5" aria-hidden />
            </Link>
          </Button>
        </div>
        <ThreadList
          activeThreadId={threadId}
          showNewButton={false}
          onRequestDelete={setDeleteTargetId}
        />
      </aside>

      {/* Main full-bleed conversation pane */}
      <div className="min-w-0 flex-1">
        <CopilotPanel
          variant="page"
          threadId={threadId}
          threadTitle={activeThreadTitle}
          onThreadChange={handleThreadChange}
          headerLeading={
            threadId ? (
              <Button
                asChild
                variant="ghost"
                size="icon-sm"
                className="shrink-0 lg:hidden"
                aria-label={t("backToHistory")}
              >
                <Link href="/workspace/assistant">
                  <BackIcon className="size-4" aria-hidden />
                </Link>
              </Button>
            ) : null
          }
          headerActions={
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              className="lg:hidden"
              aria-label={t("historyTitle")}
              onClick={() => setHistoryOpen(true)}
            >
              <HistoryIcon className="size-4" aria-hidden />
            </Button>
          }
        />
      </div>

      {/* Mobile conversation history sheet */}
      <Sheet open={historyOpen} onOpenChange={setHistoryOpen}>
        <SheetContent
          side="start"
          closeLabel={tCommon("close")}
          className="flex w-76 max-w-[85vw] flex-col gap-0 p-0"
        >
          <SheetHeader className="border-b border-border/60 px-4 py-3.5">
            <SheetTitle>{t("historyTitle")}</SheetTitle>
          </SheetHeader>
          <div className="min-h-0 flex-1 px-3 py-3">
            <ThreadList
              activeThreadId={threadId}
              onSelect={() => setHistoryOpen(false)}
              onRequestDelete={(id) => {
                setHistoryOpen(false);
                setDeleteTargetId(id);
              }}
            />
          </div>
        </SheetContent>
      </Sheet>

      <ConfirmDialog
        open={Boolean(deleteTargetId)}
        onOpenChange={(open) => {
          if (!open) setDeleteTargetId(null);
        }}
        title={t("deleteThreadTitle")}
        description={t("deleteThreadDescription")}
        confirmLabel={t("confirmDeleteThread")}
        cancelLabel={t("cancel")}
        variant="destructive"
        onConfirm={() => void handleConfirmDelete()}
      />
    </div>
  );
}
