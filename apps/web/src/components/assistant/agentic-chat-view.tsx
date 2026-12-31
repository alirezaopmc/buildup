"use client";

import type {
  AgentInterrupt,
  AgentRunDetail,
  AgentRunStatus,
  AgUiEnvelope,
  BrowserSession,
  Conversation,
  Message,
} from "@buildup/shared";
import { ACTIVE_AGENT_RUN_STATUSES } from "@buildup/shared";
import {
  Alert,
  AlertDescription,
  AlertTitle,
  Badge,
  Button,
  Card,
  CardContent,
  EmptyState,
  Skeleton,
  Spinner,
  toast,
} from "@manovaspace/ui";
import { Textarea } from "@manovaspace/ui/experimental";
import {
  AlertTriangleIcon,
  BoltIcon,
  ChatBubbleLeftIcon,
  ComputerDesktopIcon,
  GlobeAltIcon,
  InformationCircleIcon,
  PlusIcon,
  RectangleStackIcon,
  TrashIcon,
  XMarkIcon,
} from "@manovaspace/ui/icons";
import { useTranslations } from "next-intl";
import {
  type FormEvent,
  type KeyboardEvent,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";

import { useWorkspace } from "@/components/workspace/workspace-context";
import { Link } from "@/i18n/navigation";
import {
  cancelRun,
  createConversation,
  deleteConversation,
  getBrowserSession,
  getRunDetail,
  getRunEventsUrl,
  listConversationBrowserSessions,
  listConversationMessages,
  listConversations,
  listRunInterrupts,
  startConversationRun,
} from "@/lib/api-client";

import { InterruptCard } from "./interrupt-card";
import { LiveBrowserViewer } from "./live-browser-viewer";

interface LiveToolActivity {
  id: string;
  name: string;
  status: "running" | "completed" | "failed";
}

type CreatedOutputItem =
  | { kind: "page"; title: string; slug: string }
  | { kind: "source"; id: string; name: string };

const ACTIVE_STATUS_SET = new Set<AgentRunStatus>(ACTIVE_AGENT_RUN_STATUSES);

function isActiveRunStatus(status: AgentRunStatus | null | undefined): boolean {
  return Boolean(status && ACTIVE_STATUS_SET.has(status));
}

function getRunStatusBadgeVariant(
  status: AgentRunStatus,
): "default" | "success" | "warning" | "destructive" | "secondary" | "outline" {
  switch (status) {
    case "queued":
    case "resuming":
      return "secondary";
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
      return "destructive";
    default:
      return "outline";
  }
}

function extractMessageText(message: Message): string {
  return message.content
    .filter(
      (part): part is { type: "text"; text: string } => part.type === "text",
    )
    .map((part) => part.text)
    .join("\n");
}

function findLatestBrowserSessionId(messages: Message[]): string | null {
  for (let i = messages.length - 1; i >= 0; i -= 1) {
    const parts = messages[i]?.content ?? [];
    for (let j = parts.length - 1; j >= 0; j -= 1) {
      const part = parts[j];
      if (part?.type === "browser_ref" && part.sessionId) {
        return part.sessionId;
      }
    }
  }
  return null;
}

export function AgenticChatView() {
  const t = useTranslations("assistant");
  const { refreshWorkspace } = useWorkspace();

  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [loadingConversations, setLoadingConversations] = useState(true);
  const [conversationsError, setConversationsError] = useState<string | null>(
    null,
  );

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

  const [browserOpen, setBrowserOpen] = useState(false);
  const [browserSession, setBrowserSession] = useState<BrowserSession | null>(
    null,
  );

  const [composer, setComposer] = useState("");
  const [sending, setSending] = useState(false);
  const [creatingConv, setCreatingConv] = useState(false);
  const [deletingConvId, setDeletingConvId] = useState<string | null>(null);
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

  const syncBrowserSession = useCallback(async (sessionId: string) => {
    try {
      const session = await getBrowserSession(sessionId);
      if (session.status === "closed") {
        setBrowserSession((prev) => (prev?.id === sessionId ? null : prev));
      } else {
        setBrowserSession(session);
      }
    } catch {
      // Session may be expired or closed.
    }
  }, []);

  const refreshInterrupts = useCallback(
    async (runId: string) => {
      try {
        const list = await listRunInterrupts(runId);
        if (activeRunIdRef.current === runId) {
          setInterrupts(list);
          for (const interrupt of list) {
            if (interrupt.status === "pending" && interrupt.browserSessionId) {
              void syncBrowserSession(interrupt.browserSessionId);
              if (interrupt.type === "browser_takeover") {
                setBrowserOpen(true);
              }
            }
          }
        }
      } catch {
        // Transient refresh failures are handled by explicit run load/SSE state.
      }
    },
    [syncBrowserSession],
  );

  // Load selected conversation's messages, active run, interrupts, and latest browser ref.
  useEffect(() => {
    if (!selectedId) {
      setMessages([]);
      setActiveRun(null);
      setInterrupts([]);
      setStreamingText("");
      setLiveTools([]);
      setBrowserSession(null);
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
    setBrowserSession(null);
    setCreatedOutputs([]);
    setStreamError(null);
    seenSequencesRef.current = new Set();
    lastSequenceRef.current = 0;

    void (async () => {
      try {
        const [msgs, sessions] = await Promise.all([
          listConversationMessages(selectedId),
          listConversationBrowserSessions(selectedId).catch(
            () => [] as BrowserSession[],
          ),
        ]);
        if (cancelled) return;
        setMessages(msgs);

        if (sessions.length > 0 && sessions[0]) {
          setBrowserSession(sessions[0]);
        } else {
          const lastBrowserId = findLatestBrowserSessionId(msgs);
          if (lastBrowserId) {
            void syncBrowserSession(lastBrowserId);
          }
        }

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
  }, [selectedId, syncBrowserSession, t]);

  const activeRunId = activeRun?.id ?? null;
  const activeRunStatus = activeRun?.status ?? null;
  const shouldStreamRun =
    Boolean(activeRunId) && isActiveRunStatus(activeRunStatus);

  // Connect durable SSE stream with cookie auth, sequence deduplication, and reconnect.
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
              toolName === "browser.open" &&
              typeof output?.sessionId === "string"
            ) {
              void syncBrowserSession(output.sessionId);
              setBrowserOpen(true);
            }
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
                  typeof nameObj?.en === "string"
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
          if (
            eventName === "interrupt.created" ||
            eventName === "interrupt.resolved" ||
            eventName === "interrupt.cancelled" ||
            eventName === "run.paused"
          ) {
            if (
              eventName === "interrupt.created" &&
              envelope.value &&
              typeof envelope.value.browserSessionId === "string"
            ) {
              void syncBrowserSession(envelope.value.browserSessionId);
            }
            void refreshInterrupts(envelope.runId);
            void getRunDetail(envelope.runId)
              .then((detail) => {
                if (!cancelled && activeRunIdRef.current === envelope.runId) {
                  setActiveRun(detail);
                }
              })
              .catch(() => {});
          }
          if (eventName.startsWith("browser.")) {
            const payloadSessionId =
              envelope.value && typeof envelope.value.sessionId === "string"
                ? envelope.value.sessionId
                : null;
            if (payloadSessionId) {
              void syncBrowserSession(payloadSessionId);
              if (eventName === "browser.session.created") {
                setBrowserOpen(true);
              }
            }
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

        // Verify whether the run finished while stream closed.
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
    refreshMessages,
    refreshInterrupts,
    refreshWorkspace,
    syncBrowserSession,
    t,
  ]);

  // Keep latest message visible during streaming.
  useEffect(() => {
    if (messages.length > 0 || streamingText) {
      messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
    }
  }, [messages.length, streamingText]);

  async function handleNewConversation() {
    if (creatingConv) return;
    setCreatingConv(true);
    setActionError(null);
    try {
      const created = await createConversation();
      setConversations((prev) => [created, ...prev]);
      setSelectedId(created.id);
    } catch (err) {
      setActionError(
        err instanceof Error ? err.message : t("errors.createConversation"),
      );
    } finally {
      setCreatingConv(false);
    }
  }

  async function handleDeleteConversation(conversationId: string) {
    if (deletingConvId) return;
    setDeletingConvId(conversationId);
    setActionError(null);
    try {
      await deleteConversation(conversationId);
      setConversations((prev) => {
        const next = prev.filter((item) => item.id !== conversationId);
        if (selectedId === conversationId) {
          setSelectedId(next[0]?.id ?? null);
        }
        return next;
      });
      toast({ title: t("conversations.deletedToast") });
    } catch (err) {
      setActionError(
        err instanceof Error ? err.message : t("errors.deleteConversation"),
      );
    } finally {
      setDeletingConvId(null);
    }
  }

  async function handleSendMessage(event?: FormEvent<HTMLFormElement>) {
    event?.preventDefault();
    const text = composer.trim();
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
      let conversationId = selectedId;
      if (!conversationId) {
        const created = await createConversation({
          title: text.slice(0, 60),
        });
        setConversations((prev) => [created, ...prev]);
        setSelectedId(created.id);
        conversationId = created.id;
      }

      const started = await startConversationRun(conversationId, {
        message: text,
      });
      setComposer("");

      setConversations((prev) =>
        prev.map((item) =>
          item.id === conversationId
            ? { ...item, activeRunId: started.runId }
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
  }

  function handleComposerKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (event.key === "Enter" && !event.shiftKey) {
      event.preventDefault();
      void handleSendMessage();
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

  const runIsActive = isActiveRunStatus(activeRun?.status);

  return (
    <div className="flex min-h-[calc(100dvh-8.5rem)] w-full flex-col gap-4 lg:flex-row">
      {/* Conversations Sidebar */}
      <aside className="flex w-full shrink-0 flex-col gap-3 lg:w-64">
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-sm font-semibold text-foreground">
            {t("conversations.title")}
          </h2>
          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={creatingConv}
            onClick={() => void handleNewConversation()}
          >
            {creatingConv ? (
              <Spinner size="sm" decorative />
            ) : (
              <PlusIcon className="size-4" aria-hidden />
            )}
            <span>{t("conversations.new")}</span>
          </Button>
        </div>

        <Card size="sm" className="flex flex-col">
          <CardContent className="flex max-h-56 flex-col gap-1 overflow-y-auto lg:max-h-[calc(100dvh-13rem)]">
            {loadingConversations ? (
              <div className="flex flex-col gap-2 py-1">
                <Skeleton className="h-9 w-full rounded-lg" />
                <Skeleton className="h-9 w-full rounded-lg" />
                <Skeleton className="h-9 w-full rounded-lg" />
              </div>
            ) : conversationsError ? (
              <Alert variant="destructive">
                <AlertTriangleIcon className="size-4" aria-hidden />
                <AlertDescription>
                  <div className="flex flex-col items-start gap-2">
                    <span>{conversationsError}</span>
                    <Button
                      type="button"
                      variant="outline"
                      size="xs"
                      onClick={() => void loadConversationsList()}
                    >
                      {t("common.retry")}
                    </Button>
                  </div>
                </AlertDescription>
              </Alert>
            ) : conversations.length === 0 ? (
              <p className="py-4 text-center text-xs text-muted-foreground">
                {t("conversations.empty")}
              </p>
            ) : (
              conversations.map((conv) => {
                const isSelected = conv.id === selectedId;
                return (
                  <div
                    key={conv.id}
                    className="flex min-w-0 items-center gap-1"
                  >
                    <Button
                      type="button"
                      size="sm"
                      variant={isSelected ? "secondary" : "ghost"}
                      className="min-w-0 flex-1 justify-start"
                      onClick={() => setSelectedId(conv.id)}
                    >
                      <ChatBubbleLeftIcon
                        className="size-4 shrink-0"
                        aria-hidden
                      />
                      <span className="truncate">{conv.title}</span>
                    </Button>
                    <Button
                      type="button"
                      size="icon-sm"
                      variant="ghost"
                      disabled={deletingConvId === conv.id}
                      aria-label={t("conversations.delete")}
                      onClick={() => void handleDeleteConversation(conv.id)}
                    >
                      {deletingConvId === conv.id ? (
                        <Spinner size="sm" decorative />
                      ) : (
                        <TrashIcon className="size-3.5" aria-hidden />
                      )}
                    </Button>
                  </div>
                );
              })
            )}
          </CardContent>
        </Card>
      </aside>

      {/* Main Chat Column */}
      <section className="flex min-w-0 flex-1 flex-col gap-3">
        {/* Toolbar */}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <BoltIcon className="size-4 text-primary" aria-hidden />
            <h2 className="text-sm font-semibold text-foreground">
              {t("title")}
            </h2>
            {activeRun ? (
              <Badge variant={getRunStatusBadgeVariant(activeRun.status)}>
                {t(`run.statuses.${activeRun.status}`)}
              </Badge>
            ) : null}
            {streamState === "streaming" || streamState === "reconnecting" ? (
              <Badge variant="outline">{t(`stream.${streamState}`)}</Badge>
            ) : null}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {runIsActive ? (
              <Button
                type="button"
                variant="destructive"
                size="sm"
                disabled={cancellingRun}
                onClick={() => void handleCancelRun()}
              >
                {cancellingRun ? (
                  <Spinner size="sm" decorative />
                ) : (
                  <XMarkIcon className="size-4" aria-hidden />
                )}
                <span>
                  {cancellingRun ? t("run.cancelling") : t("run.cancel")}
                </span>
              </Button>
            ) : null}

            <Button
              type="button"
              variant={browserOpen ? "secondary" : "outline"}
              size="sm"
              onClick={() => setBrowserOpen((prev) => !prev)}
            >
              <ComputerDesktopIcon className="size-4" aria-hidden />
              <span>
                {browserOpen ? t("browser.hidePanel") : t("browser.showPanel")}
              </span>
              {browserSession && browserSession.status !== "closed" ? (
                <Badge variant="success">{t("browser.activeBadge")}</Badge>
              ) : null}
            </Button>
          </div>
        </div>

        <div className="flex min-w-0 flex-1 flex-col gap-4 xl:flex-row">
          {/* Chat Thread */}
          <Card className="flex min-w-0 flex-1 flex-col">
            <CardContent className="flex min-h-[20rem] flex-1 flex-col gap-3 overflow-y-auto xl:max-h-[calc(100dvh-16rem)]">
              {actionError ? (
                <Alert variant="destructive">
                  <AlertTriangleIcon className="size-4" aria-hidden />
                  <AlertTitle>{t("errors.title")}</AlertTitle>
                  <AlertDescription>{actionError}</AlertDescription>
                </Alert>
              ) : null}

              {streamError ? (
                <Alert variant="destructive">
                  <AlertTriangleIcon className="size-4" aria-hidden />
                  <AlertTitle>{t("errors.streamTitle")}</AlertTitle>
                  <AlertDescription>{streamError}</AlertDescription>
                </Alert>
              ) : null}

              {loadingMessages ? (
                <div className="flex flex-col gap-3 py-4">
                  <Skeleton className="h-14 w-3/4 rounded-xl" />
                  <Skeleton className="ms-auto h-12 w-2/3 rounded-xl" />
                  <Skeleton className="h-20 w-4/5 rounded-xl" />
                </div>
              ) : messagesError ? (
                <Alert variant="destructive">
                  <AlertTriangleIcon className="size-4" aria-hidden />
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
                </Alert>
              ) : messages.length === 0 &&
                !streamingText &&
                pendingInterrupts.length === 0 ? (
                <div className="my-auto py-8">
                  <EmptyState
                    icon={<ChatBubbleLeftIcon className="size-6" aria-hidden />}
                    title={t("emptyTitle")}
                    description={t("emptyDescription")}
                  />
                </div>
              ) : (
                <div className="flex flex-col gap-3">
                  {messages.map((message) => {
                    const isUser = message.role === "user";
                    const text = extractMessageText(message);
                    const toolParts = message.content.filter(
                      (
                        part,
                      ): part is {
                        type: "tool_activity";
                        toolExecutionId: string;
                        toolName: string;
                        status: string;
                      } => part.type === "tool_activity",
                    );
                    const browserParts = message.content.filter(
                      (
                        part,
                      ): part is {
                        type: "browser_ref";
                        sessionId: string;
                        url?: string;
                      } => part.type === "browser_ref",
                    );

                    return (
                      <div
                        key={message.id}
                        className={`flex flex-col gap-1.5 ${
                          isUser ? "items-end" : "items-start"
                        }`}
                      >
                        <div
                          className={`max-w-[90%] rounded-xl px-3.5 py-2.5 text-sm leading-relaxed whitespace-pre-wrap ${
                            isUser
                              ? "bg-primary text-primary-foreground"
                              : "border border-border bg-muted/40 text-foreground"
                          }`}
                        >
                          {text ||
                            (toolParts.length > 0 ? t("run.toolStep") : "")}
                        </div>

                        {toolParts.length > 0 ? (
                          <div className="flex flex-wrap gap-1.5">
                            {toolParts.map((tool) => (
                              <Badge
                                key={tool.toolExecutionId}
                                variant={
                                  tool.status === "failed"
                                    ? "destructive"
                                    : tool.status === "completed"
                                      ? "success"
                                      : "secondary"
                                }
                              >
                                {tool.toolName} · {tool.status}
                              </Badge>
                            ))}
                          </div>
                        ) : null}

                        {browserParts.length > 0 ? (
                          <div className="flex flex-wrap gap-1.5">
                            {browserParts.map((ref) => (
                              <Button
                                key={ref.sessionId}
                                type="button"
                                variant="outline"
                                size="xs"
                                onClick={() => {
                                  setBrowserOpen(true);
                                  void syncBrowserSession(ref.sessionId);
                                }}
                              >
                                <ComputerDesktopIcon
                                  className="size-3.5"
                                  aria-hidden
                                />
                                <span>{t("browser.openLinked")}</span>
                              </Button>
                            ))}
                          </div>
                        ) : null}
                      </div>
                    );
                  })}

                  {/* Live tool call badges */}
                  {runIsActive && liveTools.length > 0 ? (
                    <div className="flex flex-wrap items-center gap-1.5">
                      {liveTools.map((tool) => (
                        <Badge
                          key={tool.id}
                          variant={
                            tool.status === "failed"
                              ? "destructive"
                              : tool.status === "completed"
                                ? "success"
                                : "secondary"
                          }
                        >
                          {tool.name} · {t(`run.toolStatuses.${tool.status}`)}
                        </Badge>
                      ))}
                    </div>
                  ) : null}

                  {/* Live streaming assistant text delta */}
                  {streamingText ? (
                    <div className="flex flex-col items-start gap-1">
                      <div className="max-w-[90%] rounded-xl border border-border bg-muted/40 px-3.5 py-2.5 text-sm leading-relaxed whitespace-pre-wrap text-foreground">
                        {streamingText}
                      </div>
                    </div>
                  ) : runIsActive && pendingInterrupts.length === 0 ? (
                    <div className="flex items-center gap-2 text-xs text-muted-foreground">
                      <Spinner size="sm" decorative />
                      <span>{t("run.thinking")}</span>
                    </div>
                  ) : null}

                  {/* Pending Interrupts */}
                  {pendingInterrupts.map((interrupt) => (
                    <InterruptCard
                      key={interrupt.id}
                      interrupt={interrupt}
                      onUpdated={handleInterruptUpdated}
                      onOpenBrowser={() => setBrowserOpen(true)}
                    />
                  ))}

                  {/* Recently resolved interrupts (non-secret summaries only) */}
                  {recentResolvedInterrupts.map((interrupt) => (
                    <InterruptCard
                      key={interrupt.id}
                      interrupt={interrupt}
                      onUpdated={handleInterruptUpdated}
                    />
                  ))}

                  {/* Created Sources & Output Pages */}
                  {createdOutputs.length > 0 ? (
                    <div className="flex flex-wrap gap-2">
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

                  <div ref={messagesEndRef} />
                </div>
              )}
            </CardContent>

            {/* Composer */}
            <div className="border-t border-border p-3">
              {pendingInterrupts.length > 0 ? (
                <Alert variant="warning" className="mb-2">
                  <InformationCircleIcon className="size-4" aria-hidden />
                  <AlertDescription>
                    {t("interrupts.pendingBanner")}
                  </AlertDescription>
                </Alert>
              ) : null}

              <form
                onSubmit={(event) => void handleSendMessage(event)}
                className="flex flex-col gap-2 sm:flex-row sm:items-end"
              >
                <Textarea
                  value={composer}
                  rows={2}
                  disabled={sending || runIsActive}
                  placeholder={t("composerPlaceholder")}
                  aria-label={t("composerPlaceholder")}
                  className="min-w-0 flex-1"
                  onKeyDown={handleComposerKeyDown}
                  onChange={(event) => setComposer(event.target.value)}
                />
                <Button
                  type="submit"
                  disabled={!composer.trim() || sending || runIsActive}
                  className="w-full sm:w-auto"
                >
                  {sending ? (
                    <>
                      <Spinner size="sm" decorative />
                      <span>{t("sending")}</span>
                    </>
                  ) : (
                    <span>{t("send")}</span>
                  )}
                </Button>
              </form>
              <p className="mt-2 text-xs text-muted-foreground">
                {t("secretSafetyNote")}
              </p>
            </div>
          </Card>

          {/* Toggleable Live Browser Viewer Panel */}
          {browserOpen ? (
            <div className="w-full shrink-0 xl:w-[460px]">
              {selectedId ? (
                <LiveBrowserViewer
                  conversationId={selectedId}
                  session={browserSession}
                  onSessionChange={setBrowserSession}
                />
              ) : (
                <Card size="sm">
                  <CardContent>
                    <EmptyState
                      icon={
                        <ComputerDesktopIcon className="size-6" aria-hidden />
                      }
                      title={t("browser.noConversationTitle")}
                      description={t("browser.noConversationDescription")}
                      action={
                        <Button
                          type="button"
                          size="sm"
                          onClick={() => void handleNewConversation()}
                        >
                          <PlusIcon className="size-4" aria-hidden />
                          <span>{t("conversations.new")}</span>
                        </Button>
                      }
                    />
                  </CardContent>
                </Card>
              )}
            </div>
          ) : null}
        </div>
      </section>
    </div>
  );
}
