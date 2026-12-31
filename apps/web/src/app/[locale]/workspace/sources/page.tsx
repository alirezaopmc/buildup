"use client";

import type { Locale, SourceSummary } from "@buildup/shared";
import {
  Alert,
  AlertDescription,
  AlertTitle,
  Badge,
  Button,
  ConfirmDialog,
  EmptyState,
  Skeleton,
  Spinner,
} from "@manovaspace/ui";
import {
  AlertTriangleIcon,
  BoltIcon,
  GlobeAltIcon,
  HistoryIcon,
  PlusIcon,
  TrashIcon,
} from "@manovaspace/ui/icons";
import { useLocale, useTranslations } from "next-intl";
import { useState } from "react";

import { useWorkspace } from "@/components/workspace/workspace-context";
import { Link } from "@/i18n/navigation";
import { formatAsOf } from "@/lib/format";
import { notifySourceCheckResult } from "@/lib/source-check";

function getBadgeVariant(
  status: SourceSummary["status"],
): "success" | "warning" | "danger" | "neutral" {
  switch (status) {
    case "live":
      return "success";
    case "snapshot_fallback":
      return "warning";
    case "degraded":
    case "needs_reauth":
      return "danger";
    default:
      return "neutral";
  }
}

export default function SourcesIndexPage() {
  const locale = useLocale() as Locale;
  const t = useTranslations("sources");
  const tWs = useTranslations("workspace");
  const tCommon = useTranslations("common");

  const {
    sources,
    activeSource,
    loading,
    error,
    refreshWorkspace,
    setAddSourceOpen,
    setActiveSourceId,
    checkSourceConnection,
    removeSource,
    openAgentForSource,
  } = useWorkspace();

  const [checkingId, setCheckingId] = useState<string | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<SourceSummary | null>(null);

  function getStatusLabel(status: SourceSummary["status"]): string {
    switch (status) {
      case "live":
        return tWs("sourceStatus.live");
      case "snapshot_fallback":
        return tWs("sourceStatus.snapshot");
      case "degraded":
        return tWs("sourceStatus.degraded");
      case "needs_reauth":
        return tWs("sourceStatus.needsReauth");
      case "authenticating":
        return tWs("sourceStatus.reconnecting");
      default:
        return tWs("sourceStatus.configured");
    }
  }

  async function handleCheck(source: SourceSummary) {
    setCheckingId(source.id);
    const result = await checkSourceConnection(source.id);
    setCheckingId(null);
    notifySourceCheckResult(result, t);
  }

  function handleExploreWithAgent(source: SourceSummary) {
    openAgentForSource(source);
  }

  if (loading) {
    return (
      <div className="flex flex-col gap-4">
        <div className="flex items-center justify-between gap-3">
          <Skeleton className="h-7 w-40 rounded-lg" />
          <Skeleton className="h-9 w-32 rounded-lg" />
        </div>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
          <Skeleton className="h-44 rounded-2xl" />
          <Skeleton className="h-44 rounded-2xl" />
        </div>
      </div>
    );
  }

  if (error) {
    return (
      <Alert variant="destructive">
        <div className="flex items-start gap-2.5">
          <AlertTriangleIcon className="mt-0.5 size-4 shrink-0" aria-hidden />
          <div className="min-w-0 flex-1">
            <AlertTitle>{t("errorTitle")}</AlertTitle>
            <AlertDescription>
              <div className="flex flex-col items-start gap-3">
                <span>{error}</span>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => void refreshWorkspace()}
                >
                  {tCommon("retry")}
                </Button>
              </div>
            </AlertDescription>
          </div>
        </div>
      </Alert>
    );
  }

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <h2 className="text-lg font-semibold text-foreground">
            {t("title")}
          </h2>
          <p className="text-xs text-muted-foreground">{t("subtitle")}</p>
        </div>
        <Button type="button" size="sm" onClick={() => setAddSourceOpen(true)}>
          <PlusIcon className="size-4" aria-hidden />
          <span>{t("addSource")}</span>
        </Button>
      </div>

      {sources.length === 0 ? (
        <EmptyState
          icon={<GlobeAltIcon className="size-6" aria-hidden />}
          title={t("emptySourcesTitle")}
          description={t("emptySourcesDescription")}
          action={
            <Button type="button" onClick={() => setAddSourceOpen(true)}>
              <PlusIcon className="size-4" aria-hidden />
              <span>{t("addSource")}</span>
            </Button>
          }
        />
      ) : (
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {sources.map((source) => {
            const isActive = activeSource?.id === source.id;
            const isChecking = checkingId === source.id;

            return (
              <div
                key={source.id}
                className="flex flex-col justify-between gap-4 rounded-2xl border border-border/70 bg-card p-4 text-card-foreground shadow-xs"
              >
                <div className="flex flex-col gap-3">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <Link
                        href={`/workspace/sources/${encodeURIComponent(source.id)}`}
                        onClick={() => setActiveSourceId(source.id)}
                        className="block truncate text-sm font-semibold text-foreground hover:underline"
                      >
                        {source.name[locale]}
                      </Link>
                      <p className="mt-0.5 truncate text-start text-xs text-muted-foreground">
                        <span dir="ltr">{source.baseUrl}</span>
                      </p>
                    </div>
                    <Badge variant={getBadgeVariant(source.status)}>
                      {getStatusLabel(source.status)}
                    </Badge>
                  </div>

                  <dl className="flex flex-col gap-1 text-xs text-muted-foreground">
                    <div className="flex items-center justify-between gap-2">
                      <dt>{t("authLabel")}</dt>
                      <dd className="text-foreground">
                        {t(`authTypes.${source.authType}`)}
                      </dd>
                    </div>
                    {source.authType === "user_pass" ? (
                      <div className="flex items-center justify-between gap-2">
                        <dt>{t("credentialsLabel")}</dt>
                        <dd>
                          <Badge
                            variant={
                              source.hasCredentials ? "success" : "warning"
                            }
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
                    <div className="flex items-center justify-between gap-2">
                      <dt>{t("lastChecked")}</dt>
                      <dd className="tabular-nums text-foreground">
                        {source.lastSyncedAt
                          ? formatAsOf(source.lastSyncedAt, locale)
                          : t("neverChecked")}
                      </dd>
                    </div>
                    {source.lastCheckLatencyMs !== null &&
                    source.lastCheckLatencyMs !== undefined ? (
                      <div className="flex items-center justify-between gap-2">
                        <dt>{t("latencyLabel")}</dt>
                        <dd dir="ltr" className="tabular-nums text-foreground">
                          {source.lastCheckLatencyMs}ms
                        </dd>
                      </div>
                    ) : null}
                  </dl>

                  {source.lastError ? (
                    <p
                      dir="auto"
                      className="break-words [overflow-wrap:anywhere] rounded-xl border border-destructive/30 bg-destructive/10 px-3 py-2 text-xs text-destructive"
                    >
                      {source.lastError}
                    </p>
                  ) : null}
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border/70 pt-3">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      disabled={isChecking}
                      onClick={() => void handleCheck(source)}
                    >
                      {isChecking ? (
                        <Spinner size="sm" decorative />
                      ) : (
                        <HistoryIcon className="size-3.5" aria-hidden />
                      )}
                      <span>{t("checkConnection")}</span>
                    </Button>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => handleExploreWithAgent(source)}
                    >
                      <BoltIcon className="size-3.5" aria-hidden />
                      <span>{t("exploreWithAgent")}</span>
                    </Button>
                  </div>

                  <div className="flex items-center gap-1">
                    {isActive ? (
                      <Badge variant="outline">{t("activeBadge")}</Badge>
                    ) : null}
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon-sm"
                      aria-label={tCommon("delete")}
                      onClick={() => setDeleteTarget(source)}
                    >
                      <TrashIcon className="size-4" aria-hidden />
                    </Button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        onOpenChange={(open) => {
          if (!open) setDeleteTarget(null);
        }}
        title={t("deleteConfirmTitle")}
        description={t("deleteConfirmDescription", {
          name: deleteTarget?.name[locale] ?? "",
        })}
        confirmLabel={tCommon("delete")}
        cancelLabel={tCommon("cancel")}
        variant="destructive"
        onConfirm={() => {
          if (!deleteTarget) return;
          void removeSource(deleteTarget.id);
          setDeleteTarget(null);
        }}
      />
    </div>
  );
}
