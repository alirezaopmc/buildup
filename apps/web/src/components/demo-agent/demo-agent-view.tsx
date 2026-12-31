"use client";

import type { AgentToolTrace, Locale, WidgetSpec } from "@buildup/shared";
import {
  Alert,
  AlertDescription,
  AlertTitle,
  Badge,
  Button,
  Field,
  FieldMessage,
  Input,
  Label,
  persianizeDigits,
  Skeleton,
  Spinner,
  toast,
} from "@manovaspace/ui";
import {
  PickerTrigger,
  ResponsiveSheet,
  Textarea,
} from "@manovaspace/ui/experimental";
import {
  ArrowLeftIcon,
  ArrowRightIcon,
  CheckIcon,
  ChevronDownIcon,
  ExternalLinkIcon,
  HomeIcon,
  LockIcon,
  PaintBrushIcon,
  PlusIcon,
  RectangleStackIcon,
  TrashIcon,
} from "@manovaspace/ui/icons";
import { useLocale, useTranslations } from "next-intl";
import {
  type FormEvent,
  type KeyboardEvent,
  useCallback,
  useEffect,
  useRef,
  useState,
} from "react";

import { WidgetGrid, WidgetRenderer } from "@/components/widgets";
import { PagePickerSheet } from "@/components/workspace/page-picker-sheet";
import { useWorkspace } from "@/components/workspace/workspace-context";
import { Link } from "@/i18n/navigation";
import {
  DEMO_STARTER_PROMPTS,
  type DemoStarterPrompt,
  runDemoAgent,
} from "@/lib/demo-agent";

interface DemoMessage {
  id: string;
  role: "user" | "assistant";
  text: string;
  widgets?: WidgetSpec[];
  toolTraces?: AgentToolTrace[];
  refused?: boolean;
}

