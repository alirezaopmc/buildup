"use client";

import type { Locale, SourceManifest, SourceSummary } from "@buildup/shared";
import {
  Alert,
  AlertDescription,
  AlertTitle,
  Badge,
  Button,
  EmptyState,
  Field,
  FieldMessage,
  Input,
  Skeleton,
  Spinner,
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
  toast,
} from "@manovaspace/ui";
import {
  AlertTriangleIcon,
  ClipboardDocumentListIcon,
  GlobeAltIcon,
  HistoryIcon,
  LockIcon,
} from "@manovaspace/ui/icons";
import { useSearchParams } from "next/navigation";
import { useLocale, useTranslations } from "next-intl";
import {
  type ReactNode,
  Suspense,
  useCallback,
  useEffect,
  useRef,
  useState,
} from "react";

import { usePathname, useRouter } from "@/i18n/navigation";
import { apiClient, type SourceDocResponse } from "@/lib/api-client";
import { formatAsOf } from "@/lib/format";
import { notifySourceCheckResult } from "@/lib/source-check";

import { useWorkspace } from "./workspace-context";

export type SourceInspectorTab = "health" | "sitemap" | "capabilities" | "docs";

const SOURCE_TABS: readonly SourceInspectorTab[] = [
  "health",
  "sitemap",
  "capabilities",
  "docs",
];

export function isSourceInspectorTab(
  value: string | null | undefined,
): value is SourceInspectorTab {
  return SOURCE_TABS.includes(value as SourceInspectorTab);
}

function SourceInspectorTabSync({
  onTabChange,
  onSearchParamsChange,
}: {
  onTabChange: (tab: SourceInspectorTab) => void;
  onSearchParamsChange: (raw: string) => void;
}) {
  const searchParams = useSearchParams();
  const rawParams = searchParams.toString();
  const tabParam = searchParams.get("tab");

  useEffect(() => {
    onSearchParamsChange(rawParams);
  }, [onSearchParamsChange, rawParams]);

  useEffect(() => {
    onTabChange(isSourceInspectorTab(tabParam) ? tabParam : "health");
  }, [onTabChange, tabParam]);

  return null;
}

function getStatusTone(status: SourceSummary["status"]): {
  variant: "success" | "warning" | "danger" | "neutral";
  dotClass: string;
} {
  switch (status) {
    case "live":
      return { variant: "success", dotClass: "bg-status-success" };
    case "snapshot_fallback":
      return { variant: "warning", dotClass: "bg-status-warning" };
    case "degraded":
    case "needs_reauth":
      return { variant: "danger", dotClass: "bg-destructive" };
    default:
      return { variant: "neutral", dotClass: "bg-muted-foreground" };
  }
}

