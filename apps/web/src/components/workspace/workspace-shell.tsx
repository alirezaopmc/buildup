"use client";

import type { Locale } from "@buildup/shared";
import {
  Button,
  Field,
  FieldMessage,
  Input,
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
  Spinner,
} from "@manovaspace/ui";
import { ResponsiveSheet } from "@manovaspace/ui/experimental";
import {
  ArrowRightOnRectangleIcon,
  Bars3Icon,
  BoltIcon,
  ChartBarIcon,
  Cog6ToothIcon,
  ExternalLinkIcon,
  GlobeAltIcon,
  HomeIcon,
  PaintBrushIcon,
  PlusIcon,
  RectangleStackIcon,
  XMarkIcon,
} from "@manovaspace/ui/icons";
import { useSearchParams } from "next/navigation";
import { useLocale, useTranslations } from "next-intl";
import {
  type FormEvent,
  type ReactNode,
  Suspense,
  useEffect,
  useMemo,
  useState,
} from "react";

import { MenuPreferences } from "@/components/layout/menu-preferences";
import {
  NavMenuLink,
  NavMenuSection,
  NavMenuSubAction,
} from "@/components/layout/nav-menu-section";
import { Link, usePathname, useRouter } from "@/i18n/navigation";
import { safeDecodePathSegment } from "@/lib/source-prompts";

import { AddSourceDialog } from "./add-source-dialog";
import { LlmSettingsDialog } from "./llm-settings-dialog";
import {
  isSourceInspectorTab,
  type SourceInspectorTab,
  SourceInspectorView,
} from "./source-inspector-view";
import { useWorkspace } from "./workspace-context";

function WorkspaceQuerySync({
  onSourceTabChange,
}: {
  onSourceTabChange: (tab: SourceInspectorTab) => void;
}) {
  const searchParams = useSearchParams();
  const rawTab = searchParams.get("tab");

  useEffect(() => {
    onSourceTabChange(isSourceInspectorTab(rawTab) ? rawTab : "health");
  }, [onSourceTabChange, rawTab]);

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

function isPagesPath(pathname: string) {
  return (
    pathname === "/workspace/pages" || pathname.startsWith("/workspace/pages/")
  );
}

function getRouteSegmentAfter(pathname: string, prefix: string): string | null {
  if (!pathname.startsWith(prefix)) return null;
  const raw = pathname.slice(prefix.length).split("/")[0] ?? "";
  return raw ? safeDecodePathSegment(raw) : null;
}

function WorkspaceNavItems({
  pathname,
  locale,
  onNavigate,
}: {
  pathname: string;
  locale: Locale;
  onNavigate?: () => void;
}) {
  const tWs = useTranslations("workspace");
  const tPages = useTranslations("pages");
  const tSources = useTranslations("sources");
  const tAssistant = useTranslations("assistant");
  const tDemoAgent = useTranslations("demoAgent");
  const { sources, pages, setCreatePageOpen, setAddSourceOpen } =
    useWorkspace();

  const isOverview = pathname === "/workspace";
  const isPagesRoute = isPagesPath(pathname);
  const isSourceRoute = pathname.startsWith("/workspace/sources");
  const isAssistantRoute =
    pathname.startsWith("/workspace/agent") ||
    pathname.startsWith("/workspace/assistant");
  const isDemoAgentRoute = pathname.startsWith("/workspace/demo-agent");
  const activePageSlug = getRouteSegmentAfter(pathname, "/workspace/pages/");
  const activeSourceRouteId = getRouteSegmentAfter(
    pathname,
    "/workspace/sources/",
  );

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
      ...pages.map((page) => ({
        key: page.id,
        href: `/workspace/pages/${page.slug}`,
        label: page.title,
        badge: page.widgets.length,
        active: activePageSlug === page.slug,
        icon: page.isDefault ? HomeIcon : RectangleStackIcon,
      })),
    ],
    [activePageSlug, pages, pathname, tPages],
  );

  const sourceSubItems = useMemo(
    () => [
      {
        key: "all-sources",
        href: "/workspace/sources",
        label: tSources("allSources"),
        badge: sources.length,
        active: pathname === "/workspace/sources",
        icon: GlobeAltIcon,
      },
      ...sources.map((source) => ({
        key: source.id,
        href: `/workspace/sources/${encodeURIComponent(source.id)}`,
        label: source.name[locale],
        active: activeSourceRouteId === source.id,
        icon: GlobeAltIcon,
      })),
    ],
    [activeSourceRouteId, locale, pathname, sources, tSources],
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

      <NavMenuLink
        href="/workspace/agent"
        label={tAssistant("title")}
        icon={BoltIcon}
        active={isAssistantRoute}
        onNavigate={onNavigate}
      />

      <NavMenuLink
        href="/workspace/demo-agent"
        label={tDemoAgent("navLabel")}
        icon={PaintBrushIcon}
        active={isDemoAgentRoute}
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
          <NavMenuSubAction
            label={tPages("create")}
            icon={PlusIcon}
            onClick={() => {
              onNavigate?.();
              setCreatePageOpen(true);
            }}
          />
        }
      />

      <NavMenuSection
        label={tWs("tabs.source")}
        icon={GlobeAltIcon}
        active={isSourceRoute}
        defaultOpen={isSourceRoute}
        items={sourceSubItems}
        onNavigate={onNavigate}
        action={
          <NavMenuSubAction
            label={tSources("addSource")}
            icon={PlusIcon}
            onClick={() => {
              onNavigate?.();
              setAddSourceOpen(true);
            }}
          />
        }
      />
    </nav>
  );
}

