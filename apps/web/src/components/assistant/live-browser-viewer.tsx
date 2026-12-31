"use client";

import type {
  BrowserSession,
  ViewerClientMessage,
  ViewerServerMessage,
} from "@buildup/shared";
import {
  Alert,
  AlertDescription,
  AlertTitle,
  Badge,
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  EmptyState,
  Field,
  Input,
  Spinner,
} from "@manovaspace/ui";
import {
  AlertTriangleIcon,
  ArrowsRightLeftIcon,
  ComputerDesktopIcon,
  GlobeAltIcon,
  InformationCircleIcon,
  UserIcon,
  XMarkIcon,
} from "@manovaspace/ui/icons";
import { useTranslations } from "next-intl";
import {
  type FormEvent,
  type MouseEvent,
  useCallback,
  useEffect,
  useRef,
  useState,
} from "react";

import {
  acquireBrowserControl,
  closeBrowserSession,
  createBrowserSession,
  getBrowserViewerTicket,
  releaseBrowserControl,
} from "@/lib/api-client";

export interface LiveBrowserViewerProps {
  conversationId: string;
  session: BrowserSession | null;
  onSessionChange: (session: BrowserSession | null) => void;
}

type WsConnectionState =
  "idle" | "connecting" | "connected" | "disconnected" | "error";

interface LiveFrameState {
  mimeType: string;
  data: string;
  width?: number;
  height?: number;
  timestamp: string;
}

function isValidStartUrl(raw: string): boolean {
  if (!raw.trim()) return true;
  try {
    const parsed = new URL(raw.trim());
    return parsed.protocol === "http:" || parsed.protocol === "https:";
  } catch {
    return false;
  }
}

