"use client";

import type {
  AgentThreadMessage,
  AgentToolTrace,
  Locale,
  WidgetSpec,
} from "@buildup/shared";
import {
  Alert,
  AlertDescription,
  AlertTitle,
  Button,
  Label,
  Skeleton,
  Spinner,
} from "@manovaspace/ui";
import { PickerTrigger, ResponsiveSheet } from "@manovaspace/ui/experimental";
import {
  ArrowLeftIcon,
  ArrowRightIcon,
  ChevronDownIcon,
  ExternalLinkIcon,
  HomeIcon,
  LockIcon,
  PlusIcon,
  RectangleStackIcon,
  XMarkIcon,
} from "@manovaspace/ui/icons";
import { useLocale, useTranslations } from "next-intl";
import {
  type FormEvent,
  type KeyboardEvent,
  type ReactNode,
  useCallback,
  useEffect,
  useRef,
  useState,
} from "react";

import { WidgetRenderer } from "@/components/widgets";
import { Link } from "@/i18n/navigation";
import { ApiError, apiClient } from "@/lib/api-client";

import { PagePickerSheet } from "./page-picker-sheet";
import { useWorkspace } from "./workspace-context";

interface ChatEntry {
  id: string;
  role: "user" | "assistant";
  text: string;
  widgets?: WidgetSpec[];
  toolTraces?: AgentToolTrace[];
  refused?: boolean;
  error?: boolean;
}

function mapThreadMessage(msg: AgentThreadMessage): ChatEntry {
  return {
    id: msg.id,
    role: msg.role,
    text: msg.text,
    widgets: msg.widgets,
    toolTraces: msg.toolTraces,
    refused: msg.refused,
  };
}

function ToolTraceDisclosure({ traces }: { traces: AgentToolTrace[] }) {
  const t = useTranslations("copilot");
  const tWs = useTranslations("workspace");
  const [open, setOpen] = useState(false);

  const totalMs = traces.reduce((sum, trace) => sum + trace.durationMs, 0);
  const hasSnapshot = traces.some((trace) => trace.dataMode === "snapshot");

  return (
    <div className="mt-2">
      <button
        type="button"
        onClick={() => setOpen((prev) => !prev)}
        aria-expanded={open}
        className="inline-flex items-center gap-1.5 rounded-md py-0.5 text-xs text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        <span
          aria-hidden="true"
          className={`size-1.5 shrink-0 rounded-full ${
            hasSnapshot ? "bg-status-warning" : "bg-status-success"
          }`}
        />
        <span>{t("toolsUsed", { count: traces.length })}</span>
        <span aria-hidden="true">·</span>
        <span dir="ltr" className="tabular-nums">
          {totalMs}ms
        </span>
        <ChevronDownIcon
          className={`size-3.5 shrink-0 transition-transform ${
            open ? "rotate-180" : ""
          }`}
          aria-hidden
        />
      </button>

      {open ? (
        <ul className="mt-1.5 flex flex-col gap-1 border-s border-border/70 ps-3">
          {traces.map((trace) => {
            const isLive = trace.dataMode === "live";
            const isSnapshot = trace.dataMode === "snapshot";
            return (
              <li
                key={`${trace.toolName}-${trace.durationMs}-${trace.dataMode ?? "none"}`}
                className="flex items-center justify-between gap-3 text-xs text-muted-foreground"
              >
                <span dir="ltr" className="truncate font-mono text-[11px]">
                  {trace.toolName}
                </span>
                <span className="flex shrink-0 items-center gap-2 tabular-nums">
                  {isLive || isSnapshot ? (
                    <span
                      className={
                        isLive ? "text-status-success" : "text-status-warning"
                      }
                    >
                      {isLive
                        ? tWs("sourceStatus.live")
                        : tWs("sourceStatus.snapshot")}
                    </span>
                  ) : null}
                  <span dir="ltr">{trace.durationMs}ms</span>
                </span>
              </li>
            );
          })}
        </ul>
      ) : null}
    </div>
  );
}

