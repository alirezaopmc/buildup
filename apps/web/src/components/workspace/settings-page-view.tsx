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
  toast,
} from "@manovaspace/ui";
import { BoltIcon, SlidersIcon } from "@manovaspace/ui/icons";
import { useSearchParams } from "next/navigation";
import { useTranslations } from "next-intl";
import { Suspense, useEffect, useRef, useState } from "react";

import { Link, usePathname, useRouter } from "@/i18n/navigation";

import { LlmSettingsForm } from "./llm-settings-form";
import { McpSettingsDialog } from "./mcp-settings-dialog";
import { useWorkspace } from "./workspace-context";

function McpQuerySync({
  onOpenMcp,
}: {
  onOpenMcp: (initialServerUrl: string | null) => void;
}) {
  const searchParams = useSearchParams();
  const pathname = usePathname();
  const router = useRouter();
  const tMcp = useTranslations("mcpSettings");
  const handledRef = useRef<string | null>(null);

  useEffect(() => {
    const mcpParam = searchParams.get("mcp");
    const oauthStatus = searchParams.get("mcpOAuth");
    const serverSlug = searchParams.get("server");
    const reason = searchParams.get("reason");
    const connectMcp = searchParams.get("connectMcp");

    if (!mcpParam && !oauthStatus && !connectMcp) {
      return;
    }

    const signature = searchParams.toString();
    if (handledRef.current === signature) {
      return;
    }
    handledRef.current = signature;

    onOpenMcp(connectMcp?.trim() || null);

    if (oauthStatus === "connected") {
      toast({
        title: tMcp("oauthConnectedToast", {
          server: serverSlug ?? "MCP",
        }),
      });
    } else if (oauthStatus === "error") {
      toast({
        variant: "destructive",
        title: tMcp("oauthErrorToast", {
          reason: reason ?? "error",
        }),
      });
    }

    if (oauthStatus || connectMcp) {
      const nextParams = new URLSearchParams(searchParams.toString());
      nextParams.delete("mcpOAuth");
      nextParams.delete("server");
      nextParams.delete("reason");
      nextParams.delete("connectMcp");
      const qs = nextParams.toString();
      router.replace(qs ? `${pathname}?${qs}` : pathname, { scroll: false });
    }
  }, [onOpenMcp, pathname, router, searchParams, tMcp]);

  return null;
}

export function SettingsPageView() {
  const tSettings = useTranslations("settingsPage");
  const tLlm = useTranslations("llmSettings");
  const { user } = useWorkspace();

  const [llmSettings, setLlmSettings] = useState<UserLlmSettings | null>(null);
  const [mcpOpen, setMcpOpen] = useState(false);
  const [initialMcpUrl, setInitialMcpUrl] = useState<string | null>(null);

  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-5">
      <Suspense fallback={null}>
        <McpQuerySync
          onOpenMcp={(url) => {
            if (url) {
              setInitialMcpUrl(url);
            }
            setMcpOpen(true);
          }}
        />
      </Suspense>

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
            <div className="flex flex-col gap-0.5 rounded-xl border border-border/70 bg-muted/30 p-3">
              <span className="text-xs text-muted-foreground">
                {tSettings("usernameLabel")}
              </span>
              <span dir="ltr" className="text-start text-sm font-medium">
                {user.username}
              </span>
            </div>
            <div className="flex flex-col gap-0.5 rounded-xl border border-border/70 bg-muted/30 p-3">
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
              <Badge variant="success">{tLlm("configuredBadge")}</Badge>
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

      <McpSettingsDialog
        open={mcpOpen}
        onOpenChange={(nextOpen) => {
          setMcpOpen(nextOpen);
          if (!nextOpen) {
            setInitialMcpUrl(null);
          }
        }}
        initialServerUrl={initialMcpUrl}
      />
    </div>
  );
}
