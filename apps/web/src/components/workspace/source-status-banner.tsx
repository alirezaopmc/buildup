"use client";

import type { Locale } from "@buildup/shared";
import {
  Alert,
  AlertDescription,
  AlertTitle,
  Button,
  Spinner,
} from "@manovaspace/ui";
import {
  AlertTriangleIcon,
  HistoryIcon,
  InformationCircleIcon,
} from "@manovaspace/ui/icons";
import { useLocale, useTranslations } from "next-intl";
import { useState } from "react";

import { formatAsOf } from "@/lib/format";
import { notifySourceCheckResult } from "@/lib/source-check";

import { useWorkspace } from "./workspace-context";

export function SourceStatusBanner() {
  const locale = useLocale() as Locale;
  const t = useTranslations("sources");
  const { activeSource, checkSourceConnection, setInspectorOpen } =
    useWorkspace();
  const [checking, setChecking] = useState(false);

  if (
    !activeSource ||
    activeSource.status === "live" ||
    activeSource.status === "configured" ||
    activeSource.status === "authenticating"
  ) {
    return null;
  }

  const isDegraded =
    activeSource.status === "degraded" ||
    activeSource.status === "needs_reauth";

  const shortSourceName =
    activeSource.name[locale].split(/\s*[—–-]\s*/)[0]?.trim() ||
    activeSource.name[locale];

  const syncedDate = activeSource.lastSyncedAt
    ? formatAsOf(activeSource.lastSyncedAt, locale)
    : null;

  const title = isDegraded
    ? activeSource.status === "needs_reauth"
      ? t("banner.needsReauthTitle")
      : t("banner.degradedTitle")
    : t("banner.snapshotTitle");

  const description = isDegraded
    ? syncedDate
      ? t("banner.degradedDescription", {
          source: shortSourceName,
          date: syncedDate,
        })
      : t("banner.degradedDescriptionNoDate", { source: shortSourceName })
    : syncedDate
      ? t("banner.snapshotDescription", {
          source: shortSourceName,
          date: syncedDate,
        })
      : t("banner.snapshotDescriptionNoDate", { source: shortSourceName });

  async function handleCheck() {
    if (!activeSource || checking) return;
    setChecking(true);
    const result = await checkSourceConnection(activeSource.id);
    setChecking(false);
    notifySourceCheckResult(result, t);
  }

  return (
    <Alert variant={isDegraded ? "destructive" : "warning"}>
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex min-w-0 items-start gap-2.5">
          {isDegraded ? (
            <AlertTriangleIcon className="mt-0.5 size-4 shrink-0" aria-hidden />
          ) : (
            <InformationCircleIcon
              className="mt-0.5 size-4 shrink-0"
              aria-hidden
            />
          )}
          <div className="min-w-0">
            <AlertTitle>{title}</AlertTitle>
            <AlertDescription>
              <span>{description}</span>
              {activeSource.lastError ? (
                <>
                  {" "}
                  <span
                    dir="auto"
                    className="break-words [overflow-wrap:anywhere] opacity-90"
                  >
                    ({activeSource.lastError})
                  </span>
                </>
              ) : null}
            </AlertDescription>
          </div>
        </div>

        <div className="flex shrink-0 flex-wrap items-center gap-2 sm:flex-nowrap">
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={checking}
            onClick={() => void handleCheck()}
          >
            {checking ? (
              <Spinner size="sm" decorative />
            ) : (
              <HistoryIcon className="size-3.5" aria-hidden />
            )}
            <span>{checking ? t("reconnecting") : t("checkConnection")}</span>
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() => setInspectorOpen(true)}
          >
            {t("banner.detailsAction")}
          </Button>
        </div>
      </div>
    </Alert>
  );
}
