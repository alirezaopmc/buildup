"use client";

import type { Locale } from "@buildup/shared";
import {
  Button,
  Input,
  Label,
  MobileBottomTabBar,
  type MobileBottomTabItem,
  type MobileBottomTabLinkProps,
  NavRail,
  Sheet,
  SheetClose,
  SheetContent,
  SheetFooter,
  SheetHeader,
  SheetTitle,
} from "@manovaspace/ui";
import { ResponsiveSheet } from "@manovaspace/ui/experimental";
import {
  ArrowRightOnRectangleIcon,
  Bars3Icon,
  BoltIcon,
  ChartBarIcon,
  ChatBubbleLeftIcon,
  ClipboardDocumentListIcon,
  Cog6ToothIcon,
  ExternalLinkIcon,
  GlobeAltIcon,
  HistoryIcon,
  HomeIcon,
  LockIcon,
  PlusIcon,
  RectangleStackIcon,
  SlidersIcon,
  XMarkIcon,
} from "@manovaspace/ui/icons";
import { useSearchParams } from "next/navigation";
import { useLocale, useTranslations } from "next-intl";
import {
  type FormEvent,
  type ReactNode,
  Suspense,
  useCallback,
  useEffect,
  useMemo,
  useState,
} from "react";

import { MenuPreferences } from "@/components/layout/menu-preferences";
import {
  NavMenuLink,
  NavMenuSection,
} from "@/components/layout/nav-menu-section";
import { Link, usePathname, useRouter } from "@/i18n/navigation";

import { CopilotPanel } from "./copilot-panel";
import { LlmSettingsDialog } from "./llm-settings-dialog";
import { McpSettingsDialog } from "./mcp-settings-dialog";
import {
  isSourceInspectorTab,
  type SourceInspectorTab,
  SourceInspectorView,
} from "./source-inspector-view";
import { useWorkspace } from "./workspace-context";

function WorkspaceQuerySync({
  onSourceTabChange,
  onThreadParamChange,
}: {
  onSourceTabChange: (tab: SourceInspectorTab) => void;
  onThreadParamChange: (threadId: string | null) => void;
}) {
  const searchParams = useSearchParams();
  const rawTab = searchParams.get("tab");
  const rawThread = searchParams.get("thread");

  useEffect(() => {
    onSourceTabChange(isSourceInspectorTab(rawTab) ? rawTab : "health");
  }, [onSourceTabChange, rawTab]);

  useEffect(() => {
    onThreadParamChange(rawThread?.trim() || null);
  }, [onThreadParamChange, rawThread]);

  return null;
}

function MobileTabLink({
  href,
  className,
  children: linkChildren,
  "aria-current": ariaCurrent,
}: MobileBottomTabLinkProps) {
  return (
    <Link href={href} className={className} aria-current={ariaCurrent}>
      {linkChildren}
    </Link>
  );
}

