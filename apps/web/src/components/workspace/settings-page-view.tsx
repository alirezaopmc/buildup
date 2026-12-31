"use client";

import type { UserLlmSettings } from "@buildup/shared";
import {
  Badge,
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@manovaspace/ui";
import { BoltIcon, SlidersIcon } from "@manovaspace/ui/icons";
import { useTranslations } from "next-intl";
import { useState } from "react";

import { Link } from "@/i18n/navigation";

import { LlmSettingsForm } from "./llm-settings-form";
import { McpSettingsDialog } from "./mcp-settings-dialog";
import { useWorkspace } from "./workspace-context";

export function SettingsPageView() {
  const tSettings = useTranslations("settingsPage");
  const tLlm = useTranslations("llmSettings");
  const { user } = useWorkspace();

  const [llmSettings, setLlmSettings] = useState<UserLlmSettings | null>(null);
  const [mcpOpen, setMcpOpen] = useState(false);

  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-5">
      <div className="flex flex-col gap-1">
        <h2 className="text-lg font-semibold text-foreground">
          {tSettings("title")}
        </h2>
        <p className="text-sm text-muted-foreground">{tSettings("subtitle")}</p>
      </div>

      {user ? (
        <Card>
          <CardHeader>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <CardTitle>{tSettings("accountTitle")}</CardTitle>
                <CardDescription>
                  {tSettings("accountDescription")}
                </CardDescription>
              </div>
              {llmSettings ? (
                <Badge variant={llmSettings.configured ? "success" : "warning"}>
                  {llmSettings.configured
                    ? tLlm("configuredBadge")
                    : tSettings("notConfiguredBadge")}
                </Badge>
              ) : null}
            </div>
          </CardHeader>
          <CardContent className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="flex flex-col gap-0.5 rounded-xl border border-border/60 bg-muted/25 p-3">
              <span className="text-xs text-muted-foreground">
                {tSettings("usernameLabel")}
              </span>
              <span dir="ltr" className="text-start text-sm font-medium">
                {user.username}
              </span>
            </div>
            <div className="flex flex-col gap-0.5 rounded-xl border border-border/60 bg-muted/25 p-3">
              <span className="text-xs text-muted-foreground">
                {tSettings("emailLabel")}
              </span>
              <span
                dir="ltr"
                className="truncate text-start text-sm font-medium"
              >
                {user.email}
              </span>
            </div>
          </CardContent>
        </Card>
      ) : null}

      <Card>
        <CardHeader>
          <div className="flex flex-wrap items-center gap-2">
            <CardTitle>{tLlm("title")}</CardTitle>
            {llmSettings?.configured ? (
              <Badge variant="secondary">{tLlm("configuredBadge")}</Badge>
            ) : null}
          </div>
          <CardDescription>{tLlm("description")}</CardDescription>
        </CardHeader>
        <CardContent>
          <LlmSettingsForm
            variant="page"
            formId="llm-settings-page-form"
            onSettingsChange={setLlmSettings}
          />
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>{tSettings("mcpCardTitle")}</CardTitle>
          <CardDescription>{tSettings("mcpCardDescription")}</CardDescription>
        </CardHeader>
        <CardContent className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            variant="outline"
            onClick={() => setMcpOpen(true)}
          >
            <SlidersIcon className="size-4" aria-hidden />
            <span>{tSettings("manageMcp")}</span>
          </Button>
          <Button asChild variant="default">
            <Link href="/workspace/agent">
              <BoltIcon className="size-4" aria-hidden />
              <span>{tSettings("openAgent")}</span>
            </Link>
          </Button>
        </CardContent>
      </Card>

      <McpSettingsDialog open={mcpOpen} onOpenChange={setMcpOpen} />
    </div>
  );
}
