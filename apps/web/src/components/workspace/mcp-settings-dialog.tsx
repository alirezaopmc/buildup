"use client";

import type { McpConnection, McpServer } from "@buildup/shared";
import {
  Alert,
  AlertDescription,
  AlertTitle,
  Badge,
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  EmptyState,
  Field,
  Input,
  Spinner,
  toast,
} from "@manovaspace/ui";
import {
  AlertTriangleIcon,
  GlobeAltIcon,
  PlusIcon,
  TrashIcon,
} from "@manovaspace/ui/icons";
import { useTranslations } from "next-intl";
import { type FormEvent, useCallback, useEffect, useState } from "react";

import { apiClient } from "@/lib/api-client";

export interface McpSettingsDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

function connectionBadgeVariant(
  status: McpConnection["status"] | undefined,
): "success" | "destructive" | "secondary" {
  if (status === "connected") return "success";
  if (status === "error") return "destructive";
  return "secondary";
}

export function McpSettingsDialog({
  open,
  onOpenChange,
}: McpSettingsDialogProps) {
  const t = useTranslations("mcpSettings");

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
  const [tokenInputs, setTokenInputs] = useState<Record<string, string>>({});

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

  async function handleConnect(serverId: string) {
    if (busyServerId) return;
    setBusyServerId(serverId);
    setActionError(null);
    try {
      const rawToken = tokenInputs[serverId]?.trim();
      const conn = await apiClient.connectMcpServer(
        serverId,
        rawToken ? { authToken: rawToken } : {},
      );
      setConnections((prev) => {
        const rest = prev.filter((item) => item.serverId !== serverId);
        return [conn, ...rest];
      });
      setTokenInputs((prev) => {
        const next = { ...prev };
        delete next[serverId];
        return next;
      });
      toast({ title: t("connectedToast") });
    } catch (err) {
      setActionError(err instanceof Error ? err.message : t("connectError"));
    } finally {
      setBusyServerId(null);
    }
  }

  async function handleDisconnect(serverId: string) {
    if (busyServerId) return;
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
    if (busyServerId) return;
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
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-xl">
        <DialogHeader>
          <div className="flex flex-wrap items-center justify-between gap-2 pe-6">
            <DialogTitle>{t("title")}</DialogTitle>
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
          </div>
          <DialogDescription>{t("description")}</DialogDescription>
        </DialogHeader>

        <div className="flex max-h-[70dvh] flex-col gap-3 overflow-y-auto px-0.5 py-1">
          {actionError ? (
            <Alert variant="destructive">
              <AlertTriangleIcon className="size-4" aria-hidden />
              <AlertTitle>{t("errorTitle")}</AlertTitle>
              <AlertDescription>{actionError}</AlertDescription>
            </Alert>
          ) : null}

          {showAddForm ? (
            <form
              onSubmit={(event) => void handleAddServer(event)}
              className="flex flex-col gap-3 rounded-xl border border-border bg-muted/25 p-3"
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
                    placeholder="my-mcp-server"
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
                  placeholder="https://mcp.example.com/mcp"
                  onChange={(event) => setUrl(event.target.value)}
                />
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
                  placeholder="search_docs, list_items"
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
              <AlertTriangleIcon className="size-4" aria-hidden />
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

                return (
                  <div
                    key={server.id}
                    className="flex flex-col gap-2.5 rounded-xl border border-border bg-card p-3"
                  >
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="truncate text-sm font-medium text-foreground">
                            {server.name}
                          </span>
                          <Badge variant="outline">{server.scope}</Badge>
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
                          disabled={isBusy}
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
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="text-xs text-muted-foreground">
                          {t("toolsCount", {
                            count: conn.discoveredTools.length,
                          })}
                        </span>
                        {conn.discoveredTools.slice(0, 6).map((tool) => (
                          <Badge key={tool.name} variant="outline">
                            {tool.name}
                          </Badge>
                        ))}
                      </div>
                    ) : null}

                    <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
                      {!isConnected ? (
                        <>
                          <Input
                            type="password"
                            dir="ltr"
                            value={tokenInputs[server.id] ?? ""}
                            disabled={isBusy}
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
                            size="sm"
                            disabled={isBusy}
                            onClick={() => void handleConnect(server.id)}
                          >
                            {isBusy ? (
                              <Spinner size="sm" decorative />
                            ) : (
                              <span>{t("connect")}</span>
                            )}
                          </Button>
                        </>
                      ) : (
                        <div className="flex items-center justify-between gap-2 sm:w-full">
                          <span className="text-xs text-muted-foreground">
                            {conn?.tokenHint
                              ? t("tokenHint", { hint: conn.tokenHint })
                              : t("noCredentialHint")}
                          </span>
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            disabled={isBusy}
                            onClick={() => void handleDisconnect(server.id)}
                          >
                            {isBusy ? (
                              <Spinner size="sm" decorative />
                            ) : (
                              <span>{t("disconnect")}</span>
                            )}
                          </Button>
                        </div>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