function WorkspaceNavItems({
  pathname,
  sourceId,
  activeSourceTab,
  onNavigate,
}: {
  pathname: string;
  sourceId: string;
  activeSourceTab: SourceInspectorTab;
  onNavigate?: () => void;
}) {
  const locale = useLocale() as Locale;
  const tWs = useTranslations("workspace");
  const tPages = useTranslations("pages");
  const tSources = useTranslations("sources");
  const tCopilot = useTranslations("copilot");
  const tAssistant = useTranslations("assistant");
  const { pages, sources, threads, setCreatePageOpen } = useWorkspace();

  const isOverview = pathname === "/workspace";
  const isPagesRoute =
    pathname === "/workspace/pages" || pathname.startsWith("/workspace/pages/");
  const isSourceRoute = pathname.startsWith("/workspace/sources");
  const isAssistantRoute =
    pathname.startsWith("/workspace/assistant") ||
    pathname.startsWith("/workspace/agent");

  const pageSubItems = useMemo(
    () => [
      {
        key: "all-pages",
        href: "/workspace/pages",
        label: tPages("allPages"),
        badge: pages.length,
        active: pathname === "/workspace/pages",
        icon: RectangleStackIcon,
      },
      ...pages.map((page) => {
        const href = page.isDefault
          ? "/workspace"
          : `/workspace/pages/${page.slug}`;
        const active = page.isDefault ? isOverview : pathname === href;
        return {
          key: page.id,
          href,
          label: page.title,
          badge: page.widgets.length,
          active,
          icon: page.isDefault ? HomeIcon : RectangleStackIcon,
        };
      }),
    ],
    [isOverview, pages, pathname, tPages],
  );

  const sourceSubItems = useMemo(
    () => [
      ...(sources.length > 1
        ? sources.map((src) => ({
            key: `src-${src.id}`,
            href: `/workspace/sources/${src.id}`,
            label: src.name[locale],
            active: pathname === `/workspace/sources/${src.id}`,
            icon: GlobeAltIcon,
          }))
        : []),
      {
        key: "health",
        href: `/workspace/sources/${sourceId}?tab=health`,
        label: tSources("tabs.health"),
        active: isSourceRoute && activeSourceTab === "health",
        icon: HistoryIcon,
      },
      {
        key: "sitemap",
        href: `/workspace/sources/${sourceId}?tab=sitemap`,
        label: tSources("tabs.sitemap"),
        active: isSourceRoute && activeSourceTab === "sitemap",
        icon: GlobeAltIcon,
      },
      {
        key: "capabilities",
        href: `/workspace/sources/${sourceId}?tab=capabilities`,
        label: tSources("tabs.capabilities"),
        active: isSourceRoute && activeSourceTab === "capabilities",
        icon: LockIcon,
      },
      {
        key: "docs",
        href: `/workspace/sources/${sourceId}?tab=docs`,
        label: tSources("tabs.docs"),
        active: isSourceRoute && activeSourceTab === "docs",
        icon: ClipboardDocumentListIcon,
      },
    ],
    [
      activeSourceTab,
      isSourceRoute,
      locale,
      pathname,
      sourceId,
      sources,
      tSources,
    ],
  );

  const assistantSubItems = useMemo(
    () => [
      {
        key: "agentic-chat",
        href: "/workspace/agent",
        label: tAssistant("title"),
        active: pathname.startsWith("/workspace/agent"),
        icon: BoltIcon,
      },
      {
        key: "new-conversation",
        href: "/workspace/assistant",
        label: tCopilot("newConversation"),
        active: pathname === "/workspace/assistant",
        icon: PlusIcon,
      },
      ...threads.slice(0, 5).map((thread) => {
        const href = `/workspace/assistant/${encodeURIComponent(thread.id)}`;
        return {
          key: thread.id,
          href,
          label: thread.title,
          active: pathname === `/workspace/assistant/${thread.id}`,
          icon: ChatBubbleLeftIcon,
        };
      }),
    ],
    [pathname, tAssistant, tCopilot, threads],
  );

  return (
    <nav aria-label={tWs("menuLabel")} className="flex flex-col gap-1">
      <NavMenuLink
        href="/workspace"
        label={tWs("tabs.overview")}
        icon={HomeIcon}
        active={isOverview}
        onNavigate={onNavigate}
      />

      <NavMenuSection
        label={tWs("tabs.pages")}
        icon={RectangleStackIcon}
        active={isPagesRoute}
        defaultOpen
        items={pageSubItems}
        onNavigate={onNavigate}
        action={
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="w-full justify-start"
            onClick={() => {
              onNavigate?.();
              setCreatePageOpen(true);
            }}
          >
            <PlusIcon className="size-3.5" aria-hidden />
            <span>{tPages("create")}</span>
          </Button>
        }
      />

      <NavMenuSection
        label={tWs("tabs.source")}
        icon={GlobeAltIcon}
        active={isSourceRoute}
        defaultOpen={isSourceRoute}
        items={sourceSubItems}
        onNavigate={onNavigate}
      />

      <NavMenuSection
        label={tWs("tabs.assistant")}
        icon={ChatBubbleLeftIcon}
        active={isAssistantRoute}
        defaultOpen={isAssistantRoute || threads.length > 0}
        items={assistantSubItems}
        onNavigate={onNavigate}
      />

      <NavMenuLink
        href="/workspace/settings"
        label={tWs("tabs.settings")}
        icon={Cog6ToothIcon}
        active={pathname.startsWith("/workspace/settings")}
        onNavigate={onNavigate}
      />
    </nav>
  );
}