function WorkspaceNavFooter({
  locale,
  onNavigate,
  onOpenLlmSettings,
}: {
  locale: Locale;
  onNavigate?: () => void;
  onOpenLlmSettings: () => void;
}) {
  const tWs = useTranslations("workspace");
  const tLlm = useTranslations("llmSettings");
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
            {user.email ? (
              <p className="truncate text-start text-[11px] text-muted-foreground">
                <span dir="ltr">{user.email}</span>
              </p>
            ) : null}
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
  const tAssistant = useTranslations("assistant");
  const tDemoAgent = useTranslations("demoAgent");
  const tCommon = useTranslations("common");
  const pathname = usePathname();
  const router = useRouter();

  const {
    user,
    loading,
    error,
    activeSource,
    sources,
    pages,
    createPageOpen,
    setCreatePageOpen,
    addSourceOpen,
    setAddSourceOpen,
    llmSettingsOpen,
    setLlmSettingsOpen,
    inspectorOpen,
    setInspectorOpen,
    createCustomPage,
  } = useWorkspace();

  const [menuOpen, setMenuOpen] = useState(false);
  const [activeSourceTab, setActiveSourceTab] =
    useState<SourceInspectorTab>("health");
  const [newPageTitle, setNewPageTitle] = useState("");
  const [newPageError, setNewPageError] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);

  const isAssistantRoute =
    pathname.startsWith("/workspace/agent") ||
    pathname.startsWith("/workspace/assistant");
  const isDemoAgentRoute = pathname.startsWith("/workspace/demo-agent");
  const isFullHeightChatRoute = isAssistantRoute || isDemoAgentRoute;

  const shortSourceName = useMemo(() => {
    if (!activeSource) return null;
    const raw = activeSource.name[locale];
    return raw.split(/\s*[—–-]\s*/)[0]?.trim() || raw;
  }, [activeSource, locale]);

  const statusTone = useMemo(() => {
    const status = activeSource?.status;
    if (status === "live") {
      return {
        label: tWs("sourceStatus.live"),
        dotClass: "bg-status-success",
      };
    }
    if (status === "degraded") {
      return {
        label: tWs("sourceStatus.degraded"),
        dotClass: "bg-destructive",
      };
    }
    if (status === "needs_reauth") {
      return {
        label: tWs("sourceStatus.needsReauth"),
        dotClass: "bg-destructive",
      };
    }
    if (status === "snapshot_fallback") {
      return {
        label: tWs("sourceStatus.snapshot"),
        dotClass: "bg-status-warning",
      };
    }
    return {
      label: tWs("sourceStatus.configured"),
      dotClass: "bg-muted-foreground",
    };
  }, [activeSource?.status, tWs]);

  const isPagesRoute = isPagesPath(pathname);
  const activeTabId = useMemo(() => {
    if (isFullHeightChatRoute) return "assistant";
    if (isPagesRoute) return "pages";
    if (pathname.startsWith("/workspace/sources")) return "source";
    if (pathname.startsWith("/workspace/settings")) return "";
    return "overview";
  }, [isFullHeightChatRoute, isPagesRoute, pathname]);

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
        href: "/workspace/agent",
        label: tWs("tabs.assistant"),
        icon: <BoltIcon className="size-5" aria-hidden />,
      },
      {
        id: "source",
        href: "/workspace/sources",
        label: tWs("tabs.source"),
        icon: <GlobeAltIcon className="size-5" aria-hidden />,
      },
    ],
    [tWs],
  );

  function resetCreatePageModal() {
    setNewPageTitle("");
    setNewPageError(null);
  }

  async function handleCreatePage(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (creating) return;
    if (!newPageTitle.trim()) {
      setNewPageError(tPages("namePlaceholder"));
      return;
    }
    setNewPageError(null);
    setCreating(true);
    const created = await createCustomPage(newPageTitle);
    setCreating(false);
    if (created) {
      resetCreatePageModal();
      setCreatePageOpen(false);
      setMenuOpen(false);
      router.push(`/workspace/pages/${created.slug}`);
    }
  }

  const pageHeaderTitle = useMemo(() => {
    if (isDemoAgentRoute) return tDemoAgent("title");
    if (isAssistantRoute) return tAssistant("title");
    if (pathname.startsWith("/workspace/settings")) {
      return tWs("tabs.settings");
    }
    if (pathname === "/workspace/sources") return tSources("title");
    if (pathname.startsWith("/workspace/sources/")) {
      const sourceId = getRouteSegmentAfter(pathname, "/workspace/sources/");
      const match = sourceId
        ? sources.find((source) => source.id === sourceId)
        : undefined;
      return match ? match.name[locale] : tSources("title");
    }
    if (pathname === "/workspace/pages") return tPages("title");
    if (pathname.startsWith("/workspace/pages/")) {
      const slug = getRouteSegmentAfter(pathname, "/workspace/pages/");
      return (
        (slug ? pages.find((page) => page.slug === slug)?.title : undefined) ??
        tPages("title")
      );
    }
    return tWs("tabs.overview");
  }, [
    isAssistantRoute,
    isDemoAgentRoute,
    locale,
    pages,
    pathname,
    sources,
    tAssistant,
    tDemoAgent,
    tPages,
    tSources,
    tWs,
  ]);

  const closeMenu = () => setMenuOpen(false);

  return (
    <div className="flex min-h-dvh w-full bg-background text-foreground">
      <Suspense fallback={null}>
        <WorkspaceQuerySync onSourceTabChange={setActiveSourceTab} />
      </Suspense>

      {/* Desktop NavRail (1024px+) */}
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
            />
          }
        >
          <div className="px-1 py-2">
            <WorkspaceNavItems pathname={pathname} locale={locale} />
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
            {activeSource && shortSourceName ? (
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
                  className={`size-2 shrink-0 rounded-full ${statusTone.dotClass}`}
                />
                <span className="max-w-32 truncate" dir="auto">
                  {shortSourceName}
                </span>
              </Button>
            ) : (
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="shrink-0"
                onClick={() => setAddSourceOpen(true)}
              >
                <PlusIcon className="size-4" aria-hidden />
                <span>{tSources("addSource")}</span>
              </Button>
            )}

            {!isFullHeightChatRoute ? (
              <Button
                asChild
                variant="outline"
                size="sm"
                className="hidden lg:inline-flex"
              >
                <Link href="/workspace/agent">
                  <BoltIcon className="size-4" aria-hidden />
                  <span>{tWs("tabs.assistant")}</span>
                </Link>
              </Button>
            ) : null}
          </div>
        </header>

        <div className="flex min-w-0 flex-1">
          <main
            className={
              isFullHeightChatRoute
                ? "min-w-0 flex-1 overflow-hidden p-0"
                : "min-w-0 flex-1 px-3.5 py-3 pb-24 sm:px-6 sm:py-5 lg:pb-8"
            }
          >
            <div
              className={
                isFullHeightChatRoute
                  ? "h-[calc(100dvh-7rem-env(safe-area-inset-bottom,0px))] w-full lg:h-[calc(100dvh-3.5rem)]"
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
        </div>
      </div>

      {/* Hamburger navigation drawer (Mobile & Tablet < 1024px) */}
      <Sheet open={menuOpen} onOpenChange={setMenuOpen}>
        <SheetContent
          id="workspace-nav-sheet"
          side="start"
          closeLabel={tCommon("close")}
          className="flex w-full max-w-none flex-col gap-0 p-0 sm:max-w-none lg:hidden"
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
              locale={locale}
              onNavigate={closeMenu}
            />
          </div>

          <SheetFooter className="border-t border-border/70 px-4 py-4">
            <WorkspaceNavFooter
              locale={locale}
              onNavigate={closeMenu}
              onOpenLlmSettings={() => setLlmSettingsOpen(true)}
            />
          </SheetFooter>
        </SheetContent>
      </Sheet>

      {/* Mobile & tablet bottom tab bar */}
      <div className="lg:hidden">
        <MobileBottomTabBar
          items={tabItems}
          activeId={activeTabId}
          linkComponent={MobileTabLink}
          aria-label={tWs("menuLabel")}
        />
      </div>

      {/* Desktop Source Inspector quick slide-over */}
      {activeSource ? (
        <Sheet
          open={inspectorOpen}
          onOpenChange={(open) => {
            setInspectorOpen(open);
            if (!open && !pathname.startsWith("/workspace/sources/")) {
              const params = new URLSearchParams(
                typeof window !== "undefined" ? window.location.search : "",
              );
              if (params.has("tab")) {
                params.delete("tab");
                const query = params.toString();
                router.replace(query ? `${pathname}?${query}` : pathname, {
                  scroll: false,
                });
              }
            }
          }}
        >
          <SheetContent
            side="end"
            showCloseButton={false}
            closeLabel={tCommon("close")}
            className="flex w-full max-w-lg flex-col gap-0 overflow-y-auto p-0"
          >
            <SheetHeader className="flex flex-row items-center justify-between gap-2 border-b border-border/70">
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
                    href={`/workspace/sources/${encodeURIComponent(activeSource.id)}?tab=${activeSourceTab}`}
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
              <SourceInspectorView
                sourceId={activeSource.id}
                syncTabWithUrl
                onTabChange={setActiveSourceTab}
              />
            </div>
          </SheetContent>
        </Sheet>
      ) : null}

      {/* Add Source Modal */}
      <AddSourceDialog open={addSourceOpen} onOpenChange={setAddSourceOpen} />

      {/* LLM Settings Dialog */}
      <LlmSettingsDialog
        open={llmSettingsOpen}
        onOpenChange={setLlmSettingsOpen}
      />

      {/* Create Page Modal */}
      <ResponsiveSheet
        open={createPageOpen}
        onOpenChange={(next) => {
          if (!creating) {
            setCreatePageOpen(next);
            if (!next) resetCreatePageModal();
          }
        }}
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
              onClick={() => {
                resetCreatePageModal();
                setCreatePageOpen(false);
              }}
              disabled={creating}
            >
              {tPages("cancel")}
            </Button>
            <Button
              type="submit"
              form="create-page-form"
              disabled={!newPageTitle.trim() || creating}
            >
              {creating ? (
                <>
                  <Spinner size="sm" decorative />
                  <span>{tCommon("saving")}</span>
                </>
              ) : (
                <span>{tPages("confirmCreate")}</span>
              )}
            </Button>
          </div>
        }
      >
        <form
          id="create-page-form"
          onSubmit={handleCreatePage}
          noValidate
          className="flex flex-col gap-1.5"
        >
          <Field label={tPages("nameLabel")} htmlFor="new-page-title" required>
            <Input
              id="new-page-title"
              value={newPageTitle}
              aria-invalid={Boolean(newPageError) || undefined}
              onChange={(event) => {
                setNewPageTitle(event.target.value);
                if (newPageError) setNewPageError(null);
              }}
              placeholder={tPages("namePlaceholder")}
              disabled={creating}
              autoFocus
            />
          </Field>
          {newPageError ? (
            <FieldMessage variant="error">{newPageError}</FieldMessage>
          ) : null}
        </form>
      </ResponsiveSheet>
    </div>
  );
}