function ToolTraceDisclosure({ traces }: { traces: AgentToolTrace[] }) {
  const locale = useLocale() as Locale;
  const t = useTranslations("demoAgent");
  const tWs = useTranslations("workspace");
  const [open, setOpen] = useState(false);

  const totalMs = traces.reduce((sum, trace) => sum + trace.durationMs, 0);
  const countLabel =
    locale === "fa" ? persianizeDigits(traces.length) : String(traces.length);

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
          className="size-1.5 shrink-0 rounded-full bg-status-warning"
        />
        <span>{t("toolsUsed", { count: countLabel })}</span>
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
          {traces.map((trace) => (
            <li
              key={`${trace.toolName}-${trace.durationMs}`}
              className="flex items-center justify-between gap-3 text-xs text-muted-foreground"
            >
              <span dir="ltr" className="truncate font-mono text-[11px]">
                {trace.toolName}
              </span>
              <span className="flex shrink-0 items-center gap-2 tabular-nums">
                {trace.dataMode ? (
                  <span className="text-status-warning">
                    {tWs("sourceStatus.snapshot")}
                  </span>
                ) : null}
                <span dir="ltr">{trace.durationMs}ms</span>
              </span>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}

export function DemoAgentView() {
  const locale = useLocale() as Locale;
  const isFa = locale === "fa";
  const t = useTranslations("demoAgent");
  const tPages = useTranslations("pages");
  const tCommon = useTranslations("common");
  const tWs = useTranslations("workspace");

  const {
    pages,
    loading: workspaceLoading,
    pinWidgetToPage,
    createCustomPage,
  } = useWorkspace();

  const [messages, setMessages] = useState<DemoMessage[]>([]);
  const [input, setInput] = useState("");
  const [generating, setGenerating] = useState(false);
  const [pinnedWidgetIds, setPinnedWidgetIds] = useState<
    Record<string, boolean>
  >({});
  const [lastPinnedPage, setLastPinnedPage] = useState<{
    title: string;
    href: string;
  } | null>(null);

  // Pin modal state (supports single widget or batch of widgets from one reply)
  const [pinCandidates, setPinCandidates] = useState<WidgetSpec[] | null>(null);
  const [selectedPageId, setSelectedPageId] = useState("");
  const [pagePickerOpen, setPagePickerOpen] = useState(false);
  const [creatingInlinePage, setCreatingInlinePage] = useState(false);
  const [inlinePageTitle, setInlinePageTitle] = useState("");
  const [inlinePageError, setInlinePageError] = useState<string | null>(null);
  const [pinning, setPinning] = useState(false);

  const pageTriggerRef = useRef<HTMLButtonElement | null>(null);
  const endRef = useRef<HTMLDivElement | null>(null);
  const timerRef = useRef<number | null>(null);

  const SendIcon = isFa ? ArrowLeftIcon : ArrowRightIcon;

  useEffect(() => {
    if (!selectedPageId && pages.length > 0) {
      const preferred = pages.find((p) => p.isDefault) ?? pages[0];
      if (preferred) setSelectedPageId(preferred.id);
    }
  }, [pages, selectedPageId]);

  useEffect(() => {
    if (messages.length > 0 || generating) {
      endRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
    }
  }, [messages.length, generating]);

  useEffect(() => {
    return () => {
      if (timerRef.current !== null) {
        window.clearTimeout(timerRef.current);
      }
    };
  }, []);

  const submitPrompt = useCallback(
    (rawPrompt: string) => {
      const trimmed = rawPrompt.trim();
      if (!trimmed || generating) return;

      const userEntry: DemoMessage = {
        id: `demo-user-${Date.now()}`,
        role: "user",
        text: trimmed,
      };
      setMessages((prev) => [...prev, userEntry]);
      setInput("");
      setGenerating(true);

      timerRef.current = window.setTimeout(() => {
        const result = runDemoAgent(trimmed, locale);
        const assistantEntry: DemoMessage = {
          id: `demo-assistant-${Date.now()}`,
          role: "assistant",
          text: result.message,
          widgets: result.widgets,
          toolTraces: result.toolTraces,
          refused: result.refused,
        };
        setMessages((prev) => [...prev, assistantEntry]);
        setGenerating(false);
        timerRef.current = null;
      }, 420);
    },
    [generating, locale],
  );

  function handleFormSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    submitPrompt(input);
  }

  function handleTextareaKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (
      event.key === "Enter" &&
      !event.shiftKey &&
      !event.nativeEvent.isComposing
    ) {
      event.preventDefault();
      submitPrompt(input);
    }
  }

  function handleStarterClick(starter: DemoStarterPrompt) {
    submitPrompt(starter.prompt[locale]);
  }

  function openPinModal(specs: WidgetSpec[]) {
    setPinCandidates(specs);
    setCreatingInlinePage(pages.length === 0);
    setInlinePageTitle("");
    setInlinePageError(null);
    if (!selectedPageId && pages[0]) {
      setSelectedPageId(pages[0].id);
    }
  }

  function closePinModal() {
    if (pinning) return;
    setPinCandidates(null);
    setPagePickerOpen(false);
    setInlinePageError(null);
  }

  async function handleConfirmPin() {
    if (!pinCandidates || pinCandidates.length === 0 || pinning) return;

    setPinning(true);
    let targetPage = pages.find((p) => p.id === selectedPageId) ?? null;

    if (creatingInlinePage) {
      const trimmedTitle = inlinePageTitle.trim();
      if (!trimmedTitle) {
        setInlinePageError(tPages("namePlaceholder"));
        setPinning(false);
        return;
      }
      setInlinePageError(null);
      const created = await createCustomPage(trimmedTitle, null);
      if (!created) {
        setPinning(false);
        return;
      }
      targetPage = created;
      setSelectedPageId(created.id);
    }

    if (!targetPage) {
      setPinning(false);
      return;
    }

    let pinnedCount = 0;
    const pinnedNow: Record<string, boolean> = {};
    for (const spec of pinCandidates) {
      const ok = await pinWidgetToPage(targetPage.id, spec, {
        demo: true,
        capabilityId: spec.sourceRef.capabilityId,
      });
      if (ok) {
        pinnedCount += 1;
        pinnedNow[spec.id] = true;
      }
    }

    setPinning(false);

    if (pinnedCount > 0) {
      setPinnedWidgetIds((prev) => ({ ...prev, ...pinnedNow }));
      const href = targetPage.isDefault
        ? "/workspace"
        : `/workspace/pages/${targetPage.slug}`;
      setLastPinnedPage({ title: targetPage.title, href });
      toast({
        title:
          pinnedCount === 1
            ? t("pinnedSingleToast", { page: targetPage.title })
            : t("pinnedBatchToast", {
                count:
                  locale === "fa"
                    ? persianizeDigits(pinnedCount)
                    : String(pinnedCount),
                page: targetPage.title,
              }),
      });
      setPinCandidates(null);
    }
  }

  function handleClearChat() {
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    setGenerating(false);
    setMessages([]);
    setPinnedWidgetIds({});
    setLastPinnedPage(null);
  }

  const selectedPage =
    pages.find((p) => p.id === selectedPageId) ?? pages[0] ?? null;
  const SelectedPageIcon = selectedPage?.isDefault
    ? HomeIcon
    : RectangleStackIcon;

  return (
    <div className="flex h-full min-h-0 flex-col bg-background">
      {/* Slim demo context bar */}
      <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-border/70 px-3.5 py-2.5 sm:px-6">
        <div className="flex min-w-0 items-center gap-2">
          <Badge variant="warning" className="shrink-0">
            {t("badge")}
          </Badge>
          <span className="truncate text-xs text-muted-foreground">
            {t("subtitle")}
          </span>
        </div>

        <div className="flex shrink-0 items-center gap-1.5">
          {lastPinnedPage ? (
            <Button asChild variant="outline" size="sm">
              <Link href={lastPinnedPage.href}>
                <ExternalLinkIcon className="size-3.5" aria-hidden />
                <span className="max-w-36 truncate">
                  {t("viewPageAction", { page: lastPinnedPage.title })}
                </span>
              </Link>
            </Button>
          ) : (
            <Button asChild variant="ghost" size="sm">
              <Link href="/workspace/pages">
                <RectangleStackIcon className="size-3.5" aria-hidden />
                <span>{tWs("tabs.pages")}</span>
              </Link>
            </Button>
          )}

          {messages.length > 0 ? (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={handleClearChat}
            >
              <TrashIcon className="size-3.5" aria-hidden />
              <span className="hidden sm:inline">{t("clearChat")}</span>
            </Button>
          ) : null}
        </div>
      </div>

      {/* Scrollable conversation area */}
      <div className="min-h-0 flex-1 overflow-y-auto px-3.5 py-4 sm:px-6 sm:py-6">
        <div className="mx-auto flex w-full max-w-5xl flex-col gap-6">
          {messages.length === 0 ? (
            <div className="flex flex-col items-center gap-6 py-8 text-center sm:py-12">
              <div className="flex size-12 items-center justify-center rounded-2xl bg-primary/10 text-primary">
                <PaintBrushIcon className="size-6" aria-hidden />
              </div>

              <div className="flex max-w-xl flex-col gap-2">
                <h2 className="text-lg font-semibold text-foreground sm:text-xl">
                  {t("emptyTitle")}
                </h2>
                <p className="text-sm leading-relaxed text-muted-foreground">
                  {t("emptyDescription")}
                </p>
              </div>

              <div className="flex w-full max-w-2xl flex-wrap justify-center gap-2">
                {DEMO_STARTER_PROMPTS.map((starter) => (
                  <Button
                    key={starter.id}
                    type="button"
                    variant={
                      starter.capability === "policy.read_only"
                        ? "outline"
                        : "secondary"
                    }
                    size="sm"
                    onClick={() => handleStarterClick(starter)}
                  >
                    {starter.capability === "policy.read_only" ? (
                      <LockIcon className="size-3.5" aria-hidden />
                    ) : null}
                    <span>{starter.label[locale]}</span>
                  </Button>
                ))}
              </div>
            </div>
          ) : (
            messages.map((entry) => {
              if (entry.role === "user") {
                return (
                  <div key={entry.id} className="flex justify-end">
                    <div className="max-w-[85%] rounded-2xl bg-primary px-4 py-2.5 text-sm leading-relaxed text-primary-foreground sm:max-w-xl">
                      {entry.text}
                    </div>
                  </div>
                );
              }

              const widgets = entry.widgets ?? [];
              const unpinnedWidgets = widgets.filter(
                (w) => w.type !== "callout" && !pinnedWidgetIds[w.id],
              );
              const showBatchPin =
                !entry.refused &&
                widgets.length > 1 &&
                unpinnedWidgets.length > 0;

              return (
                <div key={entry.id} className="flex flex-col gap-3">
                  <div className="flex flex-col gap-1.5">
                    {entry.refused ? (
                      <Alert variant="warning">
                        <div className="flex items-start gap-2.5">
                          <LockIcon
                            className="mt-0.5 size-4 shrink-0"
                            aria-hidden
                          />
                          <div className="min-w-0">
                            <AlertTitle>{t("readOnlyTitle")}</AlertTitle>
                            <AlertDescription>{entry.text}</AlertDescription>
                          </div>
                        </div>
                      </Alert>
                    ) : (
                      <p className="max-w-3xl text-sm leading-relaxed text-foreground">
                        {entry.text}
                      </p>
                    )}

                    {entry.toolTraces && entry.toolTraces.length > 0 ? (
                      <ToolTraceDisclosure traces={entry.toolTraces} />
                    ) : null}
                  </div>

                  {widgets.length > 0 ? (
                    <div className="flex flex-col gap-3">
                      {showBatchPin ? (
                        <div className="flex items-center justify-end">
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            onClick={() => openPinModal(unpinnedWidgets)}
                          >
                            <PlusIcon className="size-3.5" aria-hidden />
                            <span>
                              {t("pinAllAction", {
                                count:
                                  locale === "fa"
                                    ? persianizeDigits(unpinnedWidgets.length)
                                    : String(unpinnedWidgets.length),
                              })}
                            </span>
                          </Button>
                        </div>
                      ) : null}

                      <WidgetGrid>
                        {widgets.map((spec) => {
                          const isPinned = Boolean(pinnedWidgetIds[spec.id]);
                          const canPin = spec.type !== "callout";
                          return (
                            <WidgetRenderer
                              key={spec.id}
                              spec={spec}
                              locale={locale}
                              pinned={isPinned}
                              onPin={
                                canPin ? () => openPinModal([spec]) : undefined
                              }
                            />
                          );
                        })}
                      </WidgetGrid>
                    </div>
                  ) : null}
                </div>
              );
            })
          )}

          {generating ? (
            <div className="flex flex-col gap-3" aria-busy="true">
              <div className="flex items-center gap-2 text-xs text-muted-foreground">
                <Spinner size="sm" decorative />
                <span>{t("generating")}</span>
              </div>
              <div className="grid grid-cols-12 gap-3">
                <Skeleton className="col-span-12 h-44 rounded-2xl lg:col-span-6" />
                <Skeleton className="col-span-12 h-44 rounded-2xl lg:col-span-6" />
              </div>
            </div>
          ) : null}

          <div ref={endRef} />
        </div>
      </div>

      {/* Composer */}
      <div className="shrink-0 border-t border-border/70 bg-background px-3.5 py-3 sm:px-6">
        <div className="mx-auto flex w-full max-w-5xl flex-col gap-2">
          {messages.length > 0 ? (
            <div className="flex gap-1.5 overflow-x-auto pb-1">
              {DEMO_STARTER_PROMPTS.map((starter) => (
                <Button
                  key={starter.id}
                  type="button"
                  variant="ghost"
                  size="xs"
                  className="shrink-0"
                  disabled={generating}
                  onClick={() => handleStarterClick(starter)}
                >
                  <span>{starter.label[locale]}</span>
                </Button>
              ))}
            </div>
          ) : null}

          <form onSubmit={handleFormSubmit} className="flex items-end gap-2">
            <Textarea
              value={input}
              onChange={(event) => setInput(event.target.value)}
              onKeyDown={handleTextareaKeyDown}
              placeholder={t("inputPlaceholder")}
              aria-label={t("inputPlaceholder")}
              rows={1}
              disabled={generating}
              className="min-h-10 max-h-32 flex-1 resize-none"
            />
            <Button
              type="submit"
              size="icon"
              disabled={!input.trim() || generating}
              aria-label={t("send")}
            >
              {generating ? (
                <Spinner size="sm" decorative />
              ) : (
                <SendIcon className="size-4" aria-hidden />
              )}
            </Button>
          </form>
        </div>
      </div>

      {/* Pin Widget Modal */}
      <ResponsiveSheet
        open={pinCandidates !== null}
        onOpenChange={(open) => {
          if (!open) closePinModal();
        }}
        presentation="modal"
        title={
          pinCandidates && pinCandidates.length > 1
            ? t("pinModalTitleBatch", {
                count:
                  locale === "fa"
                    ? persianizeDigits(pinCandidates.length)
                    : String(pinCandidates.length),
              })
            : t("pinModalTitle")
        }
        description={t("pinModalDescription")}
        closeLabel={tCommon("close")}
        className="sm:max-w-md"
        footer={
          <div className="flex flex-col-reverse gap-2 px-1 sm:flex-row sm:justify-end">
            <Button
              type="button"
              variant="outline"
              onClick={closePinModal}
              disabled={pinning}
            >
              {tPages("cancel")}
            </Button>
            <Button
              type="button"
              onClick={() => void handleConfirmPin()}
              disabled={
                pinning ||
                (creatingInlinePage ? !inlinePageTitle.trim() : !selectedPage)
              }
            >
              {pinning ? (
                <>
                  <Spinner size="sm" decorative />
                  <span>{tCommon("saving")}</span>
                </>
              ) : (
                <>
                  <CheckIcon className="size-4" aria-hidden />
                  <span>{t("confirmPin")}</span>
                </>
              )}
            </Button>
          </div>
        }
      >
        <div className="flex flex-col gap-4">
          {!creatingInlinePage ? (
            <div className="flex flex-col gap-1.5">
              <Label>{t("targetPageLabel")}</Label>
              <PickerTrigger
                ref={pageTriggerRef}
                id="demo-pin-page"
                size="touch"
                icon={<SelectedPageIcon className="size-4" aria-hidden />}
                label={selectedPage?.title}
                placeholder={t("pagePickerPlaceholder")}
                disabled={workspaceLoading || pages.length === 0}
                onClick={() => setPagePickerOpen(true)}
                className="w-full"
              />
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="self-start"
                onClick={() => {
                  setCreatingInlinePage(true);
                  setInlinePageError(null);
                }}
              >
                <PlusIcon className="size-3.5" aria-hidden />
                <span>{t("createNewPageOption")}</span>
              </Button>
            </div>
          ) : (
            <div className="flex flex-col gap-2">
              <Field
                label={tPages("nameLabel")}
                htmlFor="demo-pin-new-page-title"
                required
              >
                <Input
                  id="demo-pin-new-page-title"
                  value={inlinePageTitle}
                  aria-invalid={Boolean(inlinePageError) || undefined}
                  onChange={(event) => {
                    setInlinePageTitle(event.target.value);
                    if (inlinePageError) setInlinePageError(null);
                  }}
                  placeholder={tPages("namePlaceholder")}
                  disabled={pinning}
                  autoFocus
                />
              </Field>
              {inlinePageError ? (
                <FieldMessage variant="error">{inlinePageError}</FieldMessage>
              ) : null}
              {pages.length > 0 ? (
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  className="self-start"
                  onClick={() => {
                    setCreatingInlinePage(false);
                    setInlinePageError(null);
                  }}
                >
                  <RectangleStackIcon className="size-3.5" aria-hidden />
                  <span>{t("useExistingPageOption")}</span>
                </Button>
              ) : null}
            </div>
          )}
        </div>
      </ResponsiveSheet>

      <PagePickerSheet
        open={pagePickerOpen}
        onOpenChange={setPagePickerOpen}
        pages={pages}
        selectedPageId={selectedPage?.id ?? ""}
        onSelect={setSelectedPageId}
        loading={workspaceLoading}
        returnFocus={pageTriggerRef}
      />
    </div>
  );
}
