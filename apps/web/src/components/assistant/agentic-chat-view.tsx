"use client";

import type {
  AgentInterrupt,
  AgentRunDetail,
  AgentRunStatus,
  AgUiEnvelope,
  Conversation,
  Locale,
  Message,
  SourceSummary,
  UserLlmSettings,
} from "@buildup/shared";
import {
  ACTIVE_AGENT_RUN_STATUSES,
  isDefaultConversationTitle,
} from "@buildup/shared";
import {
  Alert,
  AlertDescription,
  AlertTitle,
  Badge,
  Button,
  ConfirmDialog,
  persianizeDigits,
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
  Skeleton,
  Spinner,
  toast,
} from "@manovaspace/ui";
import {
  AlertTriangleIcon,
  ArrowLeftIcon,
  ArrowRightIcon,
  BoltIcon,
  ChatBubbleLeftIcon,
  CheckIcon,
  ChevronLeftIcon,
  ChevronRightIcon,
  CpuChipIcon,
  GlobeAltIcon,
  HistoryIcon,
  InformationCircleIcon,
  PlusIcon,
  RectangleStackIcon,
  TrashIcon,
  WrenchScrewdriverIcon,
} from "@manovaspace/ui/icons";
import { useSearchParams } from "next/navigation";
import { useLocale, useTranslations } from "next-intl";
import {
  type FormEvent,
  type KeyboardEvent,
  Suspense,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";

import { useWorkspace } from "@/components/workspace/workspace-context";
import { Link, usePathname, useRouter } from "@/i18n/navigation";
import {
  ApiError,
  apiClient,
  cancelRun,
  createConversation,
  deleteConversation,
  getRunDetail,
  getRunEventsUrl,
  getSource,
  listConversationMessages,
  listConversations,
  listRunInterrupts,
  startConversationRun,
} from "@/lib/api-client";
import { formatAsOf } from "@/lib/format";
import { buildSourceConnectPrompt } from "@/lib/source-prompts";

import { InterruptCard } from "./interrupt-card";
import { MarkdownMessage } from "./markdown-message";

interface LiveToolActivity {
  id: string;
  name: string;
  status: "running" | "completed" | "failed";
}

type CreatedOutputItem =
  | { kind: "page"; title: string; slug: string; widgetCount?: number }
  | { kind: "source"; id: string; name: string };

interface SendPromptOptions {
  sourceId?: string;
  title?: string;
  forceNew?: boolean;
  clearUrlParams?: string[];
}

type ChatRun = Pick<AgentRunDetail, "id" | "status" | "error" | "options">;

function runErrorKey(code: unknown) {
  switch (code) {
    case "LLM_CONFIG_REQUIRED":
      return "errors.modelConfig";
    case "lease_expired":
    case "worker_interrupted":
    case "RUN_TIMEOUT":
      return "errors.timeout";
    case "RATE_LIMIT":
      return "errors.busy";
    case "INVALID_MODEL_RESPONSE":
      return "errors.invalidResponse";
    case "SESSION_UNAVAILABLE":
      return "errors.sessionExpired";
    default:
      return "errors.runFailed";
  }
}

const ACTIVE_STATUS_SET = new Set<AgentRunStatus>(ACTIVE_AGENT_RUN_STATUSES);

function isActiveRunStatus(status: AgentRunStatus | null | undefined): boolean {
  return Boolean(status && ACTIVE_STATUS_SET.has(status));
}

function getRunStatusBadgeVariant(
  status: AgentRunStatus,
): "default" | "success" | "warning" | "danger" | "neutral" | "outline" {
  switch (status) {
    case "queued":
    case "resuming":
      return "neutral";
    case "running":
      return "default";
    case "waiting_for_user":
    case "waiting_for_approval":
    case "waiting_for_browser":
      return "warning";
    case "completed":
      return "success";
    case "failed":
    case "cancelled":
      return "danger";
    default:
      return "outline";
  }
}

function formatConversationTitle(
  title: string | null | undefined,
  fallback: string,
): string {
  return isDefaultConversationTitle(title) ? fallback : (title as string);
}

function extractMessageText(message: Message): string {
  return message.content
    .filter(
      (part): part is { type: "text"; text: string } => part.type === "text",
    )
    .map((part) => part.text)
    .join("\n");
}

function extractMessageOutputs(message: Message): CreatedOutputItem[] {
  const outputs: CreatedOutputItem[] = [];
  const seen = new Set<string>();
  for (const part of message.content) {
    if (part.type === "page_ref") {
      const key = `page:${part.slug}`;
      if (seen.has(key)) continue;
      seen.add(key);
      outputs.push({
        kind: "page",
        slug: part.slug,
        title: part.title,
        ...(part.widgetCount !== undefined
          ? { widgetCount: part.widgetCount }
          : {}),
      });
    } else if (part.type === "source_ref") {
      const key = `source:${part.sourceId}`;
      if (seen.has(key)) continue;
      seen.add(key);
      outputs.push({
        kind: "source",
        id: part.sourceId,
        name: part.name,
      });
    }
  }
  return outputs;
}

function getOutputKey(output: CreatedOutputItem): string {
  return output.kind === "page" ? `page:${output.slug}` : `source:${output.id}`;
}

function CreatedOutputCards({
  outputs,
  locale,
  sources,
}: {
  outputs: CreatedOutputItem[];
  locale: Locale;
  sources: SourceSummary[];
}) {
  const t = useTranslations("assistant.outputs");
  const isFa = locale === "fa";
  const TrailingChevron = isFa ? ChevronLeftIcon : ChevronRightIcon;

  if (outputs.length === 0) return null;

  return (
    <div className="mt-2.5 flex flex-col gap-2">
      {outputs.map((output) => {
        if (output.kind === "page") {
          const widgetCountLabel =
            output.widgetCount !== undefined
              ? t("pageWidgetCount", {
                  count: isFa
                    ? persianizeDigits(output.widgetCount)
                    : output.widgetCount,
                })
              : null;
          return (
            <Link
              key={`page-${output.slug}`}
              href={`/workspace/pages/${output.slug}`}
              className="group flex min-w-0 items-center gap-3 rounded-2xl border border-border/80 bg-card px-3.5 py-3 text-start shadow-xs transition-colors hover:border-primary/40 hover:bg-muted/40 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
            >
              <div className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary">
                <RectangleStackIcon className="size-4.5" aria-hidden />
              </div>
              <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                <span className="truncate text-sm font-semibold text-foreground">
                  {output.title}
                </span>
                <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-muted-foreground">
                  {widgetCountLabel ? (
                    <span className="shrink-0 tabular-nums">
                      {widgetCountLabel}
                    </span>
                  ) : null}
                  {widgetCountLabel ? (
                    <span aria-hidden="true" className="text-border">
                      ·
                    </span>
                  ) : null}
                  <span dir="ltr" className="truncate font-mono text-[11px]">
                    /workspace/pages/{output.slug}
                  </span>
                </div>
              </div>
              <div className="flex shrink-0 items-center gap-1.5 text-xs font-medium text-primary">
                <span className="hidden sm:inline">{t("openPageAction")}</span>
                <TrailingChevron
                  className="size-4 transition-transform group-hover:-translate-x-0.5 ltr:group-hover:translate-x-0.5"
                  aria-hidden
                />
              </div>
            </Link>
          );
        }

        const matchedSource = sources.find((item) => item.id === output.id);
        const sourceLabel = matchedSource
          ? matchedSource.name[locale] ||
            matchedSource.name.fa ||
            matchedSource.name.en ||
            output.name
          : output.name;

        return (
          <Link
            key={`source-${output.id}`}
            href={`/workspace/sources/${output.id}`}
            className="group flex min-w-0 items-center gap-3 rounded-2xl border border-border/80 bg-card px-3.5 py-3 text-start shadow-xs transition-colors hover:border-primary/40 hover:bg-muted/40 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
          >
            <div className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-muted text-foreground">
              <GlobeAltIcon className="size-4.5" aria-hidden />
            </div>
            <div className="flex min-w-0 flex-1 flex-col gap-0.5">
              <span className="truncate text-sm font-semibold text-foreground">
                {sourceLabel}
              </span>
              <span className="truncate text-xs text-muted-foreground">
                {t("sourceAdded")}
              </span>
            </div>
            <div className="flex shrink-0 items-center gap-1.5 text-xs font-medium text-primary">
              <span className="hidden sm:inline">
                {t("inspectSourceAction")}
              </span>
              <TrailingChevron
                className="size-4 transition-transform group-hover:-translate-x-0.5 ltr:group-hover:translate-x-0.5"
                aria-hidden
              />
            </div>
          </Link>
        );
      })}
    </div>
  );
}

function PromptQuerySync({
  onPrompt,
  onSourceLaunch,
  onConversationParam,
}: {
  onPrompt: (prompt: string) => void;
  onSourceLaunch: (sourceId: string) => void;
  onConversationParam: (conversationId: string | null) => void;
}) {
  const searchParams = useSearchParams();
  const prompt = searchParams.get("prompt");
  const sourceId = searchParams.get("sourceId");
  const autoStart = searchParams.get("autoStart");
  const conversation = searchParams.get("conversation")?.trim() || null;

  useEffect(() => {
    onConversationParam(conversation);
  }, [conversation, onConversationParam]);

  useEffect(() => {
    if (prompt?.trim()) {
      onPrompt(prompt.trim());
    }
  }, [onPrompt, prompt]);

  useEffect(() => {
    if (sourceId?.trim() && autoStart?.trim() === "1") {
      onSourceLaunch(sourceId.trim());
    }
  }, [autoStart, onSourceLaunch, sourceId]);

  return null;
}

function latestSavedTool(messages: Message[]) {
  for (let i = messages.length - 1; i >= 0; i--) {
    const message = messages[i];
    if (!message || message.role === "user") continue;
    for (let j = message.content.length - 1; j >= 0; j--) {
      const tool = message.content[j];
      if (tool?.type === "tool_activity")
        return { messageId: message.id, tool };
    }
  }
}

function ToolActivity({ name, status }: { name: string; status: string }) {
  const t = useTranslations("assistant.run.toolStatuses");
  const failed = status === "failed" || status === "cancelled";
  const completed = status === "completed";

  return (
    <div role="status" className="flex min-w-0 items-center gap-2 text-xs">
      {status === "running" ? (
        <Spinner size="sm" decorative />
      ) : completed ? (
        <CheckIcon
          className="size-3.5 shrink-0 text-status-success"
          aria-hidden
        />
      ) : failed ? (
        <AlertTriangleIcon
          className="size-3.5 shrink-0 text-destructive"
          aria-hidden
        />
      ) : (
        <WrenchScrewdriverIcon className="size-3.5 shrink-0" aria-hidden />
      )}
      <span
        dir="ltr"
        title={name}
        className="truncate font-mono text-[11px] text-foreground"
      >
        {name}
      </span>
      <Badge variant={failed ? "danger" : completed ? "success" : "neutral"}>
        {status === "running" || status === "completed" || status === "failed"
          ? t(status)
          : status}
      </Badge>
    </div>
  );
}

function ConversationHistoryList({
  conversations,
  selectedId,
  loading,
  error,
  creating,
  locale,
  onSelect,
  onNew,
  onRetry,
  onRequestDelete,
}: {
  conversations: Conversation[];
  selectedId: string | null;
  loading: boolean;
  error: string | null;
  creating: boolean;
  locale: Locale;
  onSelect: (id: string) => void;
  onNew: () => void;
  onRetry: () => void;
  onRequestDelete: (id: string) => void;
}) {
  const t = useTranslations("assistant");

  return (
    <div className="flex h-full min-h-0 flex-col gap-2.5">
      <div className="flex items-center justify-between gap-2 px-1">
        <span className="truncate text-xs font-medium text-muted-foreground">
          {t("historyTitle")}
        </span>
        <Button
          type="button"
          size="sm"
          variant="outline"
          disabled={creating}
          onClick={onNew}
        >
          {creating ? (
            <Spinner size="sm" decorative />
          ) : (
            <PlusIcon className="size-3.5" aria-hidden />
          )}
          <span>{t("conversations.new")}</span>
        </Button>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto">
        {loading ? (
          <div className="flex flex-col gap-2 px-1">
            <Skeleton className="h-12 w-full rounded-xl" />
            <Skeleton className="h-12 w-full rounded-xl" />
            <Skeleton className="h-12 w-full rounded-xl" />
          </div>
        ) : error ? (
          <Alert variant="destructive">
            <div className="flex items-start gap-2.5">
              <AlertTriangleIcon
                className="mt-0.5 size-4 shrink-0"
                aria-hidden
              />
              <AlertDescription className="min-w-0 flex-1">
                <div className="flex flex-col items-start gap-2">
                  <span>{error}</span>
                  <Button
                    type="button"
                    variant="outline"
                    size="xs"
                    onClick={onRetry}
                  >
                    {t("common.retry")}
                  </Button>
                </div>
              </AlertDescription>
            </div>
          </Alert>
        ) : conversations.length === 0 ? (
          <p className="px-2 py-8 text-center text-xs leading-relaxed text-muted-foreground">
            {t("conversations.empty")}
          </p>
        ) : (
          <ul className="flex flex-col gap-1">
            {conversations.map((conv) => {
              const isSelected = conv.id === selectedId;
              return (
                <li
                  key={conv.id}
                  className={`group flex items-center gap-1 rounded-xl px-2.5 py-2 transition-colors ${
                    isSelected
                      ? "bg-muted text-foreground"
                      : "hover:bg-muted/60"
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => onSelect(conv.id)}
                    aria-current={isSelected ? "true" : undefined}
                    className="flex min-w-0 flex-1 flex-col gap-0.5 text-start focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
                  >
                    <span
                      className={`truncate text-sm ${
                        isSelected
                          ? "font-medium text-foreground"
                          : "text-foreground/90"
                      }`}
                    >
                      {formatConversationTitle(conv.title, t("newChatTitle"))}
                    </span>
                    <time className="truncate text-[11px] text-muted-foreground tabular-nums">
                      {formatAsOf(conv.updatedAt, locale)}
                    </time>
                  </button>
                  <div className="shrink-0 transition-opacity lg:opacity-0 lg:group-hover:opacity-100 lg:focus-within:opacity-100">
                    <Button
                      type="button"
                      size="icon-xs"
                      variant="ghost"
                      aria-label={t("conversations.delete")}
                      onClick={() => onRequestDelete(conv.id)}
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

export function AgenticChatView() {
  const locale = useLocale() as Locale;
  const isFa = locale === "fa";
  const t = useTranslations("assistant");
  const tCommon = useTranslations("common");
  const pathname = usePathname();
  const router = useRouter();
  const {
    refreshWorkspace,
    sources: workspaceSources,
    setActiveSourceId,
  } = useWorkspace();

  const SendIcon = isFa ? ArrowLeftIcon : ArrowRightIcon;
  const ForwardChevronIcon = isFa ? ChevronLeftIcon : ChevronRightIcon;

  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [loadingConversations, setLoadingConversations] = useState(true);
  const [conversationsError, setConversationsError] = useState<string | null>(
    null,
  );
  const [historyOpen, setHistoryOpen] = useState(false);
  const [deleteTargetId, setDeleteTargetId] = useState<string | null>(null);

  const [llmSettings, setLlmSettings] = useState<UserLlmSettings | null>(null);

  const [messages, setMessages] = useState<Message[]>([]);
  const [loadingMessages, setLoadingMessages] = useState(false);
  const [messagesError, setMessagesError] = useState<string | null>(null);
  const [messagesReloadNonce, setMessagesReloadNonce] = useState(0);

  const [activeRun, setActiveRun] = useState<ChatRun | null>(null);
  const [interrupts, setInterrupts] = useState<AgentInterrupt[]>([]);
  const [streamingText, setStreamingText] = useState("");
  const [liveTools, setLiveTools] = useState<LiveToolActivity[]>([]);
  const [streamState, setStreamState] = useState<
    "idle" | "connecting" | "streaming" | "reconnecting" | "error"
  >("idle");
  const [streamError, setStreamError] = useState<string | null>(null);
  const [streamNonce, setStreamNonce] = useState(0);
  const [createdOutputs, setCreatedOutputs] = useState<CreatedOutputItem[]>([]);

  const [composer, setComposer] = useState("");
  const [sending, setSending] = useState(false);
  const [creatingConv, setCreatingConv] = useState(false);
  const [cancellingId, setCancellingId] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [failedQuery, setFailedQuery] = useState<{
    text: string;
    options?: SendPromptOptions;
  } | null>(null);

  const messageRequestRef = useRef(0);
  const seenSequencesRef = useRef<Set<number>>(new Set());
  const lastSequenceRef = useRef<number>(0);
  const streamingEpochRef = useRef<number>(0);
  const activeRunIdRef = useRef<string | null>(null);
  const selectedIdRef = useRef<string | null>(null);
  const conversationsRef = useRef<Conversation[]>([]);
  const lastWrittenUrlConvRef = useRef<string | null | undefined>(undefined);
  const initialLoadDoneRef = useRef(false);
  const sendingRef = useRef(false);
  const streamStateRef = useRef<
    "idle" | "connecting" | "streaming" | "reconnecting" | "error"
  >("idle");
  const messagesEndRef = useRef<HTMLDivElement | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const seededPromptRef = useRef<string | null>(null);
  const handledSourceLaunchRef = useRef<string | null>(null);
  const workspaceSourcesRef = useRef<SourceSummary[]>(workspaceSources);

  useEffect(() => {
    workspaceSourcesRef.current = workspaceSources;
  }, [workspaceSources]);

  useEffect(() => {
    conversationsRef.current = conversations;
  }, [conversations]);

  useEffect(() => {
    selectedIdRef.current = selectedId;
  }, [selectedId]);

  useEffect(() => {
    activeRunIdRef.current = activeRun?.id ?? null;
  }, [activeRun?.id]);

  useEffect(() => {
    streamStateRef.current = streamState;
  }, [streamState]);

  useEffect(() => {
    sendingRef.current = sending;
  }, [sending]);

  const updateConversationUrl = useCallback(
    (
      conversationId: string | null,
      mode: "push" | "replace" = "replace",
      options?: { clearParams?: string[] },
    ) => {
      const params = new URLSearchParams(
        typeof window !== "undefined" ? window.location.search : "",
      );
      let clearedAny = false;
      if (options?.clearParams) {
        for (const key of options.clearParams) {
          if (params.has(key)) {
            params.delete(key);
            clearedAny = true;
          }
        }
      }
      const currentParam = params.get("conversation")?.trim() || null;
      if (currentParam === conversationId && !clearedAny) {
        return;
      }
      if (conversationId) {
        params.set("conversation", conversationId);
      } else {
        params.delete("conversation");
      }
      lastWrittenUrlConvRef.current = conversationId;
      const query = params.toString();
      router[mode](query ? `${pathname}?${query}` : pathname, {
        scroll: false,
      });
    },
    [pathname, router],
  );

  const selectConversation = useCallback(
    (
      conversationId: string | null,
      mode: "push" | "replace" = "replace",
      options?: { clearParams?: string[] },
    ) => {
      selectedIdRef.current = conversationId;
      setSelectedId(conversationId);
      updateConversationUrl(conversationId, mode, options);
    },
    [updateConversationUrl],
  );

  const handleConversationParamFromUrl = useCallback(
    (conversationId: string | null) => {
      if (!initialLoadDoneRef.current) {
        return;
      }
      if (lastWrittenUrlConvRef.current !== undefined) {
        if (conversationId === lastWrittenUrlConvRef.current) {
          lastWrittenUrlConvRef.current = undefined;
        }
        return;
      }
      if (!conversationId || conversationId === selectedIdRef.current) {
        return;
      }
      if (conversationsRef.current.some((item) => item.id === conversationId)) {
        selectedIdRef.current = conversationId;
        setSelectedId(conversationId);
      }
    },
    [],
  );

  useEffect(() => {
    void apiClient
      .getLlmSettings()
      .then((data) => setLlmSettings(data))
      .catch(() => {});
  }, []);

  const handlePromptFromUrl = useCallback((prompt: string) => {
    if (seededPromptRef.current === prompt) return;
    seededPromptRef.current = prompt;
    setComposer(prompt);
    textareaRef.current?.focus();
  }, []);

  const loadConversationsList = useCallback(
    async (preferredId?: string) => {
      setLoadingConversations(true);
      setConversationsError(null);
      try {
        const search = new URLSearchParams(
          typeof window !== "undefined" ? window.location.search : "",
        );
        const urlConvId = search.get("conversation")?.trim() || undefined;
        const isAutoStartSource =
          Boolean(search.get("sourceId")?.trim()) &&
          search.get("autoStart")?.trim() === "1";

        const list = await listConversations();
        conversationsRef.current = list;
        setConversations(list);

        if (isAutoStartSource) {
          initialLoadDoneRef.current = true;
          return;
        }

        const targetCandidate =
          preferredId ?? urlConvId ?? selectedIdRef.current ?? undefined;
        const matched = targetCandidate
          ? list.find((item) => item.id === targetCandidate)
          : undefined;
        const resolvedId = matched?.id ?? list[0]?.id ?? null;

        if (
          !initialLoadDoneRef.current &&
          urlConvId &&
          !matched &&
          !preferredId
        ) {
          toast({
            variant: "destructive",
            title: t("errors.conversationNotFound"),
          });
        }

        initialLoadDoneRef.current = true;
        selectConversation(resolvedId, "replace");
      } catch (err) {
        setConversationsError(
          err instanceof Error ? err.message : t("errors.loadConversations"),
        );
      } finally {
        setLoadingConversations(false);
      }
    },
    [selectConversation, t],
  );

  useEffect(() => {
    void loadConversationsList();
  }, [loadConversationsList]);

  const refreshMessages = useCallback(
    async (
      conversationId: string,
      options?: {
        clearStreamingForRunId?: string;
        clearStreamingEpoch?: number;
      },
    ) => {
      const request = ++messageRequestRef.current;
      const data = await listConversationMessages(conversationId);
      if (
        request === messageRequestRef.current &&
        selectedIdRef.current === conversationId
      ) {
        setMessagesError(null);
        setMessages(data);
        if (
          options?.clearStreamingForRunId &&
          activeRunIdRef.current === options.clearStreamingForRunId &&
          (options.clearStreamingEpoch === undefined ||
            streamingEpochRef.current === options.clearStreamingEpoch)
        ) {
          setStreamingText("");
        }
      }
      return data;
    },
    [],
  );

  const refreshInterrupts = useCallback(async (runId: string) => {
    try {
      const list = await listRunInterrupts(runId);
      if (activeRunIdRef.current === runId) {
        setInterrupts(list);
      }
    } catch {
      // Transient refresh failures are handled by explicit run load/SSE state.
    }
  }, []);

  // Load selected conversation's messages, active/failed run, and interrupts.
  useEffect(() => {
    void messagesReloadNonce;
    const request = ++messageRequestRef.current;
    if (!selectedId) {
      setMessages([]);
      setActiveRun(null);
      setInterrupts([]);
      setStreamingText("");
      streamingEpochRef.current += 1;
      setLiveTools([]);
      setCreatedOutputs([]);
      setStreamState("idle");
      setStreamError(null);
      setFailedQuery(null);
      seenSequencesRef.current = new Set();
      lastSequenceRef.current = 0;
      return;
    }

    let cancelled = false;
    setLoadingMessages(true);
    setMessagesError(null);
    setActionError(null);
    setFailedQuery(null);
    setStreamingText("");
    setLiveTools([]);
    setInterrupts([]);
    setActiveRun(null);
    setCreatedOutputs([]);
    setStreamError(null);
    seenSequencesRef.current = new Set();
    lastSequenceRef.current = 0;

    void (async () => {
      try {
        const msgs = await listConversationMessages(selectedId);
        if (cancelled || request !== messageRequestRef.current) return;
        setMessages(msgs);

        if (sendingRef.current) {
          return;
        }

        const conv = conversationsRef.current.find(
          (item) => item.id === selectedId,
        );
        let lastMessageRunId: string | null = null;
        for (let i = msgs.length - 1; i >= 0; i -= 1) {
          const runId = msgs[i]?.runId;
          if (runId) {
            lastMessageRunId = runId;
            break;
          }
        }

        const targetRunId = conv?.activeRunId ?? lastMessageRunId;
        if (targetRunId) {
          const detail = await getRunDetail(targetRunId);
          if (
            cancelled ||
            sendingRef.current ||
            request !== messageRequestRef.current
          )
            return;

          if (
            detail &&
            (Boolean(conv?.activeRunId) ||
              isActiveRunStatus(detail.status) ||
              detail.status === "failed" ||
              detail.status === "cancelled")
          ) {
            setActiveRun(detail);
            setLiveTools(
              detail.toolExecutions.map((tool) => ({
                id: tool.id,
                name: tool.toolName,
                status:
                  tool.status === "failed" || tool.status === "cancelled"
                    ? "failed"
                    : tool.status === "completed"
                      ? "completed"
                      : "running",
              })),
            );

            if (isActiveRunStatus(detail.status)) {
              const runInterrupts = await listRunInterrupts(detail.id).catch(
                () => [] as AgentInterrupt[],
              );
              if (cancelled || sendingRef.current) return;
              setInterrupts(runInterrupts);
            }
          }
        }
      } catch {
        if (cancelled || request !== messageRequestRef.current) return;
        setMessagesError(t("errors.loadMessages"));
      } finally {
        if (!cancelled) {
          setLoadingMessages(false);
        }
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [selectedId, messagesReloadNonce, t]);

  const activeRunId = activeRun?.id ?? null;
  const activeRunStatus = activeRun?.status ?? null;
  const shouldStreamRun =
    Boolean(activeRunId) && isActiveRunStatus(activeRunStatus);

  const finishRun = useCallback(
    (runId: string, status: AgentRunStatus, error: ChatRun["error"] = null) => {
      if (activeRunIdRef.current !== runId) return;
      setActiveRun((prev) =>
        prev?.id === runId ? { ...prev, status, error } : prev,
      );
      setConversations((prev) =>
        prev.map((item) =>
          item.activeRunId === runId ? { ...item, activeRunId: null } : item,
        ),
      );
      setStreamError(null);
      setActionError(null);
      setStreamingText("");
      setInterrupts([]);
      if (status === "completed") void refreshWorkspace();
      const conversationId = selectedIdRef.current;
      if (conversationId) {
        void refreshMessages(conversationId).catch(() => {
          if (activeRunIdRef.current === runId)
            setMessagesError(t("errors.loadMessages"));
        });
      }
    },
    [refreshMessages, refreshWorkspace, t],
  );

  const reconcileRun = useCallback(
    (detail: AgentRunDetail) => {
      if (activeRunIdRef.current !== detail.id) return;
      if (!isActiveRunStatus(detail.status)) {
        finishRun(detail.id, detail.status, detail.error);
        return;
      }
      setActiveRun((prev) =>
        prev?.id === detail.id && isActiveRunStatus(prev.status)
          ? detail
          : prev,
      );
      if (detail.status.startsWith("waiting_"))
        void refreshInterrupts(detail.id);
    },
    [finishRun, refreshInterrupts],
  );

  // SSE is a notification channel. Poll the durable run independently so a
  // lost terminal frame, an idle proxy, or a worker crash cannot lock chat.
  useEffect(() => {
    if (!activeRunId || !shouldStreamRun) return;
    let disposed = false;
    let timer: ReturnType<typeof setTimeout>;
    let failures = 0;
    const sync = async () => {
      try {
        const detail = await getRunDetail(activeRunId);
        if (disposed || activeRunIdRef.current !== activeRunId) return;
        reconcileRun(detail);
        if (!isActiveRunStatus(detail.status)) return;
        if (failures >= 2 && streamStateRef.current !== "error")
          setStreamError(null);
        failures = 0;
      } catch {
        if (!disposed && ++failures >= 2)
          setStreamError(t("errors.streamDisconnected"));
      }
      if (!disposed) timer = setTimeout(sync, 6000);
    };
    timer = setTimeout(sync, 3000);
    return () => {
      disposed = true;
      clearTimeout(timer);
    };
  }, [activeRunId, shouldStreamRun, reconcileRun, t]);

  // Durable SSE stream with cookie auth, sequence deduplication, and reconnect.
  useEffect(() => {
    // Re-run stream connection when an interrupt response triggers a manual reconnect.
    void streamNonce;
    if (!activeRunId || !shouldStreamRun) {
      setStreamState("idle");
      return;
    }

    let cancelled = false;
    let attempt = 0;
    let currentController: AbortController | null = null;
    let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
    let reachedTerminal = false;

    const handleEnvelope = (envelope: AgUiEnvelope) => {
      if (
        cancelled ||
        reachedTerminal ||
        envelope.runId !== activeRunIdRef.current ||
        seenSequencesRef.current.has(envelope.sequence)
      ) {
        return;
      }
      seenSequencesRef.current.add(envelope.sequence);
      if (envelope.sequence > lastSequenceRef.current) {
        lastSequenceRef.current = envelope.sequence;
      }

      switch (envelope.type) {
        case "RUN_STARTED":
          setActiveRun((prev) =>
            prev && prev.id === envelope.runId
              ? { ...prev, status: "running" }
              : prev,
          );
          break;

        case "TEXT_MESSAGE_START":
          streamingEpochRef.current += 1;
          setStreamingText("");
          break;

        case "TEXT_MESSAGE_CONTENT":
          if (envelope.delta) {
            setStreamingText((prev) => prev + envelope.delta);
          }
          break;

        case "TEXT_MESSAGE_END": {
          const targetConvId = selectedIdRef.current;
          const targetRunId = envelope.runId;
          const targetEpoch = streamingEpochRef.current;
          if (targetConvId) {
            void refreshMessages(targetConvId, {
              clearStreamingForRunId: targetRunId,
              clearStreamingEpoch: targetEpoch,
            }).catch(() => {});
          }
          break;
        }

        case "TOOL_CALL_START": {
          const toolId = envelope.toolCallId ?? envelope.eventId;
          const toolName = envelope.toolCallName ?? "tool";
          setLiveTools((prev) => {
            if (prev.some((item) => item.id === toolId)) return prev;
            return [...prev, { id: toolId, name: toolName, status: "running" }];
          });
          break;
        }

        case "TOOL_CALL_RESULT": {
          const toolId = envelope.toolCallId ?? envelope.eventId;
          const toolName = envelope.toolCallName ?? "tool";
          const resultObj =
            envelope.result && typeof envelope.result === "object"
              ? (envelope.result as Record<string, unknown>)
              : null;
          const failed =
            resultObj?.status === "failed" || Boolean(resultObj?.error);
          setLiveTools((prev) => {
            const exists = prev.some((item) => item.id === toolId);
            if (!exists) {
              return [
                ...prev,
                {
                  id: toolId,
                  name: toolName,
                  status: failed ? "failed" : "completed",
                },
              ];
            }
            return prev.map((item) =>
              item.id === toolId
                ? { ...item, status: failed ? "failed" : "completed" }
                : item,
            );
          });

          if (!failed && resultObj) {
            const output =
              resultObj.output && typeof resultObj.output === "object"
                ? (resultObj.output as Record<string, unknown>)
                : null;
            if (
              toolName === "workspace.add_source" &&
              output?.source &&
              typeof output.source === "object"
            ) {
              const src = output.source as Record<string, unknown>;
              if (typeof src.id === "string" && src.id.length > 0) {
                const nameObj =
                  src.name && typeof src.name === "object"
                    ? (src.name as Record<string, unknown>)
                    : null;
                const label =
                  typeof nameObj?.[locale] === "string"
                    ? (nameObj[locale] as string)
                    : typeof nameObj?.en === "string"
                      ? nameObj.en
                      : typeof nameObj?.fa === "string"
                        ? nameObj.fa
                        : src.id;
                void refreshWorkspace();
                setCreatedOutputs((prev) =>
                  prev.some(
                    (item) => item.kind === "source" && item.id === src.id,
                  )
                    ? prev
                    : [
                        ...prev,
                        { kind: "source", id: src.id as string, name: label },
                      ],
                );
              }
            }
            if (
              toolName === "workspace.create_output_page" &&
              typeof output?.slug === "string" &&
              output.slug.length > 0
            ) {
              const slug = output.slug;
              const title =
                typeof output.title === "string" && output.title.length > 0
                  ? output.title
                  : slug;
              const widgetCount =
                typeof output.widgetCount === "number" &&
                Number.isInteger(output.widgetCount) &&
                output.widgetCount >= 0
                  ? output.widgetCount
                  : Array.isArray(output.widgets)
                    ? output.widgets.length
                    : undefined;
              void refreshWorkspace();
              setCreatedOutputs((prev) =>
                prev.some((item) => item.kind === "page" && item.slug === slug)
                  ? prev
                  : [
                      ...prev,
                      {
                        kind: "page",
                        slug,
                        title,
                        ...(widgetCount !== undefined ? { widgetCount } : {}),
                      },
                    ],
              );
            }
          }
          break;
        }

        case "RUN_FINISHED":
          reachedTerminal = true;
          finishRun(envelope.runId, "completed");
          break;
        case "RUN_ERROR": {
          reachedTerminal = true;
          const stopped = envelope.value?.reason === "cancelled";
          finishRun(
            envelope.runId,
            stopped ? "cancelled" : "failed",
            stopped ? null : { code: envelope.value?.code },
          );
          break;
        }

        case "CUSTOM": {
          const eventName = envelope.name ?? "";
          if (eventName === "conversation.updated") {
            const nextTitle =
              typeof envelope.value?.title === "string"
                ? envelope.value.title.trim()
                : "";
            if (nextTitle) {
              setConversations((prev) =>
                prev.map((item) =>
                  item.id === envelope.threadId
                    ? { ...item, title: nextTitle }
                    : item,
                ),
              );
            }
            break;
          }
          if (
            eventName === "interrupt.created" ||
            eventName === "interrupt.resolved" ||
            eventName === "interrupt.cancelled" ||
            eventName === "run.paused"
          ) {
            void refreshInterrupts(envelope.runId);
            void getRunDetail(envelope.runId)
              .then((detail) => {
                if (!cancelled && !reachedTerminal) {
                  reconcileRun(detail);
                }
              })
              .catch(() => {});
          }
          break;
        }

        default:
          break;
      }
    };

    const connect = async () => {
      if (cancelled || reachedTerminal) return;
      const controller = new AbortController();
      currentController = controller;
      // Keepalives arrive every 15s. Reconnect a half-open stream after two misses.
      const disconnect = () => controller.abort();
      let idle = setTimeout(disconnect, 35_000);
      setStreamState(attempt === 0 ? "connecting" : "reconnecting");

      try {
        const afterSeq = lastSequenceRef.current;
        const headers: Record<string, string> = {
          Accept: "text/event-stream",
        };
        if (afterSeq > 0) {
          headers["Last-Event-ID"] = String(afterSeq);
        }

        const response = await fetch(getRunEventsUrl(activeRunId, afterSeq), {
          method: "GET",
          credentials: "include",
          headers,
          signal: controller.signal,
        });

        if (!response.ok || !response.body) {
          throw new Error(`SSE error (${response.status})`);
        }

        setStreamState("streaming");
        setStreamError(null);

        const reader = response.body.getReader();
        const decoder = new TextDecoder();
        let buffer = "";

        while (!cancelled) {
          const { done, value } = await reader.read();
          if (done) break;
          clearTimeout(idle);
          idle = setTimeout(disconnect, 35_000);
          buffer += decoder.decode(value, { stream: true });
          const normalized = buffer.replace(/\r\n/g, "\n");
          const blocks = normalized.split("\n\n");
          buffer = blocks.pop() ?? "";

          for (const block of blocks) {
            const dataLines: string[] = [];
            for (const line of block.split("\n")) {
              if (line.startsWith("data:")) {
                dataLines.push(line.slice(5).trimStart());
              }
            }
            if (dataLines.length === 0) continue;
            try {
              const envelope = JSON.parse(dataLines.join("\n")) as AgUiEnvelope;
              if (envelope && typeof envelope.sequence === "number") {
                attempt = 0;
                handleEnvelope(envelope);
              }
            } catch {
              // Ignore malformed frames.
            }
          }
        }

        if (cancelled || reachedTerminal) {
          setStreamState("idle");
          return;
        }

        throw new Error("Stream closed unexpectedly");
      } catch {
        if (cancelled || reachedTerminal) {
          return;
        }
        attempt += 1;
        if (attempt > 6) {
          setStreamState("error");
          setStreamError(t("errors.streamDisconnected"));
          return;
        }
        const delayMs = Math.min(1000 * 2 ** (attempt - 1), 8000);
        setStreamState("reconnecting");
        reconnectTimer = setTimeout(() => {
          void connect();
        }, delayMs);
      } finally {
        clearTimeout(idle);
      }
    };

    void connect();

    return () => {
      cancelled = true;
      currentController?.abort();
      if (reconnectTimer) {
        clearTimeout(reconnectTimer);
      }
    };
  }, [
    activeRunId,
    shouldStreamRun,
    streamNonce,
    reconcileRun,
    finishRun,
    locale,
    refreshMessages,
    refreshInterrupts,
    refreshWorkspace,
    t,
  ]);

  useEffect(() => {
    if (
      messages.length > 0 ||
      streamingText ||
      liveTools.length > 0 ||
      actionError ||
      streamError ||
      activeRun?.status === "failed" ||
      activeRun?.status === "cancelled"
    ) {
      messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
    }
  }, [
    messages.length,
    streamingText,
    liveTools.length,
    actionError,
    streamError,
    activeRun?.status,
  ]);

  async function handleNewConversation() {
    if (creatingConv) return;
    setCreatingConv(true);
    setActionError(null);
    setFailedQuery(null);
    setHistoryOpen(false);
    try {
      const created = await createConversation();
      conversationsRef.current = [created, ...conversationsRef.current];
      setConversations((prev) => [created, ...prev]);
      selectConversation(created.id, "push");
      textareaRef.current?.focus();
    } catch (err) {
      setActionError(
        err instanceof Error ? err.message : t("errors.createConversation"),
      );
    } finally {
      setCreatingConv(false);
    }
  }

  async function handleConfirmDeleteConversation() {
    if (!deleteTargetId) return;
    const targetId = deleteTargetId;
    setDeleteTargetId(null);
    setActionError(null);
    setFailedQuery(null);
    try {
      await deleteConversation(targetId);
      const nextConversations = conversationsRef.current.filter(
        (item) => item.id !== targetId,
      );
      conversationsRef.current = nextConversations;
      setConversations(nextConversations);
      if (selectedIdRef.current === targetId) {
        selectConversation(nextConversations[0]?.id ?? null, "replace");
      }
      toast({ title: t("conversations.deletedToast") });
    } catch (err) {
      setActionError(
        err instanceof Error ? err.message : t("errors.deleteConversation"),
      );
    }
  }

  const sendPrompt = useCallback(
    async (rawText: string, options?: SendPromptOptions) => {
      const text = rawText.trim();
      if (
        !text ||
        sendingRef.current ||
        sending ||
        isActiveRunStatus(activeRun?.status)
      )
        return;

      sendingRef.current = true;
      setSending(true);
      setActionError(null);
      setFailedQuery(null);
      setStreamError(null);
      setStreamingText("");
      streamingEpochRef.current += 1;
      setLiveTools([]);
      setInterrupts([]);
      setCreatedOutputs([]);
      seenSequencesRef.current = new Set();
      lastSequenceRef.current = 0;

      let createdConversationId: string | null = null;
      let conversationId = options?.forceNew ? null : selectedId;
      try {
        if (!conversationId) {
          const explicitTitle = options?.title?.trim().slice(0, 60);
          const created = await createConversation(
            explicitTitle ? { title: explicitTitle } : undefined,
          );
          createdConversationId = created.id;
          conversationsRef.current = [created, ...conversationsRef.current];
          setConversations((prev) => [created, ...prev]);
          selectConversation(
            created.id,
            options?.forceNew ? "replace" : "push",
            { clearParams: options?.clearUrlParams },
          );
          conversationId = created.id;
        }

        const started = await startConversationRun(conversationId, {
          message: text,
          ...(options?.sourceId
            ? {
                options: {
                  sourceId: options.sourceId,
                  browserMode: "autonomous",
                },
              }
            : {}),
        });
        if (selectedIdRef.current !== conversationId) return;
        setComposer((draft) => (draft.trim() === text ? "" : draft));
        if (textareaRef.current) {
          textareaRef.current.style.height = "auto";
        }

        const explicitTitle = options?.title?.trim().slice(0, 60);
        setConversations((prev) =>
          prev.map((item) =>
            item.id === conversationId
              ? {
                  ...item,
                  activeRunId: started.runId,
                  title:
                    explicitTitle && isDefaultConversationTitle(item.title)
                      ? explicitTitle
                      : item.title,
                }
              : item,
          ),
        );

        // A 202 already owns the conversation. Show Stop immediately, even
        // if the subsequent messages request or stream is unavailable.
        activeRunIdRef.current = started.runId;
        setActiveRun({
          id: started.runId,
          status: started.status,
          error: null,
          options: options?.sourceId ? { sourceId: options.sourceId } : null,
        });
        void refreshMessages(conversationId).catch(() => {
          if (activeRunIdRef.current === started.runId)
            setMessagesError(t("errors.loadMessages"));
        });
      } catch (err) {
        if (conversationId && selectedIdRef.current !== conversationId) return;
        if (
          conversationId &&
          (!(err instanceof ApiError) ||
            err.status === 409 ||
            err.status >= 500)
        ) {
          // The POST may have succeeded even if its response was lost.
          const list = await listConversations().catch(() => null);
          if (selectedIdRef.current !== conversationId) return;
          if (list?.find((item) => item.id === conversationId)?.activeRunId) {
            conversationsRef.current = list;
            setConversations(list);
            setMessagesReloadNonce((n) => n + 1);
            return;
          }
        }
        setFailedQuery({
          text,
          options:
            createdConversationId && options?.forceNew
              ? { ...options, forceNew: false }
              : options,
        });
        setActionError(
          err instanceof ApiError && err.status === 422
            ? t("errors.modelConfig")
            : t("errors.sendMessage"),
        );
      } finally {
        sendingRef.current = false;
        setSending(false);
      }
    },
    [
      activeRun?.status,
      refreshMessages,
      selectConversation,
      selectedId,
      sending,
      t,
    ],
  );

  const handleSourceLaunchFromUrl = useCallback(
    (sourceIdParam: string) => {
      if (handledSourceLaunchRef.current === sourceIdParam) return;
      handledSourceLaunchRef.current = sourceIdParam;

      void (async () => {
        let source: SourceSummary | null =
          workspaceSourcesRef.current.find(
            (item) => item.id === sourceIdParam,
          ) ?? null;
        if (!source) {
          try {
            source = await getSource(sourceIdParam);
          } catch {
            return;
          }
        }
        setActiveSourceId(source.id);
        const sourceTitle =
          source.name[locale] || source.name.fa || source.name.en;
        await sendPrompt(buildSourceConnectPrompt(source, locale), {
          sourceId: source.id,
          title: sourceTitle,
          forceNew: true,
          clearUrlParams: ["sourceId", "autoStart", "prompt"],
        });
      })();
    },
    [locale, sendPrompt, setActiveSourceId],
  );

  function handleFormSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    void sendPrompt(composer);
  }

  function handleComposerKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (
      event.key === "Enter" &&
      !event.shiftKey &&
      !isActiveRunStatus(activeRun?.status)
    ) {
      event.preventDefault();
      void sendPrompt(composer);
    }
  }

  async function handleCancelRun() {
    if (
      !activeRun ||
      cancellingId === activeRun.id ||
      !isActiveRunStatus(activeRun.status)
    )
      return;
    const id = activeRun.id;
    setCancellingId(id);
    setActionError(null);
    try {
      const res = await cancelRun(id);
      if (activeRunIdRef.current !== id) return;
      if (res.status === "cancelled") {
        finishRun(id, "cancelled");
      } else {
        const detail = await getRunDetail(id);
        if (!isActiveRunStatus(detail.status))
          finishRun(id, detail.status, detail.error);
        else toast({ title: t("run.cancelledToast") });
      }
    } catch {
      if (activeRunIdRef.current === id) setActionError(t("errors.cancelRun"));
    } finally {
      setCancellingId((prev) => (prev === id ? null : prev));
    }
  }

  const handleInterruptUpdated = useCallback(
    (updated: AgentInterrupt) => {
      setInterrupts((prev) =>
        prev.map((item) => (item.id === updated.id ? updated : item)),
      );
      if (
        streamStateRef.current === "error" ||
        streamStateRef.current === "idle"
      ) {
        setStreamNonce((prev) => prev + 1);
      }
      if (activeRunIdRef.current === updated.runId) {
        void getRunDetail(updated.runId)
          .then(reconcileRun)
          .catch(() => {});
        void refreshInterrupts(updated.runId);
      }
    },
    [refreshInterrupts, reconcileRun],
  );

  const pendingInterrupts = useMemo(
    () =>
      shouldStreamRun
        ? interrupts.filter((item) => item.status === "pending")
        : [],
    [interrupts, shouldStreamRun],
  );

  const recentResolvedInterrupts = useMemo(
    () => interrupts.filter((item) => item.status !== "pending").slice(-2),
    [interrupts],
  );

  const starterCards = useMemo(
    () => [
      {
        key: "connectSource",
        icon: GlobeAltIcon,
        title: t("starters.connectSource.title"),
        prompt: t("starters.connectSource.prompt"),
      },
      {
        key: "inspectSite",
        icon: ChatBubbleLeftIcon,
        title: t("starters.inspectSite.title"),
        prompt: t("starters.inspectSite.prompt"),
      },
      {
        key: "buildDashboard",
        icon: RectangleStackIcon,
        title: t("starters.buildDashboard.title"),
        prompt: t("starters.buildDashboard.prompt"),
      },
      {
        key: "listSources",
        icon: WrenchScrewdriverIcon,
        title: t("starters.listSources.title"),
        prompt: t("starters.listSources.prompt"),
      },
    ],
    [t],
  );

  const lastUserMessage = useMemo(() => {
    for (let i = messages.length - 1; i >= 0; i -= 1) {
      const msg = messages[i];
      if (msg && msg.role === "user" && msg.runId === activeRunId) {
        const text = extractMessageText(msg).trim();
        if (text) return { message: msg, text };
      }
    }
    return null;
  }, [messages, activeRunId]);

  async function handleRetryFailedQuery() {
    if (!failedQuery || sending || isActiveRunStatus(activeRun?.status)) {
      return;
    }
    await sendPrompt(failedQuery.text, failedQuery.options);
  }

  async function handleRetryLastQuery() {
    if (!lastUserMessage || sending || isActiveRunStatus(activeRun?.status)) {
      return;
    }
    const sourceId = activeRun?.options?.sourceId;
    await sendPrompt(lastUserMessage.text, sourceId ? { sourceId } : undefined);
  }

  function handleRetryStream() {
    setStreamError(null);
    setStreamNonce((prev) => prev + 1);
  }

  const selectedConversation = conversations.find(
    (item) => item.id === selectedId,
  );
  const runIsActive = isActiveRunStatus(activeRun?.status);
  const runIsCancelling = runIsActive && cancellingId === activeRunId;
  const liveTool = runIsActive ? liveTools.at(-1) : undefined;
  const [slowRun, setSlowRun] = useState(false);
  useEffect(() => {
    setSlowRun(false);
    if (
      !activeRunId ||
      !shouldStreamRun ||
      activeRunStatus?.startsWith("waiting_")
    )
      return;
    const timer = setTimeout(() => setSlowRun(true), 30_000);
    return () => clearTimeout(timer);
  }, [activeRunId, shouldStreamRun, activeRunStatus]);
  const savedTool = useMemo(() => latestSavedTool(messages), [messages]);
  const unpersistedCreatedOutputs = useMemo(() => {
    if (createdOutputs.length === 0) return [];
    const persistedKeys = new Set<string>();
    for (const msg of messages) {
      for (const output of extractMessageOutputs(msg)) {
        persistedKeys.add(getOutputKey(output));
      }
    }
    return createdOutputs.filter(
      (output) => !persistedKeys.has(getOutputKey(output)),
    );
  }, [createdOutputs, messages]);
  const isEmptyThread =
    !loadingMessages &&
    !messagesError &&
    messages.length === 0 &&
    !liveTool &&
    !streamingText &&
    pendingInterrupts.length === 0;
  const needsLlmConfig =
    activeRun?.error?.code === "LLM_CONFIG_REQUIRED" ||
    (Boolean(llmSettings) &&
      !llmSettings?.configured &&
      !llmSettings?.serverFallbackConfigured);

  return (
    <div className="flex h-full min-h-0 w-full bg-background">
      <Suspense fallback={null}>
        <PromptQuerySync
          onPrompt={handlePromptFromUrl}
          onSourceLaunch={handleSourceLaunchFromUrl}
          onConversationParam={handleConversationParamFromUrl}
        />
      </Suspense>

      {/* Desktop Conversation History Rail */}
      <aside className="hidden w-72 shrink-0 flex-col border-e border-border/70 bg-background p-3 lg:flex">
        <ConversationHistoryList
          conversations={conversations}
          selectedId={selectedId}
          loading={loadingConversations}
          error={conversationsError}
          creating={creatingConv}
          locale={locale}
          onSelect={(id) => selectConversation(id, "push")}
          onNew={() => void handleNewConversation()}
          onRetry={() => void loadConversationsList()}
          onRequestDelete={setDeleteTargetId}
        />
      </aside>

      {/* Main Conversation Pane */}
      <section className="flex min-w-0 flex-1 flex-col">
        {/* Slim Chat Header */}
        <header className="flex h-11 shrink-0 items-center justify-between gap-2 border-b border-border/70 px-3 sm:px-5">
          <div className="flex min-w-0 items-center gap-1.5">
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              className="shrink-0 lg:hidden"
              aria-label={t("historyTitle")}
              onClick={() => setHistoryOpen(true)}
            >
              <HistoryIcon className="size-4" aria-hidden />
            </Button>
            {!isEmptyThread ? (
              <Button
                type="button"
                variant="ghost"
                size="icon-sm"
                className="shrink-0 lg:hidden"
                disabled={creatingConv}
                aria-label={t("conversations.new")}
                onClick={() => void handleNewConversation()}
              >
                <PlusIcon className="size-4" aria-hidden />
              </Button>
            ) : null}
            <h2
              className={`truncate text-sm ${
                isEmptyThread
                  ? "font-medium text-muted-foreground"
                  : "font-semibold text-foreground"
              }`}
            >
              {formatConversationTitle(
                selectedConversation?.title,
                t("newChatTitle"),
              )}
            </h2>
            {activeRun ? (
              <Badge variant={getRunStatusBadgeVariant(activeRun.status)}>
                {t(`run.statuses.${activeRun.status}`)}
              </Badge>
            ) : null}
            {streamState === "reconnecting" ? (
              <Badge variant="outline">{t("stream.reconnecting")}</Badge>
            ) : null}
          </div>

          <div className="flex shrink-0 items-center gap-2">
            {llmSettings?.configured && llmSettings.model ? (
              <Button asChild variant="ghost" size="xs">
                <Link href="/workspace/settings">
                  <CpuChipIcon className="size-3.5" aria-hidden />
                  <span dir="ltr" className="max-w-32 truncate">
                    {llmSettings.model}
                  </span>
                </Link>
              </Button>
            ) : null}
          </div>
        </header>

        {/* Scrollable Message Stream */}
        <div className="flex min-h-0 flex-1 flex-col overflow-y-auto px-3 py-4 sm:px-6 sm:py-6">
          <div
            className={`mx-auto flex w-full max-w-3xl flex-col gap-5 ${
              isEmptyThread ? "flex-1" : ""
            }`}
          >
            {loadingMessages ? (
              <div className="flex flex-col gap-4 py-4">
                <Skeleton className="ms-auto h-12 w-2/3 rounded-2xl" />
                <Skeleton className="h-20 w-4/5 rounded-2xl" />
                <Skeleton className="h-14 w-3/4 rounded-2xl" />
              </div>
            ) : messagesError ? (
              <Alert variant="destructive">
                <div className="flex items-start gap-2.5">
                  <AlertTriangleIcon
                    className="mt-0.5 size-4 shrink-0"
                    aria-hidden
                  />
                  <div className="min-w-0 flex-1">
                    <AlertTitle>{t("errors.title")}</AlertTitle>
                    <AlertDescription>
                      <div className="flex flex-col items-start gap-2">
                        <span>{messagesError}</span>
                        {selectedId ? (
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            onClick={() =>
                              setMessagesReloadNonce((prev) => prev + 1)
                            }
                          >
                            {t("common.retry")}
                          </Button>
                        ) : null}
                      </div>
                    </AlertDescription>
                  </div>
                </div>
              </Alert>
            ) : isEmptyThread ? (
              <div className="my-auto flex flex-col items-center gap-5 py-6">
                <div className="flex flex-col items-center gap-2.5 text-center">
                  <div className="flex size-10 items-center justify-center rounded-full bg-primary/10 text-primary">
                    <BoltIcon className="size-5" aria-hidden />
                  </div>
                  <h3 className="text-lg font-semibold tracking-tight text-foreground">
                    {t("emptyTitle")}
                  </h3>
                </div>

                <div className="flex max-w-md flex-wrap items-center justify-center gap-2">
                  {starterCards.map((card) => {
                    const Icon = card.icon;
                    return (
                      <button
                        key={card.key}
                        type="button"
                        disabled={sending || runIsActive}
                        onClick={() => void sendPrompt(card.prompt)}
                        className="inline-flex items-center gap-1.5 rounded-full border border-border/70 bg-card px-3.5 py-2 text-xs font-medium text-foreground shadow-xs transition-colors hover:border-border hover:bg-muted/60 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring disabled:opacity-50"
                      >
                        <Icon
                          className="size-3.5 shrink-0 text-primary"
                          aria-hidden
                        />
                        <span>{card.title}</span>
                      </button>
                    );
                  })}
                </div>
              </div>
            ) : (
              <>
                {messages.map((message) => {
                  const isUser = message.role === "user";
                  const text = extractMessageText(message);
                  const outputs = isUser ? [] : extractMessageOutputs(message);
                  const tool =
                    !liveTool && savedTool?.messageId === message.id
                      ? savedTool.tool
                      : undefined;
                  if (!text && !tool && outputs.length === 0) return null;

                  if (isUser) {
                    return (
                      <div key={message.id} className="flex justify-end">
                        <div className="max-w-[85%] rounded-2xl bg-primary px-4 py-2.5 text-sm leading-relaxed whitespace-pre-wrap text-primary-foreground shadow-xs">
                          {text}
                        </div>
                      </div>
                    );
                  }

                  return (
                    <div
                      key={message.id}
                      className="flex items-start gap-3 text-start"
                    >
                      <div className="mt-0.5 flex size-7 shrink-0 items-center justify-center rounded-full border border-border/70 bg-card text-primary">
                        <BoltIcon className="size-3.5" aria-hidden />
                      </div>
                      <div className="min-w-0 flex-1">
                        {text ? <MarkdownMessage content={text} /> : null}
                        {outputs.length > 0 ? (
                          <CreatedOutputCards
                            outputs={outputs}
                            locale={locale}
                            sources={workspaceSources}
                          />
                        ) : null}
                        {tool ? (
                          <ToolActivity
                            name={tool.toolName}
                            status={tool.status}
                          />
                        ) : null}
                      </div>
                    </div>
                  );
                })}

                {liveTool ? (
                  <ToolActivity name={liveTool.name} status={liveTool.status} />
                ) : null}

                {/* Live Streaming Assistant Reply */}
                {streamingText ? (
                  <div className="flex items-start gap-3">
                    <div className="mt-0.5 flex size-7 shrink-0 items-center justify-center rounded-full border border-border/70 bg-card text-primary">
                      <BoltIcon className="size-3.5" aria-hidden />
                    </div>
                    <div className="min-w-0 flex-1">
                      <MarkdownMessage content={streamingText} />
                    </div>
                  </div>
                ) : runIsActive &&
                  (runIsCancelling ||
                    (liveTool?.status !== "running" &&
                      pendingInterrupts.length === 0)) ? (
                  <div className="flex items-center gap-3">
                    <div className="flex size-7 shrink-0 items-center justify-center rounded-full border border-border/70 bg-card text-primary">
                      <BoltIcon className="size-3.5" aria-hidden />
                    </div>
                    <div className="flex items-center gap-2 text-xs text-muted-foreground">
                      <Spinner size="sm" decorative />
                      <span>
                        {runIsCancelling
                          ? t("run.cancelling")
                          : t("run.thinking")}
                      </span>
                    </div>
                  </div>
                ) : null}

                {/* Pending & Recently Resolved Interrupt Cards */}
                {pendingInterrupts.map((interrupt) => (
                  <InterruptCard
                    key={interrupt.id}
                    interrupt={interrupt}
                    onUpdated={handleInterruptUpdated}
                  />
                ))}

                {recentResolvedInterrupts.map((interrupt) => (
                  <InterruptCard
                    key={interrupt.id}
                    interrupt={interrupt}
                    onUpdated={handleInterruptUpdated}
                  />
                ))}

                {/* Live Created Sources & Output Pages (until persisted on message) */}
                {unpersistedCreatedOutputs.length > 0 ? (
                  <CreatedOutputCards
                    outputs={unpersistedCreatedOutputs}
                    locale={locale}
                    sources={workspaceSources}
                  />
                ) : null}
              </>
            )}

            {activeRun?.status === "cancelled" && !streamError ? (
              <Alert variant="default">
                <div className="flex items-center gap-2.5">
                  <InformationCircleIcon
                    className="size-4 shrink-0"
                    aria-hidden
                  />
                  <AlertDescription className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      {t("run.cancelledNotice")}
                      {lastUserMessage && !failedQuery ? (
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          disabled={sending}
                          onClick={() => void handleRetryLastQuery()}
                        >
                          {t("common.retry")}
                        </Button>
                      ) : null}
                    </div>
                  </AlertDescription>
                </div>
              </Alert>
            ) : null}

            {activeRun?.status === "failed" || streamError ? (
              <Alert variant="destructive">
                <div className="flex items-start gap-2.5">
                  <AlertTriangleIcon
                    className="mt-0.5 size-4 shrink-0"
                    aria-hidden
                  />
                  <div className="min-w-0 flex-1">
                    <AlertTitle>
                      {activeRun?.status === "failed"
                        ? t("errors.runFailedTitle")
                        : t("errors.streamTitle")}
                    </AlertTitle>
                    <AlertDescription>
                      <div className="flex flex-col items-start gap-2">
                        <span>
                          {streamError ??
                            t(runErrorKey(activeRun?.error?.code))}
                        </span>
                        {activeRun?.status === "failed" &&
                        lastUserMessage &&
                        !failedQuery ? (
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            disabled={sending || runIsActive}
                            onClick={() => void handleRetryLastQuery()}
                          >
                            {t("common.retry")}
                          </Button>
                        ) : streamError && shouldStreamRun ? (
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            onClick={handleRetryStream}
                          >
                            {t("common.retry")}
                          </Button>
                        ) : null}
                      </div>
                    </AlertDescription>
                  </div>
                </div>
              </Alert>
            ) : null}

            {actionError ? (
              <Alert variant="destructive">
                <div className="flex items-start gap-2.5">
                  <AlertTriangleIcon
                    className="mt-0.5 size-4 shrink-0"
                    aria-hidden
                  />
                  <div className="min-w-0 flex-1">
                    <AlertTitle>{t("errors.title")}</AlertTitle>
                    <AlertDescription>
                      <div className="flex flex-col items-start gap-2">
                        <span>{actionError}</span>
                        {failedQuery ? (
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            disabled={sending || runIsActive}
                            onClick={() => void handleRetryFailedQuery()}
                          >
                            {t("common.retry")}
                          </Button>
                        ) : null}
                      </div>
                    </AlertDescription>
                  </div>
                </div>
              </Alert>
            ) : null}

            <div ref={messagesEndRef} />
          </div>
        </div>

        {/* Bottom Composer */}
        <div className="shrink-0 bg-background px-3 pt-1.5 pb-3 sm:px-6 sm:pb-4">
          <div className="mx-auto flex w-full max-w-3xl flex-col gap-2">
            {needsLlmConfig ? (
              <Link
                href="/workspace/settings"
                className="flex items-center justify-between gap-2 rounded-2xl border border-status-warning/50 bg-status-warning/10 px-3.5 py-2 text-xs text-foreground transition-colors hover:bg-status-warning/15 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
              >
                <span className="flex min-w-0 items-center gap-2">
                  <AlertTriangleIcon
                    className="size-3.5 shrink-0 text-status-warning"
                    aria-hidden
                  />
                  <span className="truncate font-medium">
                    {t("llmMissingTitle")}
                  </span>
                </span>
                <span className="flex shrink-0 items-center gap-1 font-medium text-muted-foreground">
                  <span>{t("configureLlmShort")}</span>
                  <ForwardChevronIcon className="size-3.5" aria-hidden />
                </span>
              </Link>
            ) : null}

            {slowRun &&
            runIsActive &&
            !streamError &&
            !runIsCancelling &&
            !pendingInterrupts.length ? (
              <p role="status" className="text-xs text-muted-foreground">
                {t("run.slow")}
              </p>
            ) : null}
            {pendingInterrupts.length > 0 ? (
              <Alert variant="warning">
                <div className="flex items-start gap-2.5">
                  <InformationCircleIcon
                    className="mt-0.5 size-4 shrink-0"
                    aria-hidden
                  />
                  <AlertDescription className="min-w-0 flex-1">
                    {t("interrupts.pendingBanner")}
                  </AlertDescription>
                </div>
              </Alert>
            ) : null}

            <form
              onSubmit={handleFormSubmit}
              className="flex items-end gap-2 rounded-3xl border border-border bg-card py-1.5 ps-4 pe-1.5 shadow-xs transition-colors focus-within:border-ring"
            >
              <textarea
                ref={textareaRef}
                value={composer}
                rows={1}
                disabled={sending}
                placeholder={t("composerPlaceholder")}
                aria-label={t("composerPlaceholder")}
                className="max-h-36 min-h-8 min-w-0 flex-1 resize-none bg-transparent py-1 text-sm leading-6 text-foreground placeholder:text-muted-foreground focus:outline-none disabled:cursor-not-allowed disabled:opacity-50 max-lg:min-h-11 max-lg:py-2.5"
                onKeyDown={handleComposerKeyDown}
                onChange={(event) => {
                  setComposer(event.target.value);
                  event.currentTarget.style.height = "auto";
                  event.currentTarget.style.height = `${Math.min(event.currentTarget.scrollHeight, 144)}px`;
                }}
              />

              {runIsActive ? (
                <Button
                  type="button"
                  variant="destructive"
                  size="icon-sm"
                  disabled={runIsCancelling}
                  aria-label={runIsCancelling ? t("run.cancelling") : t("stop")}
                  title={runIsCancelling ? t("run.cancelling") : t("stop")}
                  onClick={() => void handleCancelRun()}
                >
                  {runIsCancelling ? (
                    <Spinner size="sm" decorative />
                  ) : (
                    <svg
                      viewBox="0 0 16 16"
                      fill="currentColor"
                      className="size-3.5"
                      aria-hidden="true"
                    >
                      <rect x="3" y="3" width="10" height="10" rx="2" />
                    </svg>
                  )}
                </Button>
              ) : (
                <Button
                  type="submit"
                  size="icon-sm"
                  aria-label={t("send")}
                  disabled={!composer.trim() || sending}
                >
                  {sending ? (
                    <Spinner size="sm" decorative />
                  ) : (
                    <SendIcon className="size-4" aria-hidden />
                  )}
                </Button>
              )}
            </form>
          </div>
        </div>
      </section>

      {/* Mobile Conversation History Sheet */}
      <Sheet open={historyOpen} onOpenChange={setHistoryOpen}>
        <SheetContent
          side="start"
          closeLabel={tCommon("close")}
          className="flex w-76 max-w-[85vw] flex-col gap-0 p-0 lg:hidden"
        >
          <SheetHeader className="border-b border-border/70 px-4 py-3.5">
            <SheetTitle>{t("historyTitle")}</SheetTitle>
          </SheetHeader>
          <div className="min-h-0 flex-1 p-3">
            <ConversationHistoryList
              conversations={conversations}
              selectedId={selectedId}
              loading={loadingConversations}
              error={conversationsError}
              creating={creatingConv}
              locale={locale}
              onSelect={(id) => {
                selectConversation(id, "push");
                setHistoryOpen(false);
              }}
              onNew={() => void handleNewConversation()}
              onRetry={() => void loadConversationsList()}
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
        title={t("deleteConfirmTitle")}
        description={t("deleteConfirmDescription")}
        confirmLabel={t("confirmDelete")}
        cancelLabel={t("cancel")}
        variant="destructive"
        onConfirm={() => void handleConfirmDeleteConversation()}
      />
    </div>
  );
}
