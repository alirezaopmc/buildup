"use client";

import type { AgentToolTrace, Locale, WidgetSpec } from "@buildup/shared";
import {
  Alert,
  AlertDescription,
  AlertTitle,
  Badge,
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  EmptyState,
  Input,
  Label,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Spinner,
} from "@manovaspace/ui";
import {
  ChatBubbleLeftIcon,
  CheckIcon,
  LockIcon,
  PlusIcon,
  XMarkIcon,
} from "@manovaspace/ui/icons";
import { useLocale, useTranslations } from "next-intl";
import {
  type FormEvent,
  useCallback,
  useEffect,
  useRef,
  useState,
} from "react";

import { WidgetRenderer } from "@/components/widgets";
import { apiClient } from "@/lib/api-client";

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

export function CopilotPanel({ onClose }: { onClose?: () => void }) {
  const locale = useLocale() as Locale;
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
  } = useWorkspace();

  const [threadId, setThreadId] = useState<string | undefined>(undefined);
  const [messages, setMessages] = useState<ChatEntry[]>([]);
  const [input, setInput] = useState("");
  const [pending, setPending] = useState(false);
  const [pinnedIds, setPinnedIds] = useState<Record<string, boolean>>({});
  const [pinTarget, setPinTarget] = useState<WidgetSpec | null>(null);
  const [selectedPageId, setSelectedPageId] = useState<string>("");
  const [pinBusy, setPinBusy] = useState(false);

  const endRef = useRef<HTMLDivElement | null>(null);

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
      setInput("");
      setPending(true);

      try {
        const res = await apiClient.runAgent({
          sourceId: activeSource?.id ?? "fryto-prod",
          pageId: activePage?.id,
          threadId,
          prompt,
          locale,
        });
        setThreadId(res.threadId);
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
    [activePage?.id, activeSource?.id, locale, pending, t, threadId],
  );

  // Consume seed prompt when triggered from an empty page or starter chip.
  useEffect(() => {
    if (!copilotSeedPrompt) return;
    const prompt = copilotSeedPrompt;
    clearCopilotSeedPrompt();
    void submitPrompt(prompt);
  }, [clearCopilotSeedPrompt, copilotSeedPrompt, submitPrompt]);

  useEffect(() => {
    if (messages.length === 0 && !pending) return;
    endRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [messages.length, pending]);

  function handleFormSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    void submitPrompt(input);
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

  function handleClear() {
    setMessages([]);
    setThreadId(undefined);
    setPinnedIds({});
  }

  return (
    <div className="flex h-full min-h-0 flex-col bg-background">
      <div className="flex shrink-0 items-center justify-between gap-2 border-b border-border px-4 py-3 pt-[max(0.75rem,env(safe-area-inset-top))]">
        <div className="flex min-w-0 items-center gap-2">
          <ChatBubbleLeftIcon
            className="size-4 shrink-0 text-primary"
            aria-hidden
          />
          <div className="min-w-0">
            <h2 className="truncate text-sm font-semibold text-foreground">
              {t("title")}
            </h2>
            <p className="truncate text-xs text-muted-foreground">
              {t("readOnlyNotice")}
            </p>
          </div>
        </div>
        <div className="flex shrink-0 items-center gap-1">
          {messages.length > 0 ? (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={handleClear}
            >
              {t("clear")}
            </Button>
          ) : null}
          {onClose ? (
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              aria-label={tCommon("close")}
              onClick={onClose}
            >
              <XMarkIcon className="size-4" aria-hidden />
            </Button>
          ) : null}
        </div>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto px-4 py-4">
        {messages.length === 0 ? (
          <div className="flex min-h-full flex-col justify-center gap-6 py-2">
            <EmptyState
              icon={<ChatBubbleLeftIcon className="size-6" aria-hidden />}
              title={t("emptyTitle")}
              description={t("emptyDescription")}
            />
            <div className="flex flex-col gap-2">
              <span className="text-xs font-medium text-muted-foreground">
                {t("starterPromptsTitle")}
              </span>
              <div className="flex flex-col gap-2">
                {starterPrompts.map((prompt) => (
                  <Button
                    key={prompt}
                    type="button"
                    variant="outline"
                    size="sm"
                    className="h-auto w-full justify-start whitespace-normal py-2.5 text-start"
                    disabled={pending}
                    onClick={() => void submitPrompt(prompt)}
                  >
                    <PlusIcon className="size-4 shrink-0" aria-hidden />
                    <span>{prompt}</span>
                  </Button>
                ))}
              </div>
            </div>
          </div>
        ) : (
          <div className="flex flex-col gap-4">
            {messages.map((entry) => (
              <div
                key={entry.id}
                className={
                  entry.role === "user"
                    ? "flex justify-end"
                    : "flex flex-col gap-2.5"
                }
              >
                {entry.role === "user" ? (
                  <div className="max-w-[85%] rounded-2xl bg-primary px-3.5 py-2.5 text-sm text-primary-foreground">
                    {entry.text}
                  </div>
                ) : entry.error ? (
                  <Alert variant="destructive">
                    <AlertTitle>{t("errorTitle")}</AlertTitle>
                    <AlertDescription>{entry.text}</AlertDescription>
                  </Alert>
                ) : (
                  <>
                    <div className="rounded-2xl border border-border bg-card px-3.5 py-2.5 text-sm leading-relaxed text-card-foreground">
                      <p>{entry.text}</p>
                      {entry.toolTraces && entry.toolTraces.length > 0 ? (
                        <div className="mt-2.5 flex flex-wrap gap-1.5">
                          {entry.toolTraces.map((trace) => (
                            <Badge
                              key={`${trace.toolName}-${trace.durationMs}-${trace.dataMode ?? "none"}`}
                              variant={
                                trace.dataMode === "live"
                                  ? "success"
                                  : "secondary"
                              }
                            >
                              <span dir="ltr">{trace.toolName}</span>
                            </Badge>
                          ))}
                        </div>
                      ) : null}
                    </div>
                    {entry.widgets && entry.widgets.length > 0 ? (
                      <div className="flex flex-col gap-3">
                        {entry.widgets.map((widget) => {
                          const isPinned = Boolean(pinnedIds[widget.id]);
                          return (
                            <div
                              key={widget.id}
                              className="flex flex-col gap-2"
                            >
                              <WidgetRenderer
                                spec={widget}
                                locale={locale}
                                pinned={isPinned}
                                onPin={
                                  entry.refused
                                    ? undefined
                                    : () => handleRequestPin(widget)
                                }
                              />
                              {!entry.refused && pages.length > 0 ? (
                                <Button
                                  type="button"
                                  variant={isPinned ? "secondary" : "outline"}
                                  size="sm"
                                  className="w-full"
                                  disabled={isPinned || pinBusy}
                                  onClick={() => handleRequestPin(widget)}
                                >
                                  {isPinned ? (
                                    <CheckIcon className="size-4" aria-hidden />
                                  ) : (
                                    <PlusIcon className="size-4" aria-hidden />
                                  )}
                                  <span>
                                    {isPinned ? t("pinned") : t("pinToPage")}
                                  </span>
                                </Button>
                              ) : null}
                            </div>
                          );
                        })}
                      </div>
                    ) : null}
                  </>
                )}
              </div>
            ))}

            {pending ? (
              <div className="flex items-center gap-2 rounded-2xl border border-border bg-card px-3.5 py-3 text-sm text-muted-foreground">
                <Spinner className="size-4" />
                <span>{t("thinking")}</span>
              </div>
            ) : null}
            <div ref={endRef} />
          </div>
        )}
      </div>

      <form
        onSubmit={handleFormSubmit}
        className="shrink-0 border-t border-border bg-background px-4 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]"
      >
        <div className="flex items-center gap-2">
          <Input
            value={input}
            onChange={(event) => setInput(event.target.value)}
            placeholder={t("placeholder")}
            disabled={pending}
            aria-label={t("title")}
            className="flex-1"
          />
          <Button type="submit" disabled={pending || !input.trim()}>
            {pending ? t("sending") : t("send")}
          </Button>
        </div>
        <div className="mt-2 flex items-center gap-1.5 text-[11px] text-muted-foreground">
          <LockIcon className="size-3 shrink-0" aria-hidden />
          <span className="truncate">{t("disclaimer")}</span>
        </div>
      </form>

      <Dialog
        open={Boolean(pinTarget)}
        onOpenChange={(open) => {
          if (!open) setPinTarget(null);
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t("pinDialogTitle")}</DialogTitle>
            <DialogDescription>{t("pinDialogDescription")}</DialogDescription>
          </DialogHeader>
          <div className="flex flex-col gap-2 py-2">
            <Label htmlFor="copilot-pin-page">{t("selectPage")}</Label>
            <Select value={selectedPageId} onValueChange={setSelectedPageId}>
              <SelectTrigger id="copilot-pin-page" className="w-full">
                <SelectValue placeholder={t("selectPage")} />
              </SelectTrigger>
              <SelectContent>
                {pages.map((page) => (
                  <SelectItem key={page.id} value={page.id}>
                    {page.title}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => setPinTarget(null)}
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
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