function WorkspaceNavFooter({
  locale,
  onNavigate,
  onOpenLlmSettings,
  onOpenMcpSettings,
}: {
  locale: Locale;
  onNavigate?: () => void;
  onOpenLlmSettings: () => void;
  onOpenMcpSettings: () => void;
}) {
  const tWs = useTranslations("workspace");
  const tLlm = useTranslations("llmSettings");
  const tMcp = useTranslations("mcpSettings");
  const { user, handleLogout } = useWorkspace();

  return (
    <div className="flex w-full flex-col gap-3">
      <MenuPreferences locale={locale} onNavigate={onNavigate} />

      <div className="flex flex-col gap-2 border-t border-border/70 pt-3">
        {user ? (
          <div className="px-1">
            <p className="truncate text-xs font-medium text-foreground">
              {user.displayName}
            </p>
            <p
              dir="ltr"
              className="truncate text-start text-[11px] text-muted-foreground"
            >
              {user.email}
            </p>
          </div>
        ) : null}
        <Button
          type="button"
          variant="ghost"
          size="sm"
          className="w-full justify-start"
          onClick={() => {
            onNavigate?.();
            onOpenLlmSettings();
          }}
        >
          <Cog6ToothIcon className="size-4" aria-hidden />
          <span>{tLlm("menuItem")}</span>
        </Button>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          className="w-full justify-start"
          onClick={() => {
            onNavigate?.();
            onOpenMcpSettings();
          }}
        >
          <SlidersIcon className="size-4" aria-hidden />
          <span>{tMcp("menuItem")}</span>
        </Button>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          className="w-full justify-start"
          onClick={() => {
            onNavigate?.();
            void handleLogout();
          }}
        >
          <ArrowRightOnRectangleIcon className="size-4" aria-hidden />
          <span>{tWs("logout")}</span>
        </Button>
      </div>
    </div>
  );
}

