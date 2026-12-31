"use client";

import type { Locale } from "@buildup/shared";
import {
  Alert,
  AlertDescription,
  AlertTitle,
  Button,
  Spinner,
  toast,
} from "@manovaspace/ui";
import {
  AlertTriangleIcon,
  HistoryIcon,
  InformationCircleIcon,
} from "@manovaspace/ui/icons";
import { useLocale, useTranslations } from "next-intl";
import { useState } from "react";

import { formatAsOf } from "@/lib/format";

import { useWorkspace } from "./workspace-context";

export function SourceStatusBanner() {
  const locale = useLocale() as Locale;
  const t = useTranslations("sources");
  const { activeSource, refreshSource, setInspectorOpen } = useWorkspace();
  const [reconnecting, setReconnecting] = useState(false);

  if (!activeSource || activeSource.status === "live") {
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
    ? t("banner.degradedTitle")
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

  async function handleReconnect() {
    if (!activeSource || reconnecting) return;
    setReconnecting(true);
    const updated = await refreshSource(activeSource.id);
    setReconnecting(false);
    if (updated) {
      toast({ title: t("reconnectSuccess") });
    } else {
      toast({ variant: "destructive", title: t("reconnectError") });
    }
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
            <AlertDescription>{description}</AlertDescription>
          </div>
        </div>

        <div className="flex shrink-0 flex-wrap items-center gap-2 sm:flex-nowrap">
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={reconnecting}
            onClick={() => void handleReconnect()}
          >
            {reconnecting ? (
              <Spinner className="size-3.5" />
            ) : (
              <HistoryIcon className="size-3.5" aria-hidden />
            )}
            <span>{reconnecting ? t("reconnecting") : t("reconnect")}</span>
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