function renderInlineMarkdown(text: string): ReactNode[] {
  const nodes: ReactNode[] = [];
  const pattern = /(\*\*[^*]+\*\*|`[^`]+`)/g;
  let lastIndex = 0;
  let match: RegExpExecArray | null = pattern.exec(text);

  while (match !== null) {
    if (match.index > lastIndex) {
      nodes.push(text.slice(lastIndex, match.index));
    }
    const token = match[0];
    if (token.startsWith("**") && token.endsWith("**")) {
      nodes.push(
        <strong
          key={`b-${match.index}`}
          className="font-semibold text-foreground"
        >
          {token.slice(2, -2)}
        </strong>,
      );
    } else if (token.startsWith("`") && token.endsWith("`")) {
      nodes.push(
        <code
          key={`c-${match.index}`}
          dir="ltr"
          className="inline-block rounded bg-muted px-1 py-0.5 font-mono text-[11px] text-foreground"
        >
          {token.slice(1, -1)}
        </code>,
      );
    }
    lastIndex = match.index + token.length;
    match = pattern.exec(text);
  }

  if (lastIndex < text.length) {
    nodes.push(text.slice(lastIndex));
  }
  return nodes;
}

function MarkdownDocBody({
  content,
  topic,
}: {
  content: string;
  topic: string | null;
}) {
  const lines = content.split("\n");
  const blocks: ReactNode[] = [];
  let listItems: string[] = [];

  const flushList = (keyBase: number) => {
    if (listItems.length === 0) return;
    blocks.push(
      <ul
        key={`${topic}-ul-${keyBase}`}
        className="flex list-disc flex-col gap-1 ps-5 text-muted-foreground"
      >
        {listItems.map((item, idx) => (
          <li
            key={`${topic}-li-${keyBase}-${String(idx)}`}
            className="text-start leading-relaxed"
          >
            {renderInlineMarkdown(item)}
          </li>
        ))}
      </ul>,
    );
    listItems = [];
  };

  for (let i = 0; i < lines.length; i += 1) {
    const raw = lines[i] ?? "";
    const trimmed = raw.trim();
    if (!trimmed) {
      flushList(i);
      continue;
    }
    const bulletMatch = trimmed.match(/^[-*]\s+(.*)$/);
    if (bulletMatch?.[1]) {
      listItems.push(bulletMatch[1]);
      continue;
    }
    flushList(i);
    if (trimmed.startsWith("### ")) {
      blocks.push(
        <h5
          key={`${topic}-h3-${i}`}
          className="pt-2 text-start text-xs font-semibold text-foreground sm:text-sm"
        >
          {renderInlineMarkdown(trimmed.slice(4))}
        </h5>,
      );
    } else if (trimmed.startsWith("## ") || trimmed.startsWith("# ")) {
      blocks.push(
        <h4
          key={`${topic}-h-${i}`}
          className="pt-2 text-start text-sm font-semibold text-foreground"
        >
          {renderInlineMarkdown(trimmed.replace(/^#+\s+/, ""))}
        </h4>,
      );
    } else {
      blocks.push(
        <p
          key={`${topic}-p-${i}`}
          className="text-start leading-relaxed text-muted-foreground"
        >
          {renderInlineMarkdown(trimmed)}
        </p>,
      );
    }
  }
  flushList(lines.length);

  return (
    <div className="flex flex-col gap-2 pt-1 text-xs sm:text-sm">{blocks}</div>
  );
}

export function SourceInspectorView({
  sourceId,
  syncTabWithUrl = false,
  onTabChange,
}: {
  sourceId: string;
  syncTabWithUrl?: boolean;
  onTabChange?: (tab: SourceInspectorTab) => void;
}) {
  const locale = useLocale() as Locale;
  const t = useTranslations("sources");
  const tWs = useTranslations("workspace");
  const tCommon = useTranslations("common");
  const router = useRouter();
  const pathname = usePathname();
  const {
    checkSourceConnection,
    openAgentForSource,
    setActiveSourceId,
    updateSource,
  } = useWorkspace();

  const [activeTab, setActiveTab] = useState<SourceInspectorTab>("health");
  const searchParamsRef = useRef("");
  const handleSyncedTabChange = useCallback(
    (tab: SourceInspectorTab) => {
      setActiveTab(tab);
      onTabChange?.(tab);
    },
    [onTabChange],
  );
  const handleSearchParamsChange = useCallback((raw: string) => {
    searchParamsRef.current = raw;
  }, []);
  const [source, setSource] = useState<SourceSummary | null>(null);
  const [manifest, setManifest] = useState<SourceManifest | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [reconnecting, setReconnecting] = useState(false);

  const [editingCredentials, setEditingCredentials] = useState(false);
  const [credUsername, setCredUsername] = useState("");
  const [credPassword, setCredPassword] = useState("");
  const [showCredPassword, setShowCredPassword] = useState(false);
  const [credError, setCredError] = useState<string | null>(null);
  const [savingCredentials, setSavingCredentials] = useState(false);

  const [activeDocTopic, setActiveDocTopic] = useState<string | null>(null);
  const [docContent, setDocContent] = useState<SourceDocResponse | null>(null);
  const [docLoading, setDocLoading] = useState(false);
  const [docError, setDocError] = useState<string | null>(null);
  const [docReloadNonce, setDocReloadNonce] = useState(0);

  useEffect(() => {
    if (syncTabWithUrl) {
      setActiveSourceId(sourceId);
    }
  }, [setActiveSourceId, sourceId, syncTabWithUrl]);

  const loadAll = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [src, man] = await Promise.all([
        apiClient.getSource(sourceId),
        apiClient.getSourceManifest(sourceId),
      ]);
      setSource(src);
      setManifest(man);
      if (man.docs[0]) {
        setActiveDocTopic(man.docs[0].topic);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : t("errorTitle"));
    } finally {
      setLoading(false);
    }
  }, [sourceId, t]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  useEffect(() => {
    if (!activeDocTopic) return;
    let cancelled = false;
    setDocLoading(true);
    setDocError(null);
    void docReloadNonce;
    apiClient
      .getSourceDoc(sourceId, activeDocTopic)
      .then((doc) => {
        if (!cancelled) setDocContent(doc);
      })
      .catch((err) => {
        if (!cancelled) {
          setDocContent(null);
          setDocError(err instanceof Error ? err.message : t("errorTitle"));
        }
      })
      .finally(() => {
        if (!cancelled) setDocLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [activeDocTopic, docReloadNonce, sourceId, t]);

  async function handleSaveCredentials() {
    if (!source) return;
    const trimmedUser = credUsername.trim();
    if (!trimmedUser) {
      setCredError(t("form.usernameRequired"));
      return;
    }
    if (!credPassword) {
      setCredError(t("form.passwordRequired"));
      return;
    }
    setSavingCredentials(true);
    setCredError(null);
    const { source: updated, error: updateErr } = await updateSource(
      source.id,
      {
        credentials: {
          username: trimmedUser,
          password: credPassword,
        },
      },
    );
    setSavingCredentials(false);
    if (!updated) {
      setCredError(updateErr ?? t("credentialsUpdateError"));
      return;
    }
    setSource(updated);
    setCredUsername("");
    setCredPassword("");
    setShowCredPassword(false);
    setEditingCredentials(false);
    toast({ title: t("credentialsSavedToast") });
  }

  async function handleRemoveCredentials() {
    if (!source) return;
    setSavingCredentials(true);
    setCredError(null);
    const { source: updated, error: updateErr } = await updateSource(
      source.id,
      { credentials: null },
    );
    setSavingCredentials(false);
    if (!updated) {
      setCredError(updateErr ?? t("credentialsUpdateError"));
      return;
    }
    setSource(updated);
    setCredUsername("");
    setCredPassword("");
    setEditingCredentials(false);
    toast({ title: t("credentialsRemovedToast") });
  }

  async function handleReconnect() {
    setReconnecting(true);
    const result = await checkSourceConnection(sourceId);
    setReconnecting(false);
    if (result) {
      setSource(result.source);
    }
    notifySourceCheckResult(result, t);
  }

  if (loading) {
    return (
      <div className="flex flex-col gap-3">
        <Skeleton className="h-10 w-full rounded-xl" />
        <Skeleton className="h-36 w-full rounded-2xl" />
        <Skeleton className="h-44 w-full rounded-2xl" />
      </div>
    );
  }

  if (error || !source || !manifest) {
    return (
      <Alert variant="destructive">
        <div className="flex items-start gap-2.5">
          <AlertTriangleIcon className="mt-0.5 size-4 shrink-0" aria-hidden />
          <div className="min-w-0 flex-1">
            <AlertTitle>{t("errorTitle")}</AlertTitle>
            <AlertDescription>
              <div className="flex flex-col items-start gap-3">
                <span>{error ?? t("emptyDescription")}</span>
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
    );
  }

  const tone = getStatusTone(source.status);
  const statusLabel =
    source.status === "live"
      ? tWs("sourceStatus.live")
      : source.status === "snapshot_fallback"
        ? tWs("sourceStatus.snapshot")
        : source.status === "needs_reauth"
          ? tWs("sourceStatus.needsReauth")
          : source.status === "degraded"
            ? tWs("sourceStatus.degraded")
            : source.status === "authenticating"
              ? tWs("sourceStatus.reconnecting")
              : tWs("sourceStatus.configured");

  function handleTabChange(next: string) {
    if (!isSourceInspectorTab(next)) return;
    setActiveTab(next);
    onTabChange?.(next);
    if (syncTabWithUrl) {
      const params = new URLSearchParams(
        searchParamsRef.current ||
          (typeof window !== "undefined" ? window.location.search : ""),
      );
      params.set("tab", next);
      const query = params.toString();
      router.replace(query ? `${pathname}?${query}` : pathname, {
        scroll: false,
      });
    }
  }

  return (
    <div className="flex flex-col gap-4">
      {syncTabWithUrl ? (
        <Suspense fallback={null}>
          <SourceInspectorTabSync
            onTabChange={handleSyncedTabChange}
            onSearchParamsChange={handleSearchParamsChange}
          />
        </Suspense>
      ) : null}

      <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between sm:gap-3">
        <div className="flex min-w-0 flex-col items-start gap-0.5">
          <h2 className="max-w-full truncate text-base font-semibold leading-snug text-foreground">
            {source.name[locale]}
          </h2>
          <p className="max-w-full truncate text-start text-xs text-muted-foreground">
            <span dir="ltr">{source.baseUrl}</span>
          </p>
        </div>
        <div className="flex shrink-0 flex-wrap items-center gap-1.5">
          <Badge variant="neutral">
            <LockIcon className="size-3" aria-hidden />
            <span>{t("readOnlyBadge")}</span>
          </Badge>
          <Badge variant={tone.variant}>{statusLabel}</Badge>
        </div>
      </div>

      <Tabs
        dir={locale === "fa" ? "rtl" : "ltr"}
        value={activeTab}
        onValueChange={handleTabChange}
        className="w-full"
      >
        <TabsList className="w-full justify-start overflow-x-auto overflow-y-hidden">
          <TabsTrigger value="health">{t("tabs.health")}</TabsTrigger>
          <TabsTrigger value="sitemap">{t("tabs.sitemap")}</TabsTrigger>
          <TabsTrigger value="capabilities">
            {t("tabs.capabilities")}
          </TabsTrigger>
          <TabsTrigger value="docs">{t("tabs.docs")}</TabsTrigger>
        </TabsList>

        <TabsContent value="health" className="mt-2 flex flex-col gap-3">
          <section className="flex flex-col gap-4 rounded-2xl border border-border/70 bg-card p-4 text-card-foreground shadow-xs sm:p-5">
            <div className="flex flex-col gap-1">
              <h3 className="text-start text-sm font-semibold leading-snug text-foreground sm:text-[15px]">
                {t("healthTitle")}
              </h3>
              <p className="text-start text-xs leading-relaxed text-muted-foreground">
                {t("readOnlyNote")}
              </p>
            </div>

            <dl className="divide-y divide-border/60 text-sm">
              <div className="flex items-center justify-between gap-4 py-2.5 first:pt-0">
                <dt className="text-muted-foreground">{t("statusLabel")}</dt>
                <dd className="inline-flex items-center gap-1.5 font-medium text-foreground">
                  <span
                    aria-hidden="true"
                    className={`size-1.5 shrink-0 rounded-full ${tone.dotClass}`}
                  />
                  <span>{statusLabel}</span>
                </dd>
              </div>
              <div className="flex items-center justify-between gap-4 py-2.5">
                <dt className="text-muted-foreground">{t("versionLabel")}</dt>
                <dd
                  dir="ltr"
                  className="font-medium text-foreground tabular-nums"
                >
                  v{source.manifestVersion}
                </dd>
              </div>
              <div className="flex items-center justify-between gap-4 py-2.5">
                <dt className="text-muted-foreground">{t("lastChecked")}</dt>
                <dd className="font-medium text-foreground tabular-nums">
                  {source.lastSyncedAt
                    ? formatAsOf(source.lastSyncedAt, locale)
                    : t("neverChecked")}
                </dd>
              </div>
              {source.lastCheckLatencyMs !== null &&
              source.lastCheckLatencyMs !== undefined ? (
                <div className="flex items-center justify-between gap-4 py-2.5">
                  <dt className="text-muted-foreground">{t("latencyLabel")}</dt>
                  <dd
                    dir="ltr"
                    className="font-medium text-foreground tabular-nums"
                  >
                    {source.lastCheckLatencyMs}ms
                    {source.lastCheckStatusCode
                      ? ` · HTTP ${source.lastCheckStatusCode}`
                      : ""}
                  </dd>
                </div>
              ) : null}
              <div className="flex items-center justify-between gap-4 py-2.5">
                <dt className="text-muted-foreground">{t("authLabel")}</dt>
                <dd className="font-medium text-foreground">
                  {t(`authTypes.${source.authType}`)}
                </dd>
              </div>
              {source.authType === "user_pass" ? (
                <div className="flex items-center justify-between gap-4 py-2.5 last:pb-0">
                  <dt className="text-muted-foreground">
                    {t("credentialsLabel")}
                  </dt>
                  <dd className="flex items-center gap-2">
                    <Badge
                      variant={source.hasCredentials ? "success" : "warning"}
                    >
                      {source.hasCredentials
                        ? source.credentialUsernameHint
                          ? t("credentialsSaved", {
                              hint: source.credentialUsernameHint,
                            })
                          : t("credentialsSavedNoHint")
                        : t("credentialsMissing")}
                    </Badge>
                  </dd>
                </div>
              ) : null}
            </dl>

            {source.authType === "user_pass" ? (
              <div className="flex flex-col gap-3 rounded-xl border border-border/60 bg-muted/30 p-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex min-w-0 flex-col gap-0.5 text-start">
                    <span className="text-xs font-semibold text-foreground">
                      {t("credentialsUpdateTitle")}
                    </span>
                    <span className="text-xs leading-relaxed text-muted-foreground">
                      {t("credentialsUpdateDescription")}
                    </span>
                  </div>
                  {!editingCredentials ? (
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => {
                        setCredError(null);
                        setEditingCredentials(true);
                      }}
                    >
                      {source.hasCredentials
                        ? t("credentialsUpdateAction")
                        : t("credentialsAddAction")}
                    </Button>
                  ) : null}
                </div>

                {editingCredentials ? (
                  <div className="flex flex-col gap-3 pt-1">
                    <Field
                      label={t("form.usernameLabel")}
                      htmlFor="inspector-source-username"
                      required
                    >
                      <Input
                        id="inspector-source-username"
                        type="text"
                        dir="ltr"
                        autoComplete="off"
                        autoCapitalize="none"
                        spellCheck={false}
                        value={credUsername}
                        placeholder={t("form.usernamePlaceholder")}
                        disabled={savingCredentials}
                        onChange={(event) => {
                          setCredUsername(event.target.value);
                          if (credError) setCredError(null);
                        }}
                      />
                    </Field>
                    <Field
                      label={t("form.passwordLabel")}
                      htmlFor="inspector-source-password"
                      required
                    >
                      <Input
                        id="inspector-source-password"
                        type={showCredPassword ? "text" : "password"}
                        dir="ltr"
                        autoComplete="new-password"
                        autoCapitalize="none"
                        spellCheck={false}
                        value={credPassword}
                        placeholder={t("form.passwordPlaceholder")}
                        disabled={savingCredentials}
                        onChange={(event) => {
                          setCredPassword(event.target.value);
                          if (credError) setCredError(null);
                        }}
                        endAddon={
                          <Button
                            type="button"
                            variant="ghost"
                            size="xs"
                            disabled={savingCredentials}
                            aria-pressed={showCredPassword}
                            onClick={() => setShowCredPassword((prev) => !prev)}
                          >
                            {showCredPassword
                              ? t("form.hidePassword")
                              : t("form.showPassword")}
                          </Button>
                        }
                      />
                    </Field>
                    {credError ? (
                      <FieldMessage variant="error">{credError}</FieldMessage>
                    ) : null}
                    <div className="flex flex-wrap items-center gap-2">
                      <Button
                        type="button"
                        size="sm"
                        disabled={savingCredentials}
                        onClick={() => void handleSaveCredentials()}
                      >
                        {savingCredentials ? (
                          <Spinner size="sm" decorative />
                        ) : null}
                        <span>
                          {savingCredentials
                            ? t("credentialsSaving")
                            : t("credentialsSave")}
                        </span>
                      </Button>
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        disabled={savingCredentials}
                        onClick={() => {
                          setCredUsername("");
                          setCredPassword("");
                          setShowCredPassword(false);
                          setCredError(null);
                          setEditingCredentials(false);
                        }}
                      >
                        {tCommon("cancel")}
                      </Button>
                      {source.hasCredentials ? (
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          disabled={savingCredentials}
                          onClick={() => void handleRemoveCredentials()}
                        >
                          {t("credentialsRemove")}
                        </Button>
                      ) : null}
                    </div>
                  </div>
                ) : null}
              </div>
            ) : null}

            {source.lastError ? (
              <p
                dir="auto"
                className="break-words [overflow-wrap:anywhere] rounded-xl border border-destructive/30 bg-destructive/10 px-3 py-2 text-xs text-destructive"
              >
                {source.lastError}
              </p>
            ) : null}

            <div className="flex flex-wrap items-center gap-2">
              <Button
                type="button"
                variant="outline"
                disabled={reconnecting}
                onClick={() => void handleReconnect()}
              >
                {reconnecting ? (
                  <Spinner size="sm" decorative />
                ) : (
                  <HistoryIcon className="size-4" aria-hidden />
                )}
                <span>
                  {reconnecting ? t("reconnecting") : t("checkConnection")}
                </span>
              </Button>
              <Button
                type="button"
                variant="default"
                onClick={() => openAgentForSource(source)}
              >
                <span>{t("exploreWithAgent")}</span>
              </Button>
            </div>
          </section>
        </TabsContent>

        <TabsContent value="sitemap" className="mt-2">
          {manifest.routes.length === 0 ? (
            <EmptyState
              icon={<GlobeAltIcon className="size-6" aria-hidden />}
              title={t("emptyTitle")}
              description={t("emptyDescription")}
            />
          ) : (
            <section className="flex flex-col gap-2 rounded-2xl border border-border/70 bg-card p-4 text-card-foreground shadow-xs">
              <h3 className="text-start text-sm font-semibold text-foreground">
                {t("sitemapTitle")}
              </h3>
              <ul className="flex flex-col divide-y divide-border/60">
                {manifest.routes.map((route) => (
                  <li
                    key={route.routeId}
                    className="flex flex-col gap-1.5 py-3 text-start first:pt-1 last:pb-1 sm:flex-row sm:items-center sm:justify-between sm:gap-4"
                  >
                    <div className="flex min-w-0 flex-1 flex-col gap-1 text-start">
                      <span className="text-sm font-medium text-foreground">
                        {route.label[locale]}
                      </span>
                      <span className="text-xs leading-relaxed text-muted-foreground">
                        {route.description}
                      </span>
                      {route.queryParams.length > 0 ? (
                        <div className="flex flex-wrap items-center gap-1 pt-0.5">
                          {route.queryParams.map((param) => (
                            <Badge
                              key={`${route.routeId}-${param}`}
                              variant="outline"
                            >
                              <span dir="ltr" className="font-mono text-[11px]">
                                ?{param}
                              </span>
                            </Badge>
                          ))}
                        </div>
                      ) : null}
                    </div>
                    <span
                      dir="ltr"
                      className="shrink-0 self-start rounded bg-muted px-1.5 py-0.5 font-mono text-[11px] text-muted-foreground sm:self-center"
                    >
                      {route.pathPattern}
                    </span>
                  </li>
                ))}
              </ul>
            </section>
          )}
        </TabsContent>

        <TabsContent value="capabilities" className="mt-2">
          {manifest.capabilities.length === 0 ? (
            <EmptyState
              icon={<LockIcon className="size-6" aria-hidden />}
              title={t("emptyTitle")}
              description={t("emptyDescription")}
            />
          ) : (
            <section className="flex flex-col gap-3 rounded-2xl border border-border/70 bg-card p-4 text-card-foreground shadow-xs">
              <div className="flex flex-col gap-0.5">
                <h3 className="text-sm font-semibold text-foreground">
                  {t("capabilitiesTitle")}
                </h3>
                <p className="text-xs text-muted-foreground">
                  {t("readOnlyNote")}
                </p>
              </div>
              <div className="flex flex-col gap-2.5">
                {manifest.capabilities.map((cap) => (
                  <div
                    key={cap.capabilityId}
                    className="flex flex-col gap-1.5 rounded-xl border border-border/60 bg-muted/30 p-3 text-start"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-start text-sm font-medium text-foreground">
                        {cap.title[locale]}
                      </span>
                      <div className="flex items-center gap-1.5">
                        <Badge variant="neutral">
                          <span dir="ltr">{cap.httpMethod}</span>
                        </Badge>
                        <Badge variant="success">
                          <span dir="ltr">mutating: false</span>
                        </Badge>
                      </div>
                    </div>
                    <p className="text-start text-xs leading-relaxed text-muted-foreground">
                      {cap.description}
                    </p>
                    <span
                      dir="ltr"
                      className="self-start font-mono text-[11px] text-muted-foreground"
                    >
                      {cap.capabilityId}
                    </span>
                  </div>
                ))}
              </div>
            </section>
          )}
        </TabsContent>

        <TabsContent value="docs" className="mt-2 flex flex-col gap-3">
          {manifest.docs.length === 0 ? (
            <EmptyState
              icon={
                <ClipboardDocumentListIcon className="size-6" aria-hidden />
              }
              title={t("emptyTitle")}
              description={t("emptyDescription")}
            />
          ) : (
            <>
              <div className="flex gap-1.5 overflow-x-auto pb-1">
                {manifest.docs.map((doc) => (
                  <Button
                    key={doc.topic}
                    type="button"
                    size="sm"
                    variant={
                      activeDocTopic === doc.topic ? "default" : "outline"
                    }
                    className="shrink-0"
                    onClick={() => setActiveDocTopic(doc.topic)}
                  >
                    {doc.title[locale]}
                  </Button>
                ))}
              </div>
              <section className="flex flex-col gap-2 rounded-2xl border border-border/70 bg-card p-4 text-card-foreground shadow-xs">
                <div className="flex flex-col gap-0.5">
                  <h3 className="text-sm font-semibold text-foreground">
                    {t("docsTitle")}
                  </h3>
                  {activeDocTopic ? (
                    <span
                      dir="ltr"
                      className="self-start font-mono text-[11px] text-muted-foreground"
                    >
                      {activeDocTopic}
                    </span>
                  ) : null}
                </div>

                {docLoading ? (
                  <div className="flex flex-col gap-2 pt-1">
                    <Skeleton className="h-4 w-full" />
                    <Skeleton className="h-4 w-4/5" />
                    <Skeleton className="h-4 w-3/5" />
                  </div>
                ) : docError ? (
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
                            <span>{docError}</span>
                            <Button
                              type="button"
                              variant="outline"
                              size="sm"
                              onClick={() =>
                                setDocReloadNonce((prev) => prev + 1)
                              }
                            >
                              {t("retry")}
                            </Button>
                          </div>
                        </AlertDescription>
                      </div>
                    </div>
                  </Alert>
                ) : docContent ? (
                  <MarkdownDocBody
                    content={docContent.content}
                    topic={activeDocTopic}
                  />
                ) : (
                  <p className="text-xs text-muted-foreground">
                    {t("emptyDescription")}
                  </p>
                )}
              </section>
            </>
          )}
        </TabsContent>
      </Tabs>
    </div>
  );
}
