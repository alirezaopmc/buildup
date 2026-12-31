"use client";

import type { McpConnection, McpServer } from "@buildup/shared";
import {
  Alert,
  AlertDescription,
  AlertTitle,
  Badge,
  Button,
  EmptyState,
  Field,
  Input,
  Spinner,
  toast,
} from "@manovaspace/ui";
import { ResponsiveSheet } from "@manovaspace/ui/experimental";
import {
  AlertTriangleIcon,
  GlobeAltIcon,
  LockIcon,
  PlusIcon,
  TrashIcon,
} from "@manovaspace/ui/icons";
import { useLocale, useTranslations } from "next-intl";
import { type FormEvent, useCallback, useEffect, useState } from "react";

import { apiClient } from "@/lib/api-client";

export interface McpSettingsDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  initialServerUrl?: string | null;
}

function connectionBadgeVariant(
  status: McpConnection["status"] | undefined,
): "success" | "danger" | "neutral" {
  if (status === "connected") return "success";
  if (status === "error") return "danger";
  return "neutral";
}

function deriveMcpDefaultsFromUrl(rawUrl: string): {
  name: string;
  slug: string;
} {
  try {
    const parsed = new URL(rawUrl);
    const hostParts = parsed.hostname.split(".").filter(Boolean);
    const meaningful =
      hostParts.find((part) => !["mcp", "api", "www"].includes(part)) ??
      hostParts[0] ??
      "mcp-server";
    const slug = `${meaningful}-mcp`
      .toLowerCase()
      .replace(/[^a-z0-9_-]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 60);
    const displayBase =
      meaningful.charAt(0).toUpperCase() + meaningful.slice(1);
    return {
      name: `${displayBase} MCP`,
      slug: slug.length >= 2 ? slug : "custom-mcp",
    };
  } catch {
    return { name: "", slug: "" };
  }
}

