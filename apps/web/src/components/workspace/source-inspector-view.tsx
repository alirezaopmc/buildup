"use client";

import type { Locale, SourceManifest, SourceSummary } from "@buildup/shared";
import {
  Alert,
  AlertDescription,
  AlertTitle,
  Badge,
  Button,
  EmptyState,
  Row,
  RowList,
  Skeleton,
  Spinner,
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
  toast,
} from "@manovaspace/ui";
import {
  ClipboardDocumentListIcon,
  GlobeAltIcon,
  HistoryIcon,
  LockIcon,
} from "@manovaspace/ui/icons";
import { useLocale, useTranslations } from "next-intl";
import { useCallback, useEffect, useState } from "react";

import { apiClient, type SourceDocResponse } from "@/lib/api-client";
import { formatAsOf } from "@/lib/format";

import { useWorkspace } from "./workspace-context";

function getStatusTone(status: SourceSummary["status"]): {
  variant: "success" | "warning" | "danger" | "secondary";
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
      return { variant: "secondary", dotClass: "bg-muted-foreground" };
  }
}

export function SourceInspectorView({ sourceId }: { sourceId: string }) {
  const locale = useLocale() as Locale;
  const t = useTranslations("sources");
  const tWs = useTranslations("workspace");
  const { refreshSource } = useWorkspace();

  const [source, setSource] = useState<SourceSummary | null>(null);
  const [manifest, setManifest] = useState<SourceManifest | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [reconnecting, setReconnecting] = useState(false);

  const [activeDocTopic, setActiveDocTopic] = useState<string | null>(null);
  const [docContent, setDocContent] = useState<SourceDocResponse | null>(null);
  const [docLoading, setDocLoading] = useState(false);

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
    apiClient
      .getSourceDoc(sourceId, activeDocTopic)
      .then((doc) => {
        if (!cancelled) setDocContent(doc);
      })
      .catch(() => {
        if (!cancelled) setDocContent(null);
      })
      .finally(() => {
        if (!cancelled) setDocLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [activeDocTopic, sourceId]);

  async function handleReconnect() {
    setReconnecting(true);
    const updated = await refreshSource(sourceId);
    setReconnecting(false);
    if (updated) {
      setSource(updated);
      toast({ title: t("reconnectSuccess") });
    } else {
      toast({ variant: "destructive", title: t("reconnectError") });
    }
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
      </Alert>
    );
  }

  const tone = getStatusTone(source.status);
  const statusLabel =
    source.status === "live"
      ? tWs("sourceStatus.live")
      : source.status === "snapshot_fallback"
        ? tWs("sourceStatus.snapshot")
        : source.status === "degraded" || source.status === "needs_reauth"
          ? tWs("sourceStatus.degraded")
          : tWs("sourceStatus.reconnecting");

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <h2 className="truncate text-base font-semibold text-foreground">
            {source.name[locale]}
          </h2>
          <p
            dir="ltr"
            className="truncate text-start text-xs text-muted-foreground"
          >
            {source.baseUrl}
          </p>
        </div>
        <div className="flex shrink-0 items-center gap-1.5">
          <Badge variant="secondary">
            <LockIcon className="size-3" aria-hidden />
            <span>{t("readOnlyBadge")}</span>
          </Badge>
          <Badge variant={tone.variant}>{statusLabel}</Badge>
        </div>
      </div>

      <Tabs defaultValue="health" className="w-full">
        <TabsList className="grid w-full grid-cols-4">
          <TabsTrigger value="health">{t("tabs.health")}</TabsTrigger>
          <TabsTrigger value="sitemap">{t("tabs.sitemap")}</TabsTrigger>
          <TabsTrigger value="capabilities">
            {t("tabs.capabilities")}
          </TabsTrigger>
          <TabsTrigger value="docs">{t("tabs.docs")}</TabsTrigger>
        </TabsList>

        <TabsContent value="health" className="mt-3 flex flex-col gap-3">
          <section className="flex flex-col gap-3 rounded-2xl border border-border/70 bg-card p-4 text-card-foreground shadow-xs">
            <div className="flex flex-col gap-0.5">
              <h3 className="text-sm font-semibold text-foreground">
                {t("healthTitle")}
              </h3>
              <p className="text-xs text-muted-foreground">
                {t("readOnlyNote")}
              </p>
            </div>

            <div className="grid grid-cols-2 gap-2.5 text-sm">
              <div className="flex flex-col gap-1 rounded-xl border border-border/60 bg-muted/30 p-3">
                <span className="text-[11px] text-muted-foreground">
                  {t("statusLabel")}
                </span>
                <span className="inline-flex items-center gap-1.5 text-sm font-medium text-foreground">
                  <span
                    aria-hidden="true"
                    className={`size-1.5 rounded-full ${tone.dotClass}`}
                  />
                  <span>{statusLabel}</span>
                </span>
              </div>
              <div className="flex flex-col gap-1 rounded-xl border border-border/60 bg-muted/30 p-3">
                <span className="text-[11px] text-muted-foreground">
                  {t("versionLabel")}
                </span>
                <span dir="ltr" className="text-start text-sm font-medium">
                  v{source.manifestVersion}
                </span>
              </div>
              <div className="col-span-2 flex flex-col gap-1 rounded-xl border border-border/60 bg-muted/30 p-3">
                <span className="text-[11px] text-muted-foreground">
                  {t("lastChecked")}
                </span>
                <span className="text-sm font-medium text-foreground tabular-nums">
                  {source.lastSyncedAt
                    ? formatAsOf(source.lastSyncedAt, locale)
                    : "-"}
                </span>
              </div>
              <div className="col-span-2 flex flex-col gap-1 rounded-xl border border-border/60 bg-muted/30 p-3">
                <span className="text-[11px] text-muted-foreground">
                  {t("endpointLabel")}
                </span>
                <span
                  dir="ltr"
                  className="truncate text-start text-sm font-medium"
                >
                  {source.baseUrl}
                </span>
              </div>
            </div>

            <Button
              type="button"
              variant="outline"
              disabled={reconnecting}
              className="w-full sm:w-auto"
              onClick={() => void handleReconnect()}
            >
              {reconnecting ? (
                <Spinner className="size-4" />
              ) : (
                <HistoryIcon className="size-4" aria-hidden />
              )}
              <span>{reconnecting ? t("reconnecting") : t("reconnect")}</span>
            </Button>
          </section>
        </TabsContent>

        <TabsContent value="sitemap" className="mt-3">
          {manifest.routes.length === 0 ? (
            <EmptyState
              icon={<GlobeAltIcon className="size-6" aria-hidden />}
              title={t("emptyTitle")}
              description={t("emptyDescription")}
            />
          ) : (
            <section className="flex flex-col gap-2 rounded-2xl border border-border/70 bg-card p-4 text-card-foreground shadow-xs">
              <h3 className="text-sm font-semibold text-foreground">
                {t("sitemapTitle")}
              </h3>
              <RowList variant="flush" bleed={false}>
                {manifest.routes.map((route) => (
                  <Row
                    key={route.routeId}
                    gutter="sm"
                    trailing={
                      <span
                        dir="ltr"
                        className="font-mono text-[11px] text-muted-foreground"
                      >
                        {route.pathPattern}
                      </span>
                    }
                  >
                    <div className="flex min-w-0 flex-col gap-0.5 py-1">
                      <span className="text-sm font-medium text-foreground">
                        {route.label[locale]}
                      </span>
                      <span className="text-xs text-muted-foreground">
                        {route.description}
                      </span>
                    </div>
                  </Row>
                ))}
              </RowList>
            </section>
          )}
        </TabsContent>

        <TabsContent value="capabilities" className="mt-3">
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
                  className="flex flex-col gap-1.5 rounded-xl border border-border/60 bg-muted/25 p-3"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-sm font-medium text-foreground">
                      {cap.title[locale]}
                    </span>
                    <div className="flex items-center gap-1.5">
                      <Badge variant="secondary">
                        <span dir="ltr">{cap.httpMethod}</span>
                      </Badge>
                      <Badge variant="success">{t("readOnlyBadge")}</Badge>
                    </div>
                  </div>
                  <p className="text-xs leading-relaxed text-muted-foreground">
                    {cap.description}
                  </p>
                  <span
                    dir="ltr"
                    className="text-start font-mono text-[11px] text-muted-foreground"
                  >
                    {cap.capabilityId}
                  </span>
                </div>
              ))}
            </div>
          </section>
        </TabsContent>

        <TabsContent value="docs" className="mt-3 flex flex-col gap-3">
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
                      className="text-start font-mono text-[11px] text-muted-foreground"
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
                ) : docContent ? (
                  <div className="flex flex-col gap-1.5 pt-1 text-xs leading-relaxed sm:text-sm">
                    {docContent.content
                      .split("\n")
                      .filter((line) => line.trim().length > 0)
                      .map((line, idx) => ({
                        key: `${activeDocTopic}-${line.slice(0, 32)}-${String(idx).padStart(2, "0")}`,
                        line,
                      }))
                      .map(({ key, line }) => (
                        <p
                          key={key}
                          className={
                            line.startsWith("#")
                              ? "pt-1.5 text-sm font-semibold text-foreground"
                              : "text-muted-foreground"
                          }
                        >
                          {line.replace(/^#+\s*/, "")}
                        </p>
                      ))}
                  </div>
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
