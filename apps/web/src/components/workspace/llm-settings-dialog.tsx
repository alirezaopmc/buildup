"use client";

import type { UserLlmSettings } from "@buildup/shared";
import {
  Badge,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@manovaspace/ui";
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
  const [settings, setSettings] = useState<UserLlmSettings | null>(null);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <div className="flex flex-wrap items-center gap-2">
            <DialogTitle>{t("title")}</DialogTitle>
            {settings?.configured ? (
              <Badge variant="secondary">{t("configuredBadge")}</Badge>
            ) : null}
          </div>
          <DialogDescription>{t("description")}</DialogDescription>
        </DialogHeader>

        <LlmSettingsForm
          variant="dialog"
          active={open}
          formId="llm-settings-dialog-form"
          onSettingsChange={setSettings}
          onClose={() => onOpenChange(false)}
        />
      </DialogContent>
    </Dialog>
  );
}
