"use client";

import type { Locale } from "@buildup/shared";
import {
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Input,
  Label,
  MobileBottomTabBar,
  type MobileBottomTabItem,
  type MobileBottomTabLinkProps,
  Row,
  RowList,
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
  ThemeSwitcher,
  useTheme,
} from "@manovaspace/ui";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@manovaspace/ui/experimental";
import {
  ArrowRightOnRectangleIcon,
  BoltIcon,
  ChartBarIcon,
  ChatBubbleLeftIcon,
  ChevronUpDownIcon,
  Cog6ToothIcon,
  GlobeAltIcon,
  HomeIcon,
  MoonIcon,
  MoreHorizontalIcon,
  PlusIcon,
  RectangleStackIcon,
  SunIcon,
  UserIcon,
} from "@manovaspace/ui/icons";
import { useLocale, useTranslations } from "next-intl";
import {
  type FormEvent,
  type ReactNode,
  useEffect,
  useMemo,
  useState,
} from "react";

import { LocaleSwitcher } from "@/components/layout/locale-switcher";
import { Link, usePathname, useRouter } from "@/i18n/navigation";

import { CopilotPanel } from "./copilot-panel";
import { LlmSettingsDialog } from "./llm-settings-dialog";
import { SourceInspectorView } from "./source-inspector-view";
import { useWorkspace } from "./workspace-context";

function MobileTabLink({
  href,
  className,
  children: linkChildren,
  "aria-current": ariaCurrent,
}: MobileBottomTabLinkProps) {
  const { setPagesSheetOpen } = useWorkspace();

  if (href === "#pages") {
    return (
      <button
        type="button"
        className={className}
        onClick={() => setPagesSheetOpen(true)}
      >
        {linkChildren}
      </button>
    );
  }
  return (
    <Link href={href} className={className} aria-current={ariaCurrent}>
      {linkChildren}
    </Link>
  );
}