export function CopilotPanel({
  threadId: controlledThreadId,
  threadTitle,
  variant = "panel",
  onThreadChange,
  onClose,
  headerLeading,
  headerActions,
}: {
  threadId?: string | null;
  threadTitle?: string;
  variant?: "panel" | "page";
  onThreadChange?: (threadId: string | null) => void;
  onClose?: () => void;
  headerLeading?: ReactNode;
  headerActions?: ReactNode;
}) {
  const locale = useLocale() as Locale;
  const isFa = locale === "fa";
  const isPage = variant === "page";
  const t = useTranslations("copilot");
  const tCommon = useTranslations("common");
  const {
    activeSource,
    activeManifest,
    pages,
    activePage,
    copilotSeedPrompt,
    clearCopilotSeedPrompt,
    pinWidgetToPage,
    refreshThreads,
    setActiveThreadId,
  } = useWorkspace();

  const [currentThreadId, setCurrentThreadId] = useState<string | null>(
    controlledThreadId ?? null,
  );
  const [messages, setMessages] = useState<ChatEntry[]>([]);
  const [threadLoading, setThreadLoading] = useState(
    Boolean(controlledThreadId),
  );
  const [threadError, setThreadError] = useState<string | null>(null);
  const [threadNotFound, setThreadNotFound] = useState(false);

  const [input, setInput] = useState("");
  const [pending, setPending] = useState(false);
  const [pinnedIds, setPinnedIds] = useState<Record<string, boolean>>({});
  const [pinTarget, setPinTarget] = useState<WidgetSpec | null>(null);
  const [selectedPageId, setSelectedPageId] = useState<string>("");
  const [pagePickerOpen, setPagePickerOpen] = useState(false);
  const [pinBusy, setPinBusy] = useState(false);

  const endRef = useRef<HTMLDivElement | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const pinHeadingRef = useRef<HTMLHeadingElement | null>(null);
  const pageTriggerRef = useRef<HTMLButtonElement | null>(null);
  const skipLoadThreadRef = useRef<string | null>(null);
  const loadRequestRef = useRef(0);

  const SendIcon = isFa ? ArrowLeftIcon : ArrowRightIcon;

  const resizeComposer = useCallback(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, 144)}px`;
  }, []);

  useEffect(() => {
    resizeComposer();
  }, [resizeComposer]);

  const loadThread = useCallback(
    async (id: string) => {
      const requestId = ++loadRequestRef.current;
      setThreadLoading(true);
      setThreadError(null);
      setThreadNotFound(false);

      try {
        const thread = await apiClient.getAgentThread(id);
        if (loadRequestRef.current !== requestId) return;
        setCurrentThreadId(thread.id);
        setActiveThreadId(thread.id);
        setMessages(thread.messages.map(mapThreadMessage));
        setPinnedIds({});
      } catch (err) {
        if (loadRequestRef.current !== requestId) return;
        setMessages([]);
        if (err instanceof ApiError && err.status === 404) {
          setThreadNotFound(true);
          setThreadError(t("threadNotFound"));
        } else {
          setThreadError(err instanceof Error ? err.message : t("errorTitle"));
        }
      } finally {
        if (loadRequestRef.current === requestId) {
          setThreadLoading(false);
        }
      }
    },
    [setActiveThreadId, t],
  );

  // Sync controlled route/query threadId prop into panel state and load persisted messages.
  useEffect(() => {
    if (controlledThreadId === undefined) return;

    if (!controlledThreadId) {
      loadRequestRef.current += 1;
      skipLoadThreadRef.current = null;
      setCurrentThreadId(null);
      setActiveThreadId(null);
      setMessages([]);
      setThreadLoading(false);
      setThreadError(null);
      setThreadNotFound(false);
      setPinnedIds({});
      return;
    }

    if (skipLoadThreadRef.current === controlledThreadId) {
      skipLoadThreadRef.current = null;
      setCurrentThreadId(controlledThreadId);
      setActiveThreadId(controlledThreadId);
      setThreadLoading(false);
      setThreadError(null);
      setThreadNotFound(false);
      return;
    }

    void loadThread(controlledThreadId);
  }, [controlledThreadId, loadThread, setActiveThreadId]);

  const starterPrompts: string[] =
    activeManifest && activeManifest.examplePrompts.length > 0
      ? activeManifest.examplePrompts.map((item) => item.prompt[locale])
      : [
          t("starterPrompts.spendByProvider"),
          t("starterPrompts.weeklyOrders"),
          t("starterPrompts.topProducts"),
          t("starterPrompts.deliveryTime"),
        ];

  const submitPrompt = useCallback(
    async (rawPrompt: string) => {
      const prompt = rawPrompt.trim();
      if (!prompt || pending) return;

      const userEntry: ChatEntry = {
        id: `u-${Date.now()}`,
        role: "user",
        text: prompt,
      };
      setMessages((prev) => [...prev, userEntry]);
      setThreadError(null);
      setThreadNotFound(false);
      setInput("");
      if (textareaRef.current) {
        textareaRef.current.style.height = "auto";
      }
      setPending(true);

      try {
        const res = await apiClient.runAgent({
          sourceId: activeSource?.id ?? "fryto-prod",
          pageId: activePage?.id,
          threadId: currentThreadId ?? undefined,
          prompt,
          locale,
        });

        const isNewThread = res.threadId !== currentThreadId;
        if (isNewThread) {
          skipLoadThreadRef.current = res.threadId;
        }
        setCurrentThreadId(res.threadId);
        setActiveThreadId(res.threadId);

        setMessages((prev) => [
          ...prev,
          {
            id: `a-${Date.now()}`,
            role: "assistant",
            text: res.message,
            widgets: res.widgets,
            toolTraces: res.toolTraces,
            refused: res.refused,
          },
        ]);

        void refreshThreads();
        if (isNewThread) {
          onThreadChange?.(res.threadId);
        }
      } catch (err) {
        setMessages((prev) => [
          ...prev,
          {
            id: `e-${Date.now()}`,
            role: "assistant",
            text: err instanceof Error ? err.message : t("errorTitle"),
            error: true,
          },
        ]);
      } finally {
        setPending(false);
      }
    },
    [
      activePage?.id,
      activeSource?.id,
      currentThreadId,
      locale,
      onThreadChange,
      pending,
      refreshThreads,
      setActiveThreadId,
      t,
    ],
  );

  // Consume seed prompt when triggered from an empty page, starter chip, or ?prompt=.
  useEffect(() => {
    if (!copilotSeedPrompt || threadLoading) return;
    const prompt = copilotSeedPrompt;
    clearCopilotSeedPrompt();
    void submitPrompt(prompt);
  }, [clearCopilotSeedPrompt, copilotSeedPrompt, submitPrompt, threadLoading]);

  useEffect(() => {
    if (messages.length === 0 && !pending) return;
    endRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [messages.length, pending]);

  function handleFormSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    void submitPrompt(input);
  }

  function handleTextareaKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (
      event.key === "Enter" &&
      !event.shiftKey &&
      !event.nativeEvent.isComposing
    ) {
      event.preventDefault();
      void submitPrompt(input);
    }
  }

  function handleRequestPin(spec: WidgetSpec) {
    if (pages.length === 0) return;
    if (pages.length === 1 && pages[0]) {
      void confirmPinToPage(pages[0].id, spec);
      return;
    }
    setSelectedPageId(activePage?.id ?? pages[0]?.id ?? "");
    setPinTarget(spec);
  }

  async function confirmPinToPage(pageId: string, spec: WidgetSpec) {
    setPinBusy(true);
    const ok = await pinWidgetToPage(pageId, spec);
    setPinBusy(false);
    if (ok) {
      setPinnedIds((prev) => ({ ...prev, [spec.id]: true }));
      setPinTarget(null);
    }
  }

  function handleNewConversation() {
    loadRequestRef.current += 1;
    skipLoadThreadRef.current = null;
    setMessages([]);
    setCurrentThreadId(null);
    setActiveThreadId(null);
    setThreadError(null);
    setThreadNotFound(false);
    setPinnedIds({});
    onThreadChange?.(null);
  }

  const fullPageHref = currentThreadId
    ? `/workspace/assistant/${encodeURIComponent(currentThreadId)}`
    : "/workspace/assistant";

  const hasConversation = messages.length > 0 || Boolean(currentThreadId);
  const showHeader =
    !isPage ||
    hasConversation ||
    Boolean(headerLeading) ||
    Boolean(headerActions);
  const headerHeading = isPage
    ? (threadTitle ?? (hasConversation ? t("title") : t("newConversation")))
    : t("title");

  const selectedPage = pages.find((page) => page.id === selectedPageId) ?? null;
  const SelectedPageIcon = selectedPage?.isDefault
    ? HomeIcon
    : RectangleStackIcon;

  function closePinModal() {
    setPagePickerOpen(false);
    setPinTarget(null);
  }

  return (
    <div className="flex h-full min-h-0 flex-col bg-background">
      {showHeader ? (
        <div
          className={`flex h-12 shrink-0 items-center justify-between gap-2 px-4 ${
            isPage ? "border-b border-border/40" : "border-b border-border/70"
          }`}
        >
          <div className="flex min-w-0 items-center gap-1.5">
            {headerLeading}
            <h2 className="truncate text-sm font-medium text-foreground">
              {headerHeading}
            </h2>
          </div>
          <div className="flex shrink-0 items-center gap-0.5">
            {headerActions}
            {hasConversation ? (
              <Button
                type="button"
                variant="ghost"
                size="icon-sm"
                aria-label={t("newConversation")}
                title={t("newConversation")}
                onClick={handleNewConversation}
              >
                <PlusIcon className="size-4" aria-hidden />
              </Button>
            ) : null}
            {!isPage ? (
              <Button
                asChild
                variant="ghost"
                size="icon-sm"
                aria-label={t("openFullPage")}
                title={t("openFullPage")}
              >
                <Link href={fullPageHref}>
                  <ExternalLinkIcon className="size-4" aria-hidden />
                </Link>
              </Button>
            ) : null}
            {onClose ? (
              <Button
                type="button"
                variant="ghost"
                size="icon-sm"
                aria-label={tCommon("close")}
                title={tCommon("close")}
                onClick={onClose}
              >
                <XMarkIcon className="size-4" aria-hidden />
              </Button>
            ) : null}
          </div>
        </div>
      ) : null}

      {/* Scrollable conversation flow */}
      <div className="min-h-0 flex-1 overflow-y-auto px-4 py-6">
        <div
          className={
            isPage
              ? "mx-auto flex min-h-full w-full max-w-3xl flex-col"
              : "flex min-h-full w-full flex-col"
          }
        >
          {threadLoading ? (
            <div className="flex flex-col gap-6">
              <div className="flex justify-end">
                <Skeleton className="h-10 w-2/3 rounded-2xl" />
              </div>
              <div className="flex flex-col gap-2">
                <Skeleton className="h-4 w-5/6 rounded-md" />
                <Skeleton className="h-4 w-3/4 rounded-md" />
                <Skeleton className="h-4 w-2/3 rounded-md" />
              </div>
              <Skeleton className="h-48 w-full rounded-2xl" />
            </div>
          ) : threadError ? (
            <div className="my-auto">
              <Alert variant={threadNotFound ? "default" : "destructive"}>
                <AlertTitle>
                  {threadNotFound ? t("threadNotFoundTitle") : t("errorTitle")}
                </AlertTitle>
                <AlertDescription>
                  <div className="flex flex-col items-start gap-3">
                    <span>{threadError}</span>
                    <div className="flex flex-wrap gap-2">
                      {!threadNotFound && currentThreadId ? (
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          onClick={() => void loadThread(currentThreadId)}
                        >
                          {t("errorRetry")}
                        </Button>
                      ) : null}
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={handleNewConversation}
                      >
                        {t("newConversation")}
                      </Button>
                    </div>
                  </div>
                </AlertDescription>
              </Alert>
            </div>
          ) : messages.length === 0 ? (
            <div className="my-auto flex flex-col gap-6 py-4">
              <div className={isPage ? "text-center" : "text-start"}>
                <h3
                  className={
                    isPage
                      ? "text-xl font-semibold tracking-tight text-foreground sm:text-2xl"
                      : "text-base font-semibold tracking-tight text-foreground"
                  }
                >
                  {t("emptyTitle")}
                </h3>
                <p className="mt-1.5 text-sm text-muted-foreground">
                  {t("emptyDescription")}
                </p>
              </div>

              <div
                className={
                  isPage
                    ? "grid grid-cols-1 gap-2 sm:grid-cols-2"
                    : "flex flex-col gap-2"
                }
              >
                {starterPrompts.map((prompt) => (
                  <button
                    key={prompt}
                    type="button"
                    disabled={pending}
                    onClick={() => void submitPrompt(prompt)}
                    className="flex min-h-11 w-full items-center rounded-xl border border-border/60 bg-background px-3.5 py-2.5 text-start text-sm leading-snug text-foreground/90 transition-colors hover:border-border hover:bg-muted/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-50"
                  >
                    {prompt}
                  </button>
                ))}
              </div>
            </div>
          ) : (
            <div className="flex flex-col gap-6 pb-2">
              {messages.map((entry) => (
                <div
                  key={entry.id}
                  className={
                    entry.role === "user"
                      ? "flex justify-end"
                      : "flex flex-col gap-3"
                  }
                >
                  {entry.role === "user" ? (
                    <div className="max-w-[85%] rounded-2xl bg-muted px-4 py-2.5 text-sm leading-relaxed whitespace-pre-wrap text-foreground">
                      {entry.text}
                    </div>
                  ) : entry.error ? (
                    <Alert variant="destructive">
                      <AlertTitle>{t("errorTitle")}</AlertTitle>
                      <AlertDescription>{entry.text}</AlertDescription>
                    </Alert>
                  ) : (
                    <>
                      <div className="min-w-0">
                        <p
                          className={
                            isPage
                              ? "text-[15px] leading-7 whitespace-pre-wrap text-foreground"
                              : "text-sm leading-6 whitespace-pre-wrap text-foreground"
                          }
                        >
                          {entry.text}
                        </p>
                        {entry.toolTraces && entry.toolTraces.length > 0 ? (
                          <ToolTraceDisclosure traces={entry.toolTraces} />
                        ) : null}
                      </div>

                      {entry.widgets && entry.widgets.length > 0 ? (
                        <div className="flex flex-col gap-3">
                          {entry.widgets.map((widget) => {
                            const isPinned = Boolean(pinnedIds[widget.id]);
                            return (
                              <WidgetRenderer
                                key={widget.id}
                                spec={widget}
                                locale={locale}
                                pinned={isPinned}
                                busy={pinBusy}
                                onPin={
                                  entry.refused || pages.length === 0
                                    ? undefined
                                    : () => handleRequestPin(widget)
                                }
                              />
                            );
                          })}
                        </div>
                      ) : null}
                    </>
                  )}
                </div>
              ))}

              {pending ? (
                <div className="flex items-center gap-2 py-1 text-xs text-muted-foreground">
                  <Spinner className="size-3.5" />
                  <span>{t("thinking")}</span>
                </div>
              ) : null}
              <div ref={endRef} />
            </div>
          )}
        </div>
      </div>

      {/* Focused bottom composer */}
      <div className="shrink-0 bg-background px-4 pt-1 pb-3">
        <form
          onSubmit={handleFormSubmit}
          className={isPage ? "mx-auto w-full max-w-3xl" : "w-full"}
        >
          <div className="flex items-end gap-2 rounded-2xl border border-border/80 bg-card px-3 py-2 shadow-xs transition-colors focus-within:border-ring focus-within:ring-1 focus-within:ring-ring/30">
            <textarea
              ref={textareaRef}
              rows={1}
              value={input}
              onChange={(event) => {
                setInput(event.target.value);
                resizeComposer();
              }}
              onKeyDown={handleTextareaKeyDown}
              placeholder={t("placeholder")}
              disabled={pending || threadLoading}
              aria-label={t("title")}
              className="max-h-36 min-h-8 flex-1 resize-none bg-transparent py-1 text-sm leading-6 text-foreground placeholder:text-muted-foreground focus:outline-none disabled:cursor-not-allowed disabled:opacity-50"
            />
            <Button
              type="submit"
              variant="default"
              size="icon-sm"
              aria-label={pending ? t("sending") : t("send")}
              title={pending ? t("sending") : t("send")}
              disabled={pending || threadLoading || !input.trim()}
              className="shrink-0"
            >
              {pending ? (
                <Spinner className="size-4" />
              ) : (
                <SendIcon className="size-4" aria-hidden />
              )}
            </Button>
          </div>
          <div className="mt-2 flex items-center justify-center gap-1.5 text-[11px] text-muted-foreground/80">
            <LockIcon className="size-3 shrink-0" aria-hidden />
            <span className="truncate">{t("disclaimer")}</span>
          </div>
        </form>
      </div>

      <ResponsiveSheet
        open={Boolean(pinTarget)}
        onOpenChange={(open) => {
          if (!open) closePinModal();
        }}
        presentation="modal"
        title={t("pinDialogTitle")}
        description={t("pinDialogDescription")}
        closeLabel={tCommon("close")}
        headingRef={pinHeadingRef}
        className="sm:max-w-md"
        onOpenAutoFocus={(event) => {
          event.preventDefault();
          pinHeadingRef.current?.focus();
        }}
        footer={
          <div className="flex flex-col-reverse gap-2 px-1 sm:flex-row sm:justify-end">
            <Button
              type="button"
              variant="outline"
              onClick={closePinModal}
              disabled={pinBusy}
            >
              {t("cancel")}
            </Button>
            <Button
              type="button"
              disabled={!selectedPageId || !pinTarget || pinBusy}
              onClick={() => {
                if (pinTarget && selectedPageId) {
                  void confirmPinToPage(selectedPageId, pinTarget);
                }
              }}
            >
              {pinBusy ? t("sending") : t("confirmPin")}
            </Button>
          </div>
        }
      >
        <div className="flex flex-col gap-2">
          <Label htmlFor="copilot-pin-page">{t("selectPage")}</Label>
          <PickerTrigger
            ref={pageTriggerRef}
            id="copilot-pin-page"
            size="touch"
            icon={<SelectedPageIcon className="size-3.5" aria-hidden />}
            label={selectedPage?.title}
            placeholder={t("selectPage")}
            changeLabel={t("changePage")}
            onClick={() => setPagePickerOpen(true)}
            className="w-full"
          />
        </div>
      </ResponsiveSheet>

      <PagePickerSheet
        open={pagePickerOpen}
        onOpenChange={setPagePickerOpen}
        pages={pages}
        selectedPageId={selectedPageId}
        onSelect={setSelectedPageId}
        returnFocus={pageTriggerRef}
      />
    </div>
  );
}