export function LiveBrowserViewer({
  conversationId,
  session,
  onSessionChange,
}: LiveBrowserViewerProps) {
  const t = useTranslations("assistant.browser");

  const [startUrl, setStartUrl] = useState("");
  const [creating, setCreating] = useState(false);
  const [transferring, setTransferring] = useState(false);
  const [closing, setClosing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [reinspectionNotice, setReinspectionNotice] = useState(false);

  const [wsState, setWsState] = useState<WsConnectionState>("idle");
  const [wsError, setWsError] = useState<string | null>(null);
  const [reconnectNonce, setReconnectNonce] = useState(0);

  const [frame, setFrame] = useState<LiveFrameState | null>(null);
  const [liveUrl, setLiveUrl] = useState<string | null>(
    session?.currentUrl ?? null,
  );
  const [liveTitle, setLiveTitle] = useState<string | null>(
    session?.pageTitle ?? null,
  );
  const [controlOwner, setControlOwner] = useState<
    BrowserSession["controlOwner"]
  >(session?.controlOwner ?? "none");
  const [leaseVersion, setLeaseVersion] = useState<number>(
    session?.leaseVersion ?? 1,
  );

  const [typeText, setTypeText] = useState("");

  const wsRef = useRef<WebSocket | null>(null);
  const imgRef = useRef<HTMLImageElement | null>(null);
  const sessionRef = useRef<BrowserSession | null>(session);

  useEffect(() => {
    sessionRef.current = session;
    if (session) {
      setControlOwner(session.controlOwner);
      setLeaseVersion(session.leaseVersion);
      if (session.currentUrl !== undefined) {
        setLiveUrl(session.currentUrl);
      }
      if (session.pageTitle !== undefined) {
        setLiveTitle(session.pageTitle);
      }
    } else {
      setFrame(null);
      setLiveUrl(null);
      setLiveTitle(null);
      setControlOwner("none");
      setLeaseVersion(1);
      setReinspectionNotice(false);
    }
  }, [session]);

  const sendViewerMessage = useCallback(
    (message: ViewerClientMessage): boolean => {
      const socket = wsRef.current;
      if (!socket || socket.readyState !== WebSocket.OPEN) {
        return false;
      }
      socket.send(JSON.stringify(message));
      return true;
    },
    [],
  );

  const isActiveSession = Boolean(session && session.status !== "closed");
  const activeSessionId = isActiveSession ? (session?.id ?? null) : null;
  const connectKey = activeSessionId
    ? `${activeSessionId}:${reconnectNonce}`
    : null;

  // Connect ticket-authenticated WebSocket for the active session.
  // Cleanup ONLY closes the WebSocket — never auto-closes the browser session.
  useEffect(() => {
    if (!connectKey || !activeSessionId) {
      setWsState("idle");
      setWsError(null);
      return;
    }

    let cancelled = false;
    let socket: WebSocket | null = null;
    setWsState("connecting");
    setWsError(null);

    void (async () => {
      try {
        const ticket = await getBrowserViewerTicket(activeSessionId);
        if (cancelled) return;

        setControlOwner(ticket.controlOwner);
        setLeaseVersion(ticket.leaseVersion);

        const separator = ticket.gatewayWsUrl.includes("?") ? "&" : "?";
        const wsUrl = `${ticket.gatewayWsUrl}${separator}sessionId=${encodeURIComponent(ticket.sessionId)}&ticket=${encodeURIComponent(ticket.ticket)}`;

        socket = new WebSocket(wsUrl);
        wsRef.current = socket;

        socket.onopen = () => {
          if (cancelled) {
            socket?.close();
            return;
          }
          setWsState("connected");
          setWsError(null);
          const req: ViewerClientMessage = { type: "request_frame" };
          socket?.send(JSON.stringify(req));
        };

        socket.onmessage = (event) => {
          if (cancelled || typeof event.data !== "string") return;
          let parsed: ViewerServerMessage;
          try {
            parsed = JSON.parse(event.data) as ViewerServerMessage;
          } catch {
            return;
          }

          switch (parsed.type) {
            case "connected":
              setWsState("connected");
              setControlOwner(parsed.controlOwner);
              setLeaseVersion(parsed.leaseVersion);
              setLiveUrl(parsed.currentUrl);
              setLiveTitle(parsed.pageTitle);
              break;
            case "frame":
              setFrame({
                mimeType: parsed.mimeType,
                data: parsed.data,
                width: parsed.width,
                height: parsed.height,
                timestamp: parsed.timestamp,
              });
              setLiveUrl(parsed.currentUrl);
              setLiveTitle(parsed.pageTitle);
              setControlOwner(parsed.controlOwner);
              setLeaseVersion(parsed.leaseVersion);
              break;
            case "lease_updated":
              setControlOwner(parsed.controlOwner);
              setLeaseVersion(parsed.leaseVersion);
              if (
                sessionRef.current &&
                sessionRef.current.id === parsed.sessionId
              ) {
                onSessionChange({
                  ...sessionRef.current,
                  controlOwner: parsed.controlOwner,
                  leaseVersion: parsed.leaseVersion,
                });
              }
              break;
            case "input_ack":
              if (!parsed.ok && parsed.error) {
                setWsError(parsed.error);
              }
              break;
            case "error":
              setWsError(parsed.message);
              break;
            case "pong":
              break;
          }
        };

        socket.onerror = () => {
          if (cancelled) return;
          setWsState("error");
          setWsError(t("wsError"));
        };

        socket.onclose = () => {
          if (wsRef.current === socket) {
            wsRef.current = null;
          }
          if (cancelled) return;
          setWsState((prev) => (prev === "error" ? "error" : "disconnected"));
        };
      } catch (err) {
        if (cancelled) return;
        setWsState("error");
        setWsError(err instanceof Error ? err.message : t("ticketError"));
      }
    })();

    return () => {
      cancelled = true;
      if (
        socket &&
        (socket.readyState === WebSocket.OPEN ||
          socket.readyState === WebSocket.CONNECTING)
      ) {
        socket.close();
      }
      if (wsRef.current === socket) {
        wsRef.current = null;
      }
    };
  }, [connectKey, activeSessionId, onSessionChange, t]);

  async function handleOpenSession(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (creating || !conversationId) return;

    const trimmed = startUrl.trim();
    if (!isValidStartUrl(trimmed)) {
      setError(t("invalidUrl"));
      return;
    }

    setCreating(true);
    setError(null);
    setReinspectionNotice(false);
    try {
      const created = await createBrowserSession(conversationId, {
        initialUrl: trimmed || undefined,
        controlOwner: "agent",
      });
      setStartUrl("");
      onSessionChange(created);
    } catch (err) {
      setError(err instanceof Error ? err.message : t("createError"));
    } finally {
      setCreating(false);
    }
  }

  async function handleTakeControl() {
    if (!session || transferring || closing) return;
    setTransferring(true);
    setError(null);
    setReinspectionNotice(false);
    try {
      const res = await acquireBrowserControl(session.id);
      setControlOwner(res.controlOwner);
      setLeaseVersion(res.leaseVersion);
      if (res.currentUrl !== undefined) setLiveUrl(res.currentUrl);
      if (res.pageTitle !== undefined) setLiveTitle(res.pageTitle);
      onSessionChange({
        ...session,
        controlOwner: res.controlOwner,
        leaseVersion: res.leaseVersion,
        status: res.status,
        currentUrl: res.currentUrl ?? session.currentUrl,
        pageTitle: res.pageTitle ?? session.pageTitle,
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : t("acquireError"));
    } finally {
      setTransferring(false);
    }
  }

  async function handleReturnControl() {
    if (!session || transferring || closing) return;
    setTransferring(true);
    setError(null);
    try {
      const res = await releaseBrowserControl(session.id);
      setControlOwner(res.controlOwner);
      setLeaseVersion(res.leaseVersion);
      if (res.currentUrl !== undefined) setLiveUrl(res.currentUrl);
      if (res.pageTitle !== undefined) setLiveTitle(res.pageTitle);
      setReinspectionNotice(true);
      onSessionChange({
        ...session,
        controlOwner: res.controlOwner,
        leaseVersion: res.leaseVersion,
        status: res.status,
        currentUrl: res.currentUrl ?? session.currentUrl,
        pageTitle: res.pageTitle ?? session.pageTitle,
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : t("releaseError"));
    } finally {
      setTransferring(false);
    }
  }

  async function handleCloseSession() {
    if (!session || closing) return;
    setClosing(true);
    setError(null);
    try {
      await closeBrowserSession(session.id);
      setFrame(null);
      setReinspectionNotice(false);
      onSessionChange(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : t("closeError"));
    } finally {
      setClosing(false);
    }
  }

  function handleFrameClick(event: MouseEvent<HTMLImageElement>) {
    if (controlOwner !== "user" || wsState !== "connected") return;
    const img = imgRef.current;
    if (!img) return;
    const rect = img.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;

    const targetWidth = frame?.width || img.naturalWidth || rect.width;
    const targetHeight = frame?.height || img.naturalHeight || rect.height;

    const x = Math.max(
      0,
      Math.round(((event.clientX - rect.left) / rect.width) * targetWidth),
    );
    const y = Math.max(
      0,
      Math.round(((event.clientY - rect.top) / rect.height) * targetHeight),
    );

    sendViewerMessage({
      type: "mouse_click",
      leaseVersion,
      x,
      y,
      button: "left",
    });
  }

  function handleSendText(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (controlOwner !== "user" || !typeText) return;
    const sent = sendViewerMessage({
      type: "key_type",
      leaseVersion,
      text: typeText,
    });
    if (sent) {
      setTypeText("");
    } else {
      setWsError(t("notConnected"));
    }
  }

  function handlePressEnter() {
    if (controlOwner !== "user") return;
    const sent = sendViewerMessage({
      type: "key_press",
      leaseVersion,
      key: "Enter",
    });
    if (!sent) {
      setWsError(t("notConnected"));
    }
  }

  const connectionBadgeVariant =
    wsState === "connected"
      ? "success"
      : wsState === "connecting"
        ? "warning"
        : wsState === "error"
          ? "destructive"
          : "secondary";

  const userHasControl = controlOwner === "user";

  return (
    <Card size="sm" className="flex w-full flex-col">
      <CardHeader>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex min-w-0 items-center gap-2">
            <ComputerDesktopIcon
              className="size-4 shrink-0 text-primary"
              aria-hidden
            />
            <CardTitle>{t("title")}</CardTitle>
          </div>
          {isActiveSession ? (
            <div className="flex flex-wrap items-center gap-1.5">
              <Badge variant={connectionBadgeVariant}>
                {t(`connection.${wsState}`)}
              </Badge>
              <Badge variant={userHasControl ? "warning" : "secondary"}>
                {userHasControl ? t("controlUser") : t("controlAgent")}
              </Badge>
            </div>
          ) : null}
        </div>
        <CardDescription>{t("subtitle")}</CardDescription>
      </CardHeader>

      <CardContent className="flex flex-col gap-3">
        {error ? (
          <Alert variant="destructive">
            <AlertTriangleIcon className="size-4" aria-hidden />
            <AlertTitle>{t("errorTitle")}</AlertTitle>
            <AlertDescription>{error}</AlertDescription>
          </Alert>
        ) : null}

        {!isActiveSession ? (
          <div className="flex flex-col gap-3">
            <EmptyState
              icon={<GlobeAltIcon className="size-6" aria-hidden />}
              title={t("emptyTitle")}
              description={t("emptyDescription")}
            />
            <form
              onSubmit={(event) => void handleOpenSession(event)}
              className="flex flex-col gap-2"
            >
              <Field label={t("startUrlLabel")} htmlFor="browser-start-url">
                <Input
                  id="browser-start-url"
                  type="url"
                  dir="ltr"
                  placeholder="https://example.com"
                  value={startUrl}
                  disabled={creating}
                  onChange={(event) => {
                    setStartUrl(event.target.value);
                    setError(null);
                  }}
                />
              </Field>
              <Button type="submit" className="w-full" disabled={creating}>
                {creating ? (
                  <>
                    <Spinner size="sm" decorative />
                    <span>{t("opening")}</span>
                  </>
                ) : (
                  <>
                    <GlobeAltIcon className="size-4" aria-hidden />
                    <span>{t("openSession")}</span>
                  </>
                )}
              </Button>
            </form>
          </div>
        ) : (
          <>
            {/* URL & Title Bar */}
            <div className="flex flex-col gap-1 rounded-lg border border-border bg-muted/40 px-2.5 py-2 text-xs">
              <div className="flex items-center justify-between gap-2">
                <span className="truncate font-medium text-foreground">
                  {liveTitle || t("untitledPage")}
                </span>
                <span className="shrink-0 text-muted-foreground tabular-nums">
                  {t("leaseLabel", { version: leaseVersion })}
                </span>
              </div>
              <code
                dir="ltr"
                className="truncate text-start text-muted-foreground"
              >
                {liveUrl || "about:blank"}
              </code>
            </div>

            {reinspectionNotice ? (
              <Alert variant="default">
                <InformationCircleIcon className="size-4" aria-hidden />
                <AlertTitle>{t("reinspectionTitle")}</AlertTitle>
                <AlertDescription>
                  {t("reinspectionDescription")}
                </AlertDescription>
              </Alert>
            ) : null}

            {wsError ? (
              <Alert variant="destructive">
                <AlertTriangleIcon className="size-4" aria-hidden />
                <AlertTitle>{t("connectionErrorTitle")}</AlertTitle>
                <AlertDescription>{wsError}</AlertDescription>
              </Alert>
            ) : null}

            {/* Live Frame Surface */}
            <div className="relative overflow-hidden rounded-lg border border-border bg-muted/30">
              {frame ? (
                // biome-ignore lint/a11y/useKeyWithClickEvents: Remote browser keyboard input is provided via the dedicated text-input bar below.
                // biome-ignore lint/performance/noImgElement: Live base64 WebSocket frames cannot be optimized with next/image.
                <img
                  ref={imgRef}
                  src={`data:${frame.mimeType};base64,${frame.data}`}
                  alt={liveTitle || t("frameAlt")}
                  onClick={handleFrameClick}
                  draggable={false}
                  className={`block h-auto w-full select-none ${
                    userHasControl ? "cursor-crosshair" : "cursor-default"
                  }`}
                />
              ) : (
                <div className="flex aspect-video w-full flex-col items-center justify-center gap-2 p-6 text-center text-xs text-muted-foreground">
                  <Spinner size="md" decorative />
                  <span>
                    {wsState === "connecting"
                      ? t("connectingFrame")
                      : t("waitingFrame")}
                  </span>
                </div>
              )}
            </div>

            {/* Interactive Controls when User holds lease */}
            {userHasControl ? (
              <form
                onSubmit={handleSendText}
                className="flex flex-wrap items-center gap-2"
              >
                <Input
                  dir="ltr"
                  value={typeText}
                  placeholder={t("typePlaceholder")}
                  aria-label={t("typePlaceholder")}
                  className="min-w-0 flex-1"
                  onChange={(event) => setTypeText(event.target.value)}
                />
                <Button
                  type="submit"
                  variant="secondary"
                  size="sm"
                  disabled={!typeText || wsState !== "connected"}
                >
                  {t("sendText")}
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={wsState !== "connected"}
                  onClick={handlePressEnter}
                >
                  {t("pressEnter")}
                </Button>
              </form>
            ) : (
              <p className="text-xs text-muted-foreground">
                {t("agentControlHint")}
              </p>
            )}

            {/* Action Buttons */}
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2">
                {userHasControl ? (
                  <Button
                    type="button"
                    variant="default"
                    size="sm"
                    disabled={transferring || closing}
                    onClick={() => void handleReturnControl()}
                  >
                    {transferring ? (
                      <Spinner size="sm" decorative />
                    ) : (
                      <ArrowsRightLeftIcon className="size-4" aria-hidden />
                    )}
                    <span>{t("returnControl")}</span>
                  </Button>
                ) : (
                  <Button
                    type="button"
                    variant="default"
                    size="sm"
                    disabled={transferring || closing}
                    onClick={() => void handleTakeControl()}
                  >
                    {transferring ? (
                      <Spinner size="sm" decorative />
                    ) : (
                      <UserIcon className="size-4" aria-hidden />
                    )}
                    <span>{t("takeControl")}</span>
                  </Button>
                )}

                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={closing}
                  onClick={() => setReconnectNonce((prev) => prev + 1)}
                >
                  <ArrowsRightLeftIcon className="size-4" aria-hidden />
                  <span>{t("reconnect")}</span>
                </Button>
              </div>

              <Button
                type="button"
                variant="destructive"
                size="sm"
                disabled={closing}
                onClick={() => void handleCloseSession()}
              >
                {closing ? (
                  <Spinner size="sm" decorative />
                ) : (
                  <XMarkIcon className="size-4" aria-hidden />
                )}
                <span>{closing ? t("closing") : t("closeSession")}</span>
              </Button>
            </div>

            <p className="text-xs text-muted-foreground">
              {t("disconnectNotice")}
            </p>
          </>
        )}
      </CardContent>
    </Card>
  );
}