export function WorkspaceShell({ children }: { children: ReactNode }) {
  const locale = useLocale() as Locale;
  const tBrand = useTranslations("brand");
  const tTheme = useTranslations("theme");
  const tWs = useTranslations("workspace");
  const tPages = useTranslations("pages");
  const tSources = useTranslations("sources");
  const tLlm = useTranslations("llmSettings");
  const pathname = usePathname();
  const router = useRouter();
  const { resolvedTheme, setTheme } = useTheme();

  const {
    user,
    activeSource,
    pages,
    copilotOpen,
    setCopilotOpen,
    pagesSheetOpen,
    setPagesSheetOpen,
    createPageOpen,
    setCreatePageOpen,
    inspectorOpen,
    setInspectorOpen,
    createCustomPage,
    handleLogout,
  } = useWorkspace();

  const [newPageTitle, setNewPageTitle] = useState("");
  const [creating, setCreating] = useState(false);
  const [isDesktop, setIsDesktop] = useState(false);
  const [llmSettingsOpen, setLlmSettingsOpen] = useState(false);

  useEffect(() => {
    const mq = window.matchMedia("(min-width: 1024px)");
    const sync = () => setIsDesktop(mq.matches);
    sync();
    mq.addEventListener("change", sync);
    return () => mq.removeEventListener("change", sync);
  }, []);

  const sourceId = activeSource?.id ?? "fryto-prod";
  const customPages = useMemo(
    () => pages.filter((page) => !page.isDefault),
    [pages],
  );

  const shortSourceName = useMemo(() => {
    const raw =
      activeSource?.name[locale] ?? (locale === "fa" ? "فرایتو" : "Fryto");
    return raw.split(/\s*[—–-]\s*/)[0]?.trim() || raw;
  }, [activeSource?.name, locale]);

  const statusTone = useMemo(() => {
    const status = activeSource?.status ?? "snapshot_fallback";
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
  }, [activeSource?.status, tWs]);

  const activeTabId = useMemo(() => {
    if (pathname.startsWith("/workspace/assistant")) return "assistant";
    if (pathname.startsWith("/workspace/pages")) return "pages";
    if (pathname.startsWith("/workspace/sources")) return "source";
    return "overview";
  }, [pathname]);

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
        href: "#pages",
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
      setPagesSheetOpen(false);
      router.push(`/workspace/pages/${created.slug}`);
    }
  }

  const pageHeaderTitle = useMemo(() => {
    if (pathname.startsWith("/workspace/assistant"))
      return tWs("tabs.assistant");
    if (pathname.startsWith("/workspace/sources")) return tSources("title");
    if (pathname.startsWith("/workspace/pages/")) {
      const slug = decodeURIComponent(
        pathname.replace("/workspace/pages/", "").split("/")[0] ?? "",
      );
      return pages.find((page) => page.slug === slug)?.title ?? tPages("title");
    }
    return tWs("tabs.overview");
  }, [pages, pathname, tPages, tSources, tWs]);

  return (
    <div className="flex min-h-dvh w-full bg-muted/35 text-foreground">
      {/* Desktop NavRail */}
      <aside className="sticky top-0 hidden h-dvh w-60 shrink-0 flex-col border-e border-border bg-sidebar lg:flex">
        <div className="flex h-14 items-center gap-2 border-b border-border px-4">
          <ChartBarIcon className="size-5 text-primary" aria-hidden />
          <Link href="/workspace" className="text-base font-semibold">
            {tBrand("name")}
          </Link>
        </div>

        <nav
          aria-label={tWs("menuLabel")}
          className="flex min-h-0 flex-1 flex-col gap-5 overflow-y-auto px-3 py-4"
        >
          <div className="flex flex-col gap-1">
            <Button
              asChild
              variant={pathname === "/workspace" ? "secondary" : "ghost"}
              className="w-full justify-start"
            >
              <Link href="/workspace">
                <HomeIcon className="size-4" aria-hidden />
                <span>{tWs("tabs.overview")}</span>
              </Link>
            </Button>
            <Button
              asChild
              variant={
                pathname.startsWith("/workspace/assistant")
                  ? "secondary"
                  : "ghost"
              }
              className="w-full justify-start"
            >
              <Link href="/workspace/assistant">
                <BoltIcon className="size-4" aria-hidden />
                <span>{tWs("tabs.assistant")}</span>
              </Link>
            </Button>
            <Button
              asChild
              variant={
                pathname.startsWith("/workspace/sources")
                  ? "secondary"
                  : "ghost"
              }
              className="w-full justify-start"
            >
              <Link href={`/workspace/sources/${sourceId}`}>
                <GlobeAltIcon className="size-4" aria-hidden />
                <span>{tWs("tabs.source")}</span>
              </Link>
            </Button>
          </div>

          <div className="flex flex-col gap-1.5">
            <div className="flex items-center justify-between px-2">
              <span className="text-xs font-medium text-muted-foreground">
                {tWs("tabs.pages")}
              </span>
              <Button
                type="button"
                variant="ghost"
                size="icon-sm"
                aria-label={tPages("create")}
                onClick={() => setCreatePageOpen(true)}
              >
                <PlusIcon className="size-3.5" aria-hidden />
              </Button>
            </div>
            {customPages.map((page) => {
              const href = `/workspace/pages/${page.slug}`;
              return (
                <Button
                  key={page.id}
                  asChild
                  variant={pathname === href ? "secondary" : "ghost"}
                  size="sm"
                  className="w-full justify-start"
                >
                  <Link href={href}>
                    <RectangleStackIcon
                      className="size-4 shrink-0"
                      aria-hidden
                    />
                    <span className="truncate">{page.title}</span>
                  </Link>
                </Button>
              );
            })}
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="mt-1 w-full justify-start"
              onClick={() => setCreatePageOpen(true)}
            >
              <PlusIcon className="size-4" aria-hidden />
              <span>{tPages("create")}</span>
            </Button>
          </div>
        </nav>

        <div className="border-t border-border p-3">
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button
                type="button"
                variant="ghost"
                className="w-full justify-between"
              >
                <span className="flex min-w-0 items-center gap-2">
                  <UserIcon className="size-4 shrink-0" aria-hidden />
                  <span className="truncate">
                    {user?.displayName ?? tWs("menuLabel")}
                  </span>
                </span>
                <ChevronUpDownIcon className="size-4 shrink-0" aria-hidden />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start" side="top">
              {user ? (
                <>
                  <DropdownMenuLabel>
                    <div className="flex min-w-0 flex-col gap-0.5">
                      <span className="truncate text-xs font-medium text-foreground">
                        {user.displayName}
                      </span>
                      <span
                        dir="ltr"
                        className="truncate text-start text-[11px] font-normal text-muted-foreground"
                      >
                        {user.email}
                      </span>
                    </div>
                  </DropdownMenuLabel>
                  <DropdownMenuSeparator />
                </>
              ) : null}
              <DropdownMenuItem onClick={() => setLlmSettingsOpen(true)}>
                <Cog6ToothIcon className="size-4" aria-hidden />
                <span>{tLlm("menuItem")}</span>
              </DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuItem onClick={() => void handleLogout()}>
                <ArrowRightOnRectangleIcon className="size-4" aria-hidden />
                <span>{tWs("logout")}</span>
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </aside>

      {/* Main Column */}
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-30 flex h-14 items-center justify-between gap-2 border-b border-border/70 bg-background/95 px-4 backdrop-blur lg:px-6">
          <div className="flex min-w-0 items-center gap-2">
            <h1 className="truncate text-base font-semibold tracking-tight text-foreground">
              {pageHeaderTitle}
            </h1>
            <button
              type="button"
              onClick={() => setInspectorOpen(true)}
              className="inline-flex shrink-0 items-center gap-1.5 rounded-full border border-border/70 bg-card px-2.5 py-1 text-[11px] font-medium text-foreground transition-colors hover:bg-muted"
              aria-label={`${shortSourceName} · ${statusTone.label}`}
            >
              <span
                aria-hidden="true"
                className={`size-1.5 shrink-0 rounded-full ${statusTone.dotClass}`}
              />
              <span>{shortSourceName}</span>
            </button>
          </div>

          <div className="flex shrink-0 items-center gap-1.5">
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

            <div className="hidden items-center gap-1.5 sm:flex">
              <Button
                type="button"
                variant="ghost"
                size="icon-sm"
                className="lg:hidden"
                aria-label={tLlm("menuItem")}
                onClick={() => setLlmSettingsOpen(true)}
              >
                <Cog6ToothIcon className="size-4" aria-hidden />
              </Button>
              <LocaleSwitcher locale={locale} />
              <ThemeSwitcher
                variant="toggle"
                labels={{
                  toLight: tTheme("toLight"),
                  toDark: tTheme("toDark"),
                  ariaLabel: tTheme("label"),
                }}
              />
            </div>

            <div className="sm:hidden">
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon-sm"
                    aria-label={tWs("menuLabel")}
                  >
                    <MoreHorizontalIcon className="size-5" aria-hidden />
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end">
                  <DropdownMenuItem onClick={() => setLlmSettingsOpen(true)}>
                    <Cog6ToothIcon className="size-4" aria-hidden />
                    <span>{tLlm("menuItem")}</span>
                  </DropdownMenuItem>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem
                    onClick={() =>
                      setTheme(resolvedTheme === "dark" ? "light" : "dark")
                    }
                  >
                    {resolvedTheme === "dark" ? (
                      <SunIcon className="size-4" aria-hidden />
                    ) : (
                      <MoonIcon className="size-4" aria-hidden />
                    )}
                    <span>
                      {resolvedTheme === "dark"
                        ? tTheme("light")
                        : tTheme("dark")}
                    </span>
                  </DropdownMenuItem>
                  <DropdownMenuItem
                    onClick={() =>
                      router.replace(pathname, {
                        locale: locale === "fa" ? "en" : "fa",
                      })
                    }
                  >
                    <GlobeAltIcon className="size-4" aria-hidden />
                    <span>{locale === "fa" ? "English" : "فارسی"}</span>
                  </DropdownMenuItem>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem onClick={() => void handleLogout()}>
                    <ArrowRightOnRectangleIcon className="size-4" aria-hidden />
                    <span>{tWs("logout")}</span>
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            </div>
          </div>
        </header>

        <div className="flex min-w-0 flex-1">
          <main className="min-w-0 flex-1 px-3.5 py-3 pb-24 sm:px-6 sm:py-5 lg:pb-8">
            <div className="mx-auto w-full max-w-6xl">{children}</div>
          </main>

          {/* Desktop docked Copilot side panel */}
          {copilotOpen && isDesktop ? (
            <aside className="sticky top-14 hidden h-[calc(100dvh-3.5rem)] w-[380px] shrink-0 border-s border-border lg:flex lg:flex-col">
              <CopilotPanel onClose={() => setCopilotOpen(false)} />
            </aside>
          ) : null}
        </div>
      </div>

      {/* Mobile bottom tab bar */}
      <div className="lg:hidden">
        <MobileBottomTabBar
          items={tabItems}
          activeId={activeTabId}
          linkComponent={MobileTabLink}
          aria-label={tWs("menuLabel")}
        />
      </div>

      {/* Mobile Copilot Fullscreen Sheet */}
      <Sheet
        open={copilotOpen && !isDesktop}
        onOpenChange={(open) => setCopilotOpen(open)}
      >
        <SheetContent
          side="bottom"
          showCloseButton={false}
          className="inset-0 h-dvh max-h-dvh w-full gap-0 p-0 lg:hidden"
        >
          <SheetHeader className="sr-only">
            <SheetTitle>{tWs("tabs.assistant")}</SheetTitle>
          </SheetHeader>
          <CopilotPanel onClose={() => setCopilotOpen(false)} />
        </SheetContent>
      </Sheet>

      {/* Pages quick switcher sheet (Mobile) */}
      <Sheet open={pagesSheetOpen} onOpenChange={setPagesSheetOpen}>
        <SheetContent side="bottom" className="max-h-[80dvh]">
          <SheetHeader>
            <SheetTitle>{tPages("title")}</SheetTitle>
          </SheetHeader>
          <div className="mt-4 flex flex-col gap-3 overflow-y-auto pb-4">
            <RowList>
              {pages.map((page) => {
                const href = page.isDefault
                  ? "/workspace"
                  : `/workspace/pages/${page.slug}`;
                return (
                  <Row
                    key={page.id}
                    chevron
                    onPress={() => {
                      setPagesSheetOpen(false);
                      router.push(href);
                    }}
                  >
                    <div className="flex min-w-0 flex-col gap-0.5 text-start">
                      <span className="text-sm font-medium text-foreground">
                        {page.title}
                      </span>
                      <span className="text-xs text-muted-foreground">
                        {tPages("widgetCount", {
                          count: page.widgets.length,
                        })}
                      </span>
                    </div>
                  </Row>
                );
              })}
            </RowList>
            <Button
              type="button"
              variant="outline"
              className="w-full justify-start"
              onClick={() => {
                setPagesSheetOpen(false);
                router.push("/workspace/assistant");
              }}
            >
              <BoltIcon className="size-4" aria-hidden />
              <span>{tWs("tabs.assistant")}</span>
            </Button>
            <Button
              type="button"
              className="w-full"
              onClick={() => {
                setPagesSheetOpen(false);
                setCreatePageOpen(true);
              }}
            >
              <PlusIcon className="size-4" aria-hidden />
              <span>{tPages("create")}</span>
            </Button>
          </div>
        </SheetContent>
      </Sheet>

      {/* Desktop Source Inspector quick slide-over */}
      <Sheet open={inspectorOpen} onOpenChange={setInspectorOpen}>
        <SheetContent
          side={locale === "fa" ? "left" : "right"}
          className="w-full max-w-lg overflow-y-auto"
        >
          <SheetHeader>
            <SheetTitle>{tSources("title")}</SheetTitle>
          </SheetHeader>
          <div className="mt-4">
            <SourceInspectorView sourceId={sourceId} />
          </div>
        </SheetContent>
      </Sheet>

      {/* LLM Settings Dialog */}
      <LlmSettingsDialog
        open={llmSettingsOpen}
        onOpenChange={setLlmSettingsOpen}
      />

      {/* Create Page Dialog */}
      <Dialog open={createPageOpen} onOpenChange={setCreatePageOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{tPages("createTitle")}</DialogTitle>
            <DialogDescription>{tPages("createDescription")}</DialogDescription>
          </DialogHeader>
          <form onSubmit={handleCreatePage} className="flex flex-col gap-4">
            <div className="flex flex-col gap-2">
              <Label htmlFor="new-page-title">{tPages("nameLabel")}</Label>
              <Input
                id="new-page-title"
                value={newPageTitle}
                onChange={(event) => setNewPageTitle(event.target.value)}
                placeholder={tPages("namePlaceholder")}
                disabled={creating}
                autoFocus
              />
            </div>
            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                onClick={() => setCreatePageOpen(false)}
              >
                {tPages("cancel")}
              </Button>
              <Button type="submit" disabled={!newPageTitle.trim() || creating}>
                {creating ? tPages("create") : tPages("confirmCreate")}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
