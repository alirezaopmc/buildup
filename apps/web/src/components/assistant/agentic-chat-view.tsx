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
  ChevronDownIcon,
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
import { Link, useRouter } from "@/i18n/navigation";
import {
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
  | { kind: "page"; title: string; slug: string }
  | { kind: "source"; id: string; name: string };

interface ToolPart {
  type: "tool_activity";
  toolExecutionId: string;
  toolName: string;
  status: string;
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

function PromptQuerySync({
  onPrompt,
  onSourceLaunch,
}: {
  onPrompt: (prompt: string) => void;
  onSourceLaunch: (sourceId: string) => void;
}) {
  const searchParams = useSearchParams();
  const prompt = searchParams.get("prompt");
  const sourceId = searchParams.get("sourceId");
  const autoStart = searchParams.get("autoStart");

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

function ToolStepsDisclosure({ parts }: { parts: ToolPart[] }) {
  const t = useTranslations("assistant");
  const [open, setOpen] = useState(false);

  return (
    <div className="mt-1.5">
      <button
        type="button"
        onClick={() => setOpen((prev) => !prev)}
        aria-expanded={open}
        className="inline-flex items-center gap-1.5 rounded-lg px-1.5 py-0.5 text-xs text-muted-foreground transition-colors hover:bg-muted/70 hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
      >
        <WrenchScrewdriverIcon className="size-3.5 shrink-0" aria-hidden />
        <span>{t("stepsCount", { count: parts.length })}</span>
        <ChevronDownIcon
          className={`size-3.5 shrink-0 transition-transform ${
            open ? "rotate-180" : ""
          }`}
          aria-hidden
        />
      </button>

      {open ? (
        <ul className="mt-1.5 flex flex-col gap-1.5 rounded-xl border border-border/60 bg-muted/30 p-2.5">
          {parts.map((tool) => (
            <li
              key={tool.toolExecutionId}
              className="flex items-center justify-between gap-2 text-xs"
            >
              <span
                dir="ltr"
                className="truncate font-mono text-[11px] text-foreground"
              >
                {tool.toolName}
              </span>
              <Badge
                variant={
                  tool.status === "failed"
                    ? "danger"
                    : tool.status === "completed"
                      ? "success"
                      : "neutral"
                }
              >
                {tool.status}
              </Badge>
            </li>
          ))}
        </ul>
      ) : null}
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

  const [activeRun, setActiveRun] = useState<AgentRunDetail | null>(null);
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
  const [cancellingRun, setCancellingRun] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);

  const seenSequencesRef = useRef<Set<number>>(new Set());
  const lastSequenceRef = useRef<number>(0);
  const activeRunIdRef = useRef<string | null>(null);
  const selectedIdRef = useRef<string | null>(null);
  const conversationsRef = useRef<Conversation[]>([]);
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
        const list = await listConversations();
        setConversations(list);
        setSelectedId((current) => {
          if (preferredId && list.some((item) => item.id === preferredId)) {
            return preferredId;
          }
          if (current && list.some((item) => item.id === current)) {
            return current;
          }
          return list[0]?.id ?? null;
        });
      } catch (err) {
        setConversationsError(
          err instanceof Error ? err.message : t("errors.loadConversations"),
        );
      } finally {
        setLoadingConversations(false);
      }
    },
    [t],
  );

  useEffect(() => {
    void loadConversationsList();
  }, [loadConversationsList]);

  const refreshMessages = useCallback(async (conversationId: string) => {
    const data = await listConversationMessages(conversationId);
    if (selectedIdRef.current === conversationId) {
      setMessages(data);
    }
    return data;
  }, []);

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

  // Load selected conversation's messages, active run, and interrupts.
  useEffect(() => {
    if (!selectedId) {
      setMessages([]);
      setActiveRun(null);
      setInterrupts([]);
      setStreamingText("");
      setLiveTools([]);
      setCreatedOutputs([]);
      setStreamState("idle");
      setStreamError(null);
      seenSequencesRef.current = new Set();
      lastSequenceRef.current = 0;
      return;
    }

    let cancelled = false;
    setLoadingMessages(true);
    setMessagesError(null);
    setActionError(null);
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
        if (cancelled) return;
        setMessages(msgs);

        const conv = conversationsRef.current.find(
          (item) => item.id === selectedId,
        );
        if (conv?.activeRunId) {
          const [detail, runInterrupts] = await Promise.all([
            getRunDetail(conv.activeRunId).catch(() => null),
            listRunInterrupts(conv.activeRunId).catch(
              () => [] as AgentInterrupt[],
            ),
          ]);
          if (cancelled) return;
          if (detail) {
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
          }
          setInterrupts(runInterrupts);
        }
      } catch (err) {
        if (cancelled) return;
        setMessagesError(
          err instanceof Error ? err.message : t("errors.loadMessages"),
        );
      } finally {
        if (!cancelled) {
          setLoadingMessages(false);
        }
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [selectedId, t]);

  const activeRunId = activeRun?.id ?? null;
  const activeRunStatus = activeRun?.status ?? null;
  const shouldStreamRun =
    Boolean(activeRunId) && isActiveRunStatus(activeRunStatus);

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
      if (seenSequencesRef.current.has(envelope.sequence)) {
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
          setStreamingText("");
          break;

        case "TEXT_MESSAGE_CONTENT":
          if (envelope.delta) {
            setStreamingText((prev) => prev + envelope.delta);
          }
          break;

        case "TEXT_MESSAGE_END":
          if (selectedIdRef.current) {
            void refreshMessages(selectedIdRef.current).then(() => {
              if (!cancelled) {
                setStreamingText("");
              }
            });
          }
          break;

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
              void refreshWorkspace();
              setCreatedOutputs((prev) =>
                prev.some((item) => item.kind === "page" && item.slug === slug)
                  ? prev
                  : [...prev, { kind: "page", slug, title }],
              );
            }
          }
          break;
        }

        case "RUN_FINISHED":
          reachedTerminal = true;
          setActiveRun((prev) =>
            prev && prev.id === envelope.runId
              ? { ...prev, status: "completed" }
              : prev,
          );
          setConversations((prev) =>
            prev.map((item) =>
              item.activeRunId === envelope.runId
                ? { ...item, activeRunId: null }
                : item,
            ),
          );
          void refreshWorkspace();
          if (selectedIdRef.current) {
            void refreshMessages(selectedIdRef.current).then(() => {
              if (!cancelled) setStreamingText("");
            });
          }
          void refreshInterrupts(envelope.runId);
          void getRunDetail(envelope.runId)
            .then((detail) => {
              if (!cancelled && activeRunIdRef.current === envelope.runId) {
                setActiveRun(detail);
              }
            })
            .catch(() => {});
          break;

        case "RUN_ERROR":
          reachedTerminal = true;
          setActiveRun((prev) =>
            prev && prev.id === envelope.runId
              ? {
                  ...prev,
                  status: "failed",
                  error: { message: envelope.message ?? t("errors.runFailed") },
                }
              : prev,
          );
          setConversations((prev) =>
            prev.map((item) =>
              item.activeRunId === envelope.runId
                ? { ...item, activeRunId: null }
                : item,
            ),
          );
          setStreamError(envelope.message ?? t("errors.runFailed"));
          if (selectedIdRef.current) {
            void refreshMessages(selectedIdRef.current);
          }
          void refreshInterrupts(envelope.runId);
          break;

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
                if (!cancelled && activeRunIdRef.current === envelope.runId) {
                  setActiveRun(detail);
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

        attempt = 0;
        setStreamState("streaming");
        setStreamError(null);

        const reader = response.body.getReader();
        const decoder = new TextDecoder();
        let buffer = "";

        while (!cancelled) {
          const { done, value } = await reader.read();
          if (done) break;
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

        const detail = await getRunDetail(activeRunId).catch(() => null);
        if (cancelled) return;
        if (detail) {
          setActiveRun(detail);
          if (!isActiveRunStatus(detail.status)) {
            reachedTerminal = true;
            setStreamState("idle");
            if (selectedIdRef.current) {
              void refreshMessages(selectedIdRef.current).then(() => {
                if (!cancelled) setStreamingText("");
              });
            }
            void refreshInterrupts(activeRunId);
            return;
          }
        }

        throw new Error("Stream closed unexpectedly");
      } catch (err) {
        if (cancelled || controller.signal.aborted || reachedTerminal) {
          return;
        }
        attempt += 1;
        if (attempt > 6) {
          setStreamState("error");
          setStreamError(
            err instanceof Error ? err.message : t("errors.streamDisconnected"),
          );
          return;
        }
        const delayMs = Math.min(1000 * 2 ** (attempt - 1), 8000);
        setStreamState("reconnecting");
        reconnectTimer = setTimeout(() => {
          void connect();
        }, delayMs);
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
    locale,
    refreshMessages,
    refreshInterrupts,
    refreshWorkspace,
    t,
  ]);

  useEffect(() => {
    if (messages.length > 0 || streamingText || liveTools.length > 0) {
      messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
    }
  }, [messages.length, streamingText, liveTools.length]);

  async function handleNewConversation() {
    if (creatingConv) return;
    setCreatingConv(true);
    setActionError(null);
    setHistoryOpen(false);
    try {
      const created = await createConversation();
      setConversations((prev) => [created, ...prev]);
      setSelectedId(created.id);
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
    try {
      await deleteConversation(targetId);
      setConversations((prev) => {
        const next = prev.filter((item) => item.id !== targetId);
        if (selectedId === targetId) {
          setSelectedId(next[0]?.id ?? null);
        }
        return next;
      });
      toast({ title: t("conversations.deletedToast") });
    } catch (err) {
      setActionError(
        err instanceof Error ? err.message : t("errors.deleteConversation"),
      );
    }
  }

  const sendPrompt = useCallback(
    async (
      rawText: string,
      options?: { sourceId?: string; title?: string; forceNew?: boolean },
    ) => {
      const text = rawText.trim();
      if (!text || sending || isActiveRunStatus(activeRun?.status)) return;

      setSending(true);
      setActionError(null);
      setStreamError(null);
      setStreamingText("");
      setLiveTools([]);
      setInterrupts([]);
      setCreatedOutputs([]);
      seenSequencesRef.current = new Set();
      lastSequenceRef.current = 0;

      try {
        let conversationId = options?.forceNew ? null : selectedId;
        if (!conversationId) {
          const explicitTitle = options?.title?.trim().slice(0, 60);
          const created = await createConversation(
            explicitTitle ? { title: explicitTitle } : undefined,
          );
          setConversations((prev) => [created, ...prev]);
          setSelectedId(created.id);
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
        setComposer("");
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

        await refreshMessages(conversationId);
        const detail = await getRunDetail(started.runId);
        setActiveRun(detail);
      } catch (err) {
        setActionError(
          err instanceof Error ? err.message : t("errors.sendMessage"),
        );
      } finally {
        setSending(false);
      }
    },
    [activeRun?.status, refreshMessages, selectedId, sending, t],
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
        router.replace("/workspace/agent", { scroll: false });
        const sourceTitle =
          source.name[locale] || source.name.fa || source.name.en;
        await sendPrompt(buildSourceConnectPrompt(source, locale), {
          sourceId: source.id,
          title: sourceTitle,
          forceNew: true,
        });
      })();
    },
    [locale, router, sendPrompt, setActiveSourceId],
  );

  function handleFormSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    void sendPrompt(composer);
  }

  function handleComposerKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (event.key === "Enter" && !event.shiftKey) {
      event.preventDefault();
      void sendPrompt(composer);
    }
  }

  async function handleCancelRun() {
    if (!activeRun || cancellingRun || !isActiveRunStatus(activeRun.status)) {
      return;
    }
    setCancellingRun(true);
    setActionError(null);
    try {
      const res = await cancelRun(activeRun.id);
      setActiveRun((prev) => (prev ? { ...prev, status: res.status } : prev));
      setConversations((prev) =>
        prev.map((item) =>
          item.id === selectedId ? { ...item, activeRunId: null } : item,
        ),
      );
      toast({ title: t("run.cancelledToast") });
    } catch (err) {
      setActionError(
        err instanceof Error ? err.message : t("errors.cancelRun"),
      );
    } finally {
      setCancellingRun(false);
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
      if (activeRunIdRef.current) {
        const currentRunId = activeRunIdRef.current;
        void getRunDetail(currentRunId)
          .then((detail) => {
            if (activeRunIdRef.current === currentRunId) {
              setActiveRun(detail);
            }
          })
          .catch(() => {});
        void refreshInterrupts(currentRunId);
      }
    },
    [refreshInterrupts],
  );

  const pendingInterrupts = useMemo(
    () => interrupts.filter((item) => item.status === "pending"),
    [interrupts],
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

  const selectedConversation = conversations.find(
    (item) => item.id === selectedId,
  );
  const runIsActive = isActiveRunStatus(activeRun?.status);
  const isEmptyThread =
    !loadingMessages &&
    !messagesError &&
    messages.length === 0 &&
    !streamingText &&
    pendingInterrupts.length === 0;
  const needsLlmConfig =
    Boolean(llmSettings) &&
    !llmSettings?.configured &&
    !llmSettings?.serverFallbackConfigured;

  return (
    <div className="flex h-full min-h-0 w-full bg-background">
      <Suspense fallback={null}>
        <PromptQuerySync
          onPrompt={handlePromptFromUrl}
          onSourceLaunch={handleSourceLaunchFromUrl}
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
          onSelect={setSelectedId}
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
            {actionError ? (
              <Alert variant="destructive">
                <div className="flex items-start gap-2.5">
                  <AlertTriangleIcon
                    className="mt-0.5 size-4 shrink-0"
                    aria-hidden
                  />
                  <div className="min-w-0 flex-1">
                    <AlertTitle>{t("errors.title")}</AlertTitle>
                    <AlertDescription>{actionError}</AlertDescription>
                  </div>
                </div>
              </Alert>
            ) : null}

            {streamError ? (
              <Alert variant="destructive">
                <div className="flex items-start gap-2.5">
                  <AlertTriangleIcon
                    className="mt-0.5 size-4 shrink-0"
                    aria-hidden
                  />
                  <div className="min-w-0 flex-1">
                    <AlertTitle>{t("errors.streamTitle")}</AlertTitle>
                    <AlertDescription>{streamError}</AlertDescription>
                  </div>
                </div>
              </Alert>
            ) : null}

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
                            onClick={() => void refreshMessages(selectedId)}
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
                  const toolParts = message.content.filter(
                    (part): part is ToolPart => part.type === "tool_activity",
                  );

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
                        {text ? (
                          <MarkdownMessage content={text} />
                        ) : toolParts.length > 0 ? (
                          <p className="text-xs text-muted-foreground">
                            {t("run.toolStep")}
                          </p>
                        ) : null}
                        {toolParts.length > 0 ? (
                          <ToolStepsDisclosure parts={toolParts} />
                        ) : null}
                      </div>
                    </div>
                  );
                })}

                {/* Live Tool Execution Progress */}
                {runIsActive && liveTools.length > 0 ? (
                  <div className="flex items-start gap-3">
                    <div className="mt-0.5 flex size-7 shrink-0 items-center justify-center rounded-full border border-border/70 bg-card text-primary">
                      <WrenchScrewdriverIcon className="size-3.5" aria-hidden />
                    </div>
                    <div className="flex min-w-0 flex-1 flex-col gap-1.5 rounded-2xl border border-border/70 bg-muted/30 p-3">
                      {liveTools.map((tool) => (
                        <div
                          key={tool.id}
                          className="flex items-center justify-between gap-2 text-xs"
                        >
                          <div className="flex min-w-0 items-center gap-2">
                            {tool.status === "running" ? (
                              <Spinner size="sm" decorative />
                            ) : tool.status === "completed" ? (
                              <CheckIcon
                                className="size-3.5 shrink-0 text-status-success"
                                aria-hidden
                              />
                            ) : (
                              <AlertTriangleIcon
                                className="size-3.5 shrink-0 text-destructive"
                                aria-hidden
                              />
                            )}
                            <span
                              dir="ltr"
                              className="truncate font-mono text-[11px] text-foreground"
                            >
                              {tool.name}
                            </span>
                          </div>
                          <Badge
                            variant={
                              tool.status === "failed"
                                ? "danger"
                                : tool.status === "completed"
                                  ? "success"
                                  : "neutral"
                            }
                          >
                            {t(`run.toolStatuses.${tool.status}`)}
                          </Badge>
                        </div>
                      ))}
                    </div>
                  </div>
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
                ) : runIsActive && pendingInterrupts.length === 0 ? (
                  <div className="flex items-center gap-3">
                    <div className="flex size-7 shrink-0 items-center justify-center rounded-full border border-border/70 bg-card text-primary">
                      <BoltIcon className="size-3.5" aria-hidden />
                    </div>
                    <div className="flex items-center gap-2 text-xs text-muted-foreground">
                      <Spinner size="sm" decorative />
                      <span>{t("run.thinking")}</span>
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

                {/* Created Sources & Output Pages */}
                {createdOutputs.length > 0 ? (
                  <div className="flex flex-wrap gap-2 rounded-2xl border border-border/70 bg-card p-3">
                    {createdOutputs.map((output) =>
                      output.kind === "page" ? (
                        <Button
                          key={`page-${output.slug}`}
                          asChild
                          variant="outline"
                          size="sm"
                        >
                          <Link href={`/workspace/pages/${output.slug}`}>
                            <RectangleStackIcon
                              className="size-4"
                              aria-hidden
                            />
                            <span>
                              {t("outputs.openPage", { title: output.title })}
                            </span>
                          </Link>
                        </Button>
                      ) : (
                        <Button
                          key={`source-${output.id}`}
                          asChild
                          variant="outline"
                          size="sm"
                        >
                          <Link href={`/workspace/sources/${output.id}`}>
                            <GlobeAltIcon className="size-4" aria-hidden />
                            <span>
                              {t("outputs.inspectSource", {
                                name: output.name,
                              })}
                            </span>
                          </Link>
                        </Button>
                      ),
                    )}
                  </div>
                ) : null}
              </>
            )}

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
                disabled={sending || runIsActive}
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
                  disabled={cancellingRun}
                  aria-label={cancellingRun ? t("run.cancelling") : t("stop")}
                  title={cancellingRun ? t("run.cancelling") : t("stop")}
                  onClick={() => void handleCancelRun()}
                >
                  {cancellingRun ? (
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
                setSelectedId(id);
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
