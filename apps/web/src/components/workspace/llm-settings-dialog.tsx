"use client";

import type { UserLlmSettings } from "@buildup/shared";
import { Badge } from "@manovaspace/ui";
import { ResponsiveSheet } from "@manovaspace/ui/experimental";
import { useTranslations } from "next-intl";
import { useState } from "react";

import { LlmSettingsForm } from "./llm-settings-form";

export interface LlmSettingsDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

export function LlmSettingsDialog({
  open,
  onOpenChange,
}: LlmSettingsDialogProps) {
  const t = useTranslations("llmSettings");
  const tCommon = useTranslations("common");
  const [settings, setSettings] = useState<UserLlmSettings | null>(null);

  return (
    <ResponsiveSheet
      open={open}
      onOpenChange={onOpenChange}
      presentation="modal"
      title={t("title")}
      description={t("description")}
      closeLabel={tCommon("close")}
      className="sm:max-w-lg"
      headerActions={
        settings?.configured ? (
          <Badge variant="success">{t("configuredBadge")}</Badge>
        ) : null
      }
    >
      <LlmSettingsForm
        variant="dialog"
        active={open}
        formId="llm-settings-dialog-form"
        onSettingsChange={setSettings}
        onClose={() => onOpenChange(false)}
      />
    </ResponsiveSheet>
  );
}