export function WorkspaceShell({ children }: { children: ReactNode }) {
  const locale = useLocale() as Locale;
  const tBrand = useTranslations("brand");
  const tNav = useTranslations("nav");
  const tWs = useTranslations("workspace");
  const tPages = useTranslations("pages");
  const tSources = useTranslations("sources");
  const tCopilot = useTranslations("copilot");
  const tAssistant = useTranslations("assistant");
  const tSettings = useTranslations("settingsPage");
  const tCommon = useTranslations("common");
  const pathname = usePathname();
  const router = useRouter();

  const {
    user,
    loading,
    error,
    sources,
    activeSource,
    pages,
    copilotOpen,
    setCopilotOpen,
    createPageOpen,
    setCreatePageOpen,
    inspectorOpen,
    setInspectorOpen,
    createCustomPage,
  } = useWorkspace();

  const [menuOpen, setMenuOpen] = useState(false);
  const [activeSourceTab, setActiveSourceTab] =
    useState<SourceInspectorTab>("health");
  const [panelThreadId, setPanelThreadId] = useState<string | null>(null);
  const [newPageTitle, setNewPageTitle] = useState("");
  const [creating, setCreating] = useState(false);
  const [isDesktop, setIsDesktop] = useState(false);
  const [llmSettingsOpen, setLlmSettingsOpen] = useState(false);
  const [mcpSettingsOpen, setMcpSettingsOpen] = useState(false);

  useEffect(() => {
    const mq = window.matchMedia("(min-width: 1024px)");
    const sync = () => setIsDesktop(mq.matches);
    sync();
    mq.addEventListener("change", sync);
    return () => mq.removeEventListener("change", sync);
  }, []);

  const currentSource = useMemo(() => {
    const match = pathname.match(/^\/workspace\/sources\/([^/]+)/);
    if (match?.[1]) {
      const id = decodeURIComponent(match[1]);
      return sources.find((src) => src.id === id) ?? activeSource;
    }
    return activeSource;
  }, [activeSource, pathname, sources]);

  const sourceId = currentSource?.id ?? "fryto-prod";
  const isAgentRoute = pathname.startsWith("/workspace/agent");
  const isSettingsRoute = pathname.startsWith("/workspace/settings");
  const isCopilotFullBleed = pathname.startsWith("/workspace/assistant");
  const isAssistantRoute = isCopilotFullBleed || isAgentRoute;

  const handlePanelThreadChange = useCallback(
    (nextThreadId: string | null) => {
      setPanelThreadId(nextThreadId);
      if (isAssistantRoute || typeof window === "undefined") return;
      const params = new URLSearchParams(window.location.search);
      if (nextThreadId) {
        params.set("thread", nextThreadId);
      } else {
        params.delete("thread");
      }
      const query = params.toString();
      router.replace(query ? `${pathname}?${query}` : pathname, {
        scroll: false,
      });
    },
    [isAssistantRoute, pathname, router],
  );

  const shortSourceName = useMemo(() => {
    const raw =
      currentSource?.name[locale] ?? (locale === "fa" ? "فرایتو" : "Fryto");
    return raw.split(/\s*[—–-]\s*/)[0]?.trim() || raw;
  }, [currentSource?.name, locale]);

  const statusTone = useMemo(() => {
    const status = currentSource?.status ?? "snapshot_fallback";
    if (status === "live") {
      return {
        label: tWs("sourceStatus.live"),
        dotClass: "bg-status-success",
      };
    }
    if (status === "degraded" || status === "needs_reauth") {
      return {
        label: tWs("sourceStatus.degraded"),
        dotClass: "bg-destructive",
      };
    }
    return {
      label: tWs("sourceStatus.snapshot"),
      dotClass: "bg-status-warning",
    };
  }, [currentSource?.status, tWs]);

  const activeTabId = useMemo(() => {
    if (isAssistantRoute) return "assistant";
    if (
      pathname === "/workspace/pages" ||
      pathname.startsWith("/workspace/pages/")
    ) {
      return "pages";
    }
    if (pathname.startsWith("/workspace/sources")) return "source";
    return "overview";
  }, [isAssistantRoute, pathname]);

  const tabItems: MobileBottomTabItem[] = useMemo(
    () => [
      {
        id: "overview",
        href: "/workspace",
        label: tWs("tabs.overview"),
        icon: <HomeIcon className="size-5" aria-hidden />,
      },
      {
        id: "pages",
        href: "/workspace/pages",
        label: tWs("tabs.pages"),
        icon: <RectangleStackIcon className="size-5" aria-hidden />,
      },
      {
        id: "assistant",
        href: "/workspace/assistant",
        label: tWs("tabs.assistant"),
        icon: <BoltIcon className="size-5" aria-hidden />,
      },
      {
        id: "source",
        href: `/workspace/sources/${sourceId}`,
        label: tWs("tabs.source"),
        icon: <GlobeAltIcon className="size-5" aria-hidden />,
      },
    ],
    [sourceId, tWs],
  );

  async function handleCreatePage(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!newPageTitle.trim() || creating) return;
    setCreating(true);
    const created = await createCustomPage(newPageTitle);
    setCreating(false);
    if (created) {
      setNewPageTitle("");
      setCreatePageOpen(false);
      setMenuOpen(false);
      router.push(`/workspace/pages/${created.slug}`);
    }
  }

  const pageHeaderTitle = useMemo(() => {
    if (isSettingsRoute) return tSettings("title");
    if (isAgentRoute) return tAssistant("title");
    if (isAssistantRoute) return tCopilot("title");
    if (pathname.startsWith("/workspace/sources")) return tSources("title");
    if (pathname === "/workspace/pages") return tPages("title");
    if (pathname.startsWith("/workspace/pages/")) {
      const slug = decodeURIComponent(
        pathname.replace("/workspace/pages/", "").split("/")[0] ?? "",
      );
      return pages.find((page) => page.slug === slug)?.title ?? tPages("title");
    }
    return tWs("tabs.overview");
  }, [
    isAgentRoute,
    isAssistantRoute,
    isSettingsRoute,
    pages,
    pathname,
    tAssistant,
    tCopilot,
    tPages,
    tSettings,
    tSources,
    tWs,
  ]);

  const closeMenu = () => setMenuOpen(false);

  return (
    <div className="flex min-h-dvh w-full bg-muted/35 text-foreground">
      <Suspense fallback={null}>
        <WorkspaceQuerySync
          onSourceTabChange={setActiveSourceTab}
          onThreadParamChange={setPanelThreadId}
        />
      </Suspense>

      {/* Desktop NavRail (1024px+) — wrapped so NavRail's internal md:flex never conflicts */}
      <div className="sticky top-0 hidden h-dvh shrink-0 lg:flex">
        <NavRail
          className="h-dvh"
          brand={
            <div className="flex h-8 items-center gap-2 border-b border-border/70 px-1 pb-2">
              <ChartBarIcon
                className="size-5 shrink-0 text-primary"
                aria-hidden
              />
              <Link
                href="/workspace"
                className="truncate text-base font-semibold"
              >
                {tBrand("name")}
              </Link>
            </div>
          }
          footer={
            <WorkspaceNavFooter
              locale={locale}
              onOpenLlmSettings={() => setLlmSettingsOpen(true)}
              onOpenMcpSettings={() => setMcpSettingsOpen(true)}
            />
          }
        >
          <div className="px-1 py-2">
            <WorkspaceNavItems
              pathname={pathname}
              sourceId={sourceId}
              activeSourceTab={activeSourceTab}
            />
          </div>
        </NavRail>
      </div>

      {/* Main Column */}
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-30 flex h-14 items-center justify-between gap-2 border-b border-border/70 bg-background px-3 sm:px-4 lg:px-6">
          <div className="flex min-w-0 items-center gap-2">
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              className="shrink-0 lg:hidden"
              aria-label={tNav("openMenu")}
              aria-expanded={menuOpen}
              aria-controls="workspace-nav-sheet"
              onClick={() => setMenuOpen(true)}
            >
              <Bars3Icon className="size-5" aria-hidden />
            </Button>

            <h1 className="truncate text-base font-semibold tracking-tight text-foreground">
              {pageHeaderTitle}
            </h1>
          </div>

          <div className="flex shrink-0 items-center gap-1.5">
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="shrink-0"
              onClick={() => setInspectorOpen(true)}
              aria-label={`${shortSourceName} · ${statusTone.label}`}
            >
              <span
                aria-hidden="true"
                className={`size-1.5 shrink-0 rounded-full ${statusTone.dotClass}`}
              />
              <span>{shortSourceName}</span>
            </Button>

            {!isAssistantRoute && !isSettingsRoute ? (
              <Button
                type="button"
                variant={copilotOpen ? "secondary" : "outline"}
                size="sm"
                className="hidden lg:inline-flex"
                onClick={() => setCopilotOpen(!copilotOpen)}
              >
                <ChatBubbleLeftIcon className="size-4" aria-hidden />
                <span>{tWs("tabs.assistant")}</span>
              </Button>
            ) : null}
          </div>
        </header>

        <div className="flex min-w-0 flex-1">
          <main
            className={
              isCopilotFullBleed
                ? "min-w-0 flex-1 overflow-hidden p-0"
                : "min-w-0 flex-1 px-3.5 py-3 pb-24 sm:px-6 sm:py-5 lg:pb-8"
            }
          >
            <div
              className={
                isCopilotFullBleed
                  ? "h-[calc(100dvh-7rem-env(safe-area-inset-bottom,0px))] w-full lg:h-[calc(100dvh-3.5rem)]"
                  : isAgentRoute
                    ? "mx-auto w-full max-w-7xl"
                    : "mx-auto w-full max-w-6xl"
              }
            >
              {!error && (loading || !user) ? (
                <div className="flex min-h-[50dvh] items-center justify-center p-6 text-sm text-muted-foreground">
                  {tCommon("loading")}
                </div>
              ) : (
                children
              )}
            </div>
          </main>

          {/* Desktop docked Copilot side panel (hidden on dedicated /workspace/assistant and /workspace/settings routes) */}
          {copilotOpen && isDesktop && !isAssistantRoute && !isSettingsRoute ? (
            <aside className="sticky top-14 hidden h-[calc(100dvh-3.5rem)] w-[380px] shrink-0 border-s border-border lg:flex lg:flex-col">
              <CopilotPanel
                variant="panel"
                threadId={panelThreadId}
                onThreadChange={handlePanelThreadChange}
                onClose={() => setCopilotOpen(false)}
              />
            </aside>
          ) : null}
        </div>
      </div>

      {/* Hamburger navigation drawer (Mobile & Tablet < 1024px) */}
      <Sheet open={menuOpen} onOpenChange={setMenuOpen}>
        <SheetContent
          id="workspace-nav-sheet"
          side="start"
          closeLabel={tCommon("close")}
          className="flex w-72 max-w-[85vw] flex-col gap-0 p-0 lg:hidden"
        >
          <SheetHeader className="border-b border-border/70 px-4 py-3.5">
            <SheetTitle className="flex items-center gap-2">
              <ChartBarIcon
                className="size-5 shrink-0 text-primary"
                aria-hidden
              />
              <span className="text-base font-semibold">{tBrand("name")}</span>
            </SheetTitle>
          </SheetHeader>

          <div className="min-h-0 flex-1 overflow-y-auto px-3 py-4">
            <WorkspaceNavItems
              pathname={pathname}
              sourceId={sourceId}
              activeSourceTab={activeSourceTab}
              onNavigate={closeMenu}
            />
          </div>

          <SheetFooter className="border-t border-border/70 px-4 py-4">
            <WorkspaceNavFooter
              locale={locale}
              onNavigate={closeMenu}
              onOpenLlmSettings={() => setLlmSettingsOpen(true)}
              onOpenMcpSettings={() => setMcpSettingsOpen(true)}
            />
          </SheetFooter>
        </SheetContent>
      </Sheet>

      {/* Mobile & tablet bottom tab bar (all tabs are persistent routes) */}
      <div className="lg:hidden">
        <MobileBottomTabBar
          items={tabItems}
          activeId={activeTabId}
          linkComponent={MobileTabLink}
          aria-label={tWs("menuLabel")}
        />
      </div>

      {/* Desktop Source Inspector quick slide-over with full-page link */}
      <Sheet open={inspectorOpen} onOpenChange={setInspectorOpen}>
        <SheetContent
          side="end"
          showCloseButton={false}
          closeLabel={tCommon("close")}
          className="flex w-full max-w-lg flex-col gap-0 overflow-y-auto p-0"
        >
          <SheetHeader className="flex flex-row items-center justify-between gap-2 border-b border-border/60">
            <SheetTitle className="min-w-0 truncate">
              {tSources("title")}
            </SheetTitle>
            <div className="flex shrink-0 items-center gap-1">
              <Button
                asChild
                variant="ghost"
                size="sm"
                onClick={() => setInspectorOpen(false)}
              >
                <Link
                  href={`/workspace/sources/${sourceId}?tab=${activeSourceTab}`}
                >
                  <ExternalLinkIcon className="size-3.5" aria-hidden />
                  <span>{tSources("openFullPage")}</span>
                </Link>
              </Button>
              <SheetClose asChild>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-sm"
                  aria-label={tCommon("close")}
                >
                  <XMarkIcon className="size-4" aria-hidden />
                </Button>
              </SheetClose>
            </div>
          </SheetHeader>
          <div className="p-4 pb-6">
            <SourceInspectorView sourceId={sourceId} />
          </div>
        </SheetContent>
      </Sheet>

      {/* LLM Settings Dialog */}
      <LlmSettingsDialog
        open={llmSettingsOpen}
        onOpenChange={setLlmSettingsOpen}
      />

      {/* MCP Servers Dialog */}
      <McpSettingsDialog
        open={mcpSettingsOpen}
        onOpenChange={setMcpSettingsOpen}
      />

      {/* Create Page Modal */}
      <ResponsiveSheet
        open={createPageOpen}
        onOpenChange={setCreatePageOpen}
        presentation="modal"
        title={tPages("createTitle")}
        description={tPages("createDescription")}
        closeLabel={tCommon("close")}
        className="sm:max-w-md"
        footer={
          <div className="flex flex-col-reverse gap-2 px-1 sm:flex-row sm:justify-end">
            <Button
              type="button"
              variant="outline"
              onClick={() => setCreatePageOpen(false)}
              disabled={creating}
            >
              {tPages("cancel")}
            </Button>
            <Button
              type="submit"
              form="create-page-form"
              disabled={!newPageTitle.trim() || creating}
            >
              {creating ? tPages("create") : tPages("confirmCreate")}
            </Button>
          </div>
        }
      >
        <form
          id="create-page-form"
          onSubmit={handleCreatePage}
          className="flex flex-col gap-2"
        >
          <Label htmlFor="new-page-title">{tPages("nameLabel")}</Label>
          <Input
            id="new-page-title"
            value={newPageTitle}
            onChange={(event) => setNewPageTitle(event.target.value)}
            placeholder={tPages("namePlaceholder")}
            disabled={creating}
            autoFocus
          />
        </form>
      </ResponsiveSheet>
    </div>
  );
}