export function McpSettingsDialog({
  open,
  onOpenChange,
  initialServerUrl,
}: McpSettingsDialogProps) {
  const locale = useLocale() === "en" ? "en" : "fa";
  const t = useTranslations("mcpSettings");
  const tCommon = useTranslations("common");

  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [servers, setServers] = useState<McpServer[]>([]);
  const [connections, setConnections] = useState<McpConnection[]>([]);

  const [showAddForm, setShowAddForm] = useState(false);
  const [name, setName] = useState("");
  const [slug, setSlug] = useState("");
  const [url, setUrl] = useState("");
  const [allowedToolsRaw, setAllowedToolsRaw] = useState("");
  const [creating, setCreating] = useState(false);

  const [busyServerId, setBusyServerId] = useState<string | null>(null);
  const [oauthServerId, setOauthServerId] = useState<string | null>(null);
  const [tokenInputs, setTokenInputs] = useState<Record<string, string>>({});
  const [expandedToolsByServer, setExpandedToolsByServer] = useState<
    Record<string, boolean>
  >({});

  const loadAll = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    setActionError(null);
    try {
      const [serverList, connList] = await Promise.all([
        apiClient.listMcpServers(),
        apiClient.listMcpConnections(),
      ]);
      setServers(serverList);
      setConnections(connList);
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : t("loadError"));
    } finally {
      setLoading(false);
    }
  }, [t]);

  useEffect(() => {
    if (!open) {
      setTokenInputs({});
      return;
    }
    void loadAll();
  }, [open, loadAll]);

  useEffect(() => {
    if (!open || !initialServerUrl?.trim()) return;
    const trimmed = initialServerUrl.trim();
    const defaults = deriveMcpDefaultsFromUrl(trimmed);
    setShowAddForm(true);
    setUrl(trimmed);
    setName((prev) => prev || defaults.name);
    setSlug((prev) => prev || defaults.slug);
  }, [open, initialServerUrl]);

  async function handleAddServer(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (creating) return;

    const trimmedName = name.trim();
    const trimmedSlug = slug.trim().toLowerCase();
    const trimmedUrl = url.trim();
    if (!trimmedName || !trimmedSlug || !trimmedUrl) {
      setActionError(t("requiredFieldsError"));
      return;
    }

    const allowedTools = allowedToolsRaw
      .split(",")
      .map((item) => item.trim())
      .filter(Boolean);

    setCreating(true);
    setActionError(null);
    try {
      const created = await apiClient.createMcpServer({
        name: trimmedName,
        slug: trimmedSlug,
        url: trimmedUrl,
        transport: "streamable_http",
        scope: "user",
        ...(allowedTools.length > 0 ? { allowedTools } : {}),
      });
      setServers((prev) => [created, ...prev]);
      setName("");
      setSlug("");
      setUrl("");
      setAllowedToolsRaw("");
      setShowAddForm(false);
      toast({ title: t("createdToast") });
    } catch (err) {
      setActionError(err instanceof Error ? err.message : t("createError"));
    } finally {
      setCreating(false);
    }
  }

  async function handleConnect(serverId: string, isRefresh = false) {
    if (busyServerId || oauthServerId) return;
    setBusyServerId(serverId);
    setActionError(null);
    try {
      const rawToken = isRefresh ? undefined : tokenInputs[serverId]?.trim();
      const conn = await apiClient.connectMcpServer(
        serverId,
        rawToken ? { authToken: rawToken } : {},
      );
      setConnections((prev) => {
        const rest = prev.filter((item) => item.serverId !== serverId);
        return [conn, ...rest];
      });
      if (!isRefresh) {
        setTokenInputs((prev) => {
          const next = { ...prev };
          delete next[serverId];
          return next;
        });
      }
      toast({ title: isRefresh ? t("refreshedToast") : t("connectedToast") });
    } catch (err) {
      const msg = err instanceof Error ? err.message : t("connectError");
      setActionError(msg);
      await loadAll().catch(() => undefined);
    } finally {
      setBusyServerId(null);
    }
  }

  async function handleStartOAuth(serverId: string) {
    if (busyServerId || oauthServerId) return;
    setOauthServerId(serverId);
    setActionError(null);
    try {
      const res = await apiClient.startMcpOAuth(serverId, { locale });
      window.location.assign(res.authorizationUrl);
    } catch (err) {
      setOauthServerId(null);
      setActionError(err instanceof Error ? err.message : t("oauthStartError"));
    }
  }

  async function handleDisconnect(serverId: string) {
    if (busyServerId || oauthServerId) return;
    setBusyServerId(serverId);
    setActionError(null);
    try {
      const conn = await apiClient.disconnectMcpServer(serverId);
      setConnections((prev) => {
        const rest = prev.filter((item) => item.serverId !== serverId);
        return [conn, ...rest];
      });
      toast({ title: t("disconnectedToast") });
    } catch (err) {
      setActionError(err instanceof Error ? err.message : t("disconnectError"));
    } finally {
      setBusyServerId(null);
    }
  }

  async function handleDelete(serverId: string) {
    if (busyServerId || oauthServerId) return;
    setBusyServerId(serverId);
    setActionError(null);
    try {
      await apiClient.deleteMcpServer(serverId);
      setServers((prev) => prev.filter((item) => item.id !== serverId));
      setConnections((prev) =>
        prev.filter((item) => item.serverId !== serverId),
      );
      toast({ title: t("deletedToast") });
    } catch (err) {
      setActionError(err instanceof Error ? err.message : t("deleteError"));
    } finally {
      setBusyServerId(null);
    }
  }

  return (
    <ResponsiveSheet
      open={open}
      onOpenChange={onOpenChange}
      presentation="modal"
      title={t("title")}
      description={t("description")}
      closeLabel={tCommon("close")}
      className="sm:max-w-xl"
      headerActions={
        <Button
          type="button"
          size="sm"
          variant={showAddForm ? "secondary" : "outline"}
          onClick={() => {
            setShowAddForm((prev) => !prev);
            setActionError(null);
          }}
        >
          <PlusIcon className="size-3.5" aria-hidden />
          <span>{showAddForm ? t("cancel") : t("addServer")}</span>
        </Button>
      }
    >
      <div className="flex flex-col gap-3">
        {actionError ? (
          <Alert variant="destructive">
            <div className="flex items-start gap-2.5">
              <AlertTriangleIcon
                className="mt-0.5 size-4 shrink-0"
                aria-hidden
              />
              <div className="min-w-0 flex-1">
                <AlertTitle>{t("errorTitle")}</AlertTitle>
                <AlertDescription>{actionError}</AlertDescription>
              </div>
            </div>
          </Alert>
        ) : null}

        {showAddForm ? (
          <form
            onSubmit={(event) => void handleAddServer(event)}
            className="flex flex-col gap-3 rounded-xl border border-border/70 bg-muted/30 p-3"
          >
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <Field label={t("nameLabel")} htmlFor="mcp-server-name">
                <Input
                  id="mcp-server-name"
                  value={name}
                  disabled={creating}
                  placeholder={t("namePlaceholder")}
                  onChange={(event) => setName(event.target.value)}
                />
              </Field>
              <Field label={t("slugLabel")} htmlFor="mcp-server-slug">
                <Input
                  id="mcp-server-slug"
                  dir="ltr"
                  value={slug}
                  disabled={creating}
                  placeholder="falak-mcp"
                  onChange={(event) => setSlug(event.target.value)}
                />
              </Field>
            </div>
            <Field label={t("urlLabel")} htmlFor="mcp-server-url">
              <Input
                id="mcp-server-url"
                type="url"
                dir="ltr"
                value={url}
                disabled={creating}
                placeholder="https://mcp.falak.demo.manova.space/mcp"
                onChange={(event) => setUrl(event.target.value)}
              />
              <p className="mt-1 text-xs text-muted-foreground">
                {t("urlHint")}
              </p>
            </Field>
            <Field
              label={t("allowedToolsLabel")}
              htmlFor="mcp-server-allowed-tools"
            >
              <Input
                id="mcp-server-allowed-tools"
                dir="ltr"
                value={allowedToolsRaw}
                disabled={creating}
                placeholder="sales_day_closes, cash_position"
                onChange={(event) => setAllowedToolsRaw(event.target.value)}
              />
            </Field>
            <div className="flex justify-end gap-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={creating}
                onClick={() => setShowAddForm(false)}
              >
                {t("cancel")}
              </Button>
              <Button type="submit" size="sm" disabled={creating}>
                {creating ? (
                  <>
                    <Spinner size="sm" decorative />
                    <span>{t("saving")}</span>
                  </>
                ) : (
                  <span>{t("save")}</span>
                )}
              </Button>
            </div>
          </form>
        ) : null}

        {loading ? (
          <div className="flex flex-col items-center justify-center gap-3 py-10 text-sm text-muted-foreground">
            <Spinner size="md" decorative />
            <span>{t("loading")}</span>
          </div>
        ) : loadError ? (
          <Alert variant="destructive">
            <div className="flex items-start gap-2.5">
              <AlertTriangleIcon
                className="mt-0.5 size-4 shrink-0"
                aria-hidden
              />
              <div className="min-w-0 flex-1">
                <AlertTitle>{t("errorTitle")}</AlertTitle>
                <AlertDescription>
                  <div className="flex flex-col items-start gap-2">
                    <span>{loadError}</span>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => void loadAll()}
                    >
                      {t("retry")}
                    </Button>
                  </div>
                </AlertDescription>
              </div>
            </div>
          </Alert>
        ) : servers.length === 0 ? (
          <EmptyState
            icon={<GlobeAltIcon className="size-6" aria-hidden />}
            title={t("emptyTitle")}
            description={t("emptyDescription")}
          />
        ) : (
          <div className="flex flex-col gap-2.5">
            {servers.map((server) => {
              const conn = connections.find(
                (item) => item.serverId === server.id,
              );
              const status = conn?.status ?? "disconnected";
              const isConnected = status === "connected";
              const isBusy = busyServerId === server.id;
              const isRedirectingOAuth = oauthServerId === server.id;
              const isActionLocked = isBusy || isRedirectingOAuth;
              const isOAuth = conn?.authType === "oauth";
              const needsOAuthReconnect =
                status === "error" &&
                (isOAuth ||
                  Boolean(conn?.lastError?.includes("OAUTH_REQUIRED")));
              const expandedTools = Boolean(expandedToolsByServer[server.id]);
              const visibleTools = conn
                ? expandedTools
                  ? conn.discoveredTools
                  : conn.discoveredTools.slice(0, 6)
                : [];

              return (
                <div
                  key={server.id}
                  className="flex flex-col gap-2.5 rounded-xl border border-border/70 bg-card p-3"
                >
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="truncate text-sm font-medium text-foreground">
                          {server.name}
                        </span>
                        <Badge variant="outline">{server.scope}</Badge>
                        {conn?.authType ? (
                          <Badge variant="outline">
                            {t(`authBadges.${conn.authType}`)}
                          </Badge>
                        ) : null}
                        <Badge variant={connectionBadgeVariant(status)}>
                          {t(`statuses.${status}`)}
                        </Badge>
                      </div>
                      <p
                        dir="ltr"
                        className="truncate text-start text-xs text-muted-foreground"
                      >
                        {server.slug} · {server.url}
                      </p>
                    </div>

                    {server.scope === "user" ? (
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon-sm"
                        disabled={isActionLocked}
                        aria-label={t("delete")}
                        onClick={() => void handleDelete(server.id)}
                      >
                        {isBusy ? (
                          <Spinner size="sm" decorative />
                        ) : (
                          <TrashIcon className="size-4" aria-hidden />
                        )}
                      </Button>
                    ) : null}
                  </div>

                  {conn?.lastError ? (
                    <Alert variant="destructive">
                      <AlertDescription>{conn.lastError}</AlertDescription>
                    </Alert>
                  ) : null}

                  {conn && conn.discoveredTools.length > 0 ? (
                    <div className="flex flex-col gap-1.5">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="text-xs text-muted-foreground">
                          {t("toolsCount", {
                            count: conn.discoveredTools.length,
                          })}
                        </span>
                        {visibleTools.map((tool) => (
                          <span
                            key={tool.name}
                            title={tool.description || tool.name}
                          >
                            <Badge variant="outline">{tool.name}</Badge>
                          </span>
                        ))}
                      </div>
                      {conn.discoveredTools.length > 6 ? (
                        <div>
                          <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            onClick={() =>
                              setExpandedToolsByServer((prev) => ({
                                ...prev,
                                [server.id]: !prev[server.id],
                              }))
                            }
                          >
                            {expandedTools
                              ? t("showLessTools")
                              : t("showAllTools", {
                                  count: conn.discoveredTools.length,
                                })}
                          </Button>
                        </div>
                      ) : null}
                    </div>
                  ) : null}

                  {!isConnected ? (
                    <div className="flex flex-col gap-2">
                      <div className="flex flex-wrap items-center gap-2">
                        <Button
                          type="button"
                          size="sm"
                          disabled={isActionLocked}
                          onClick={() => void handleStartOAuth(server.id)}
                        >
                          {isRedirectingOAuth ? (
                            <>
                              <Spinner size="sm" decorative />
                              <span>{t("redirectingOAuth")}</span>
                            </>
                          ) : (
                            <>
                              <LockIcon className="size-3.5" aria-hidden />
                              <span>
                                {needsOAuthReconnect
                                  ? t("reconnectOAuth")
                                  : t("signInOAuth")}
                              </span>
                            </>
                          )}
                        </Button>
                      </div>
                      <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
                        <Input
                          type="password"
                          dir="ltr"
                          value={tokenInputs[server.id] ?? ""}
                          disabled={isActionLocked}
                          placeholder={t("tokenPlaceholder")}
                          aria-label={t("tokenPlaceholder")}
                          className="min-w-0 flex-1"
                          onChange={(event) => {
                            const value = event.target.value;
                            setTokenInputs((prev) => ({
                              ...prev,
                              [server.id]: value,
                            }));
                          }}
                        />
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          disabled={isActionLocked}
                          onClick={() => void handleConnect(server.id)}
                        >
                          {isBusy ? (
                            <Spinner size="sm" decorative />
                          ) : (
                            <span>{t("connect")}</span>
                          )}
                        </Button>
                      </div>
                    </div>
                  ) : (
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-xs text-muted-foreground">
                        {isOAuth
                          ? conn?.tokenHint
                            ? t("oauthHint", { hint: conn.tokenHint })
                            : t("oauthHintNoToken")
                          : conn?.tokenHint
                            ? t("tokenHint", { hint: conn.tokenHint })
                            : t("noCredentialHint")}
                      </span>
                      <div className="flex items-center gap-2">
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          disabled={isActionLocked}
                          onClick={() => void handleConnect(server.id, true)}
                        >
                          {isBusy ? (
                            <Spinner size="sm" decorative />
                          ) : (
                            <span>{t("refreshTools")}</span>
                          )}
                        </Button>
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          disabled={isActionLocked}
                          onClick={() => void handleDisconnect(server.id)}
                        >
                          {isBusy ? (
                            <Spinner size="sm" decorative />
                          ) : (
                            <span>{t("disconnect")}</span>
                          )}
                        </Button>
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>
    </ResponsiveSheet>
  );
}
