"use client";

import {
  Button,
  DirectionProvider,
  Sheet,
  SheetContent,
  SheetFooter,
  SheetHeader,
  SheetTitle,
} from "@manovaspace/ui";
import { applyDocumentLocale } from "@manovaspace/ui/experimental";
import {
  Bars3Icon,
  ChartBarIcon,
  HomeIcon,
  LockIcon,
  RectangleStackIcon,
} from "@manovaspace/ui/icons";
import { useTranslations } from "next-intl";
import { type ReactNode, useEffect, useState } from "react";

import { MenuPreferences } from "@/components/layout/menu-preferences";
import {
  NavMenuLink,
  NavMenuSection,
} from "@/components/layout/nav-menu-section";
import { Link, usePathname } from "@/i18n/navigation";
import type { Locale } from "@/i18n/routing";

export function SiteShell({
  locale,
  children,
}: {
  locale: Locale;
  children: ReactNode;
}) {
  const tBrand = useTranslations("brand");
  const tNav = useTranslations("nav");
  const tCommon = useTranslations("common");
  const tFooter = useTranslations("footer");
  const pathname = usePathname();
  const dir = locale === "fa" ? "rtl" : "ltr";
  const [menuOpen, setMenuOpen] = useState(false);

  useEffect(() => {
    applyDocumentLocale(locale, dir);
  }, [dir, locale]);

  const isWorkspaceRoute =
    pathname === "/workspace" || pathname.startsWith("/workspace/");

  if (isWorkspaceRoute) {
    return <DirectionProvider direction={dir}>{children}</DirectionProvider>;
  }

  const isHome = pathname === "/";
  const isLogin = pathname === "/login";
  const closeMenu = () => setMenuOpen(false);

  return (
    <DirectionProvider direction={dir}>
      <div className="flex min-h-dvh flex-col">
        <header className="sticky top-0 z-30 border-b border-border/70 bg-background">
          <div className="mx-auto flex h-14 max-w-5xl items-center justify-between gap-3 px-4 sm:px-6">
            <div className="flex min-w-0 items-center gap-2">
              <Button
                type="button"
                variant="ghost"
                size="icon-sm"
                aria-label={tNav("openMenu")}
                aria-expanded={menuOpen}
                aria-controls="site-nav-sheet"
                onClick={() => setMenuOpen(true)}
              >
                <Bars3Icon className="size-5" aria-hidden />
              </Button>

              <Link
                href="/"
                className="flex min-w-0 items-center gap-2 text-base font-semibold tracking-tight text-foreground"
              >
                <ChartBarIcon
                  className="size-5 shrink-0 text-primary"
                  aria-hidden
                />
                <span className="truncate">{tBrand("name")}</span>
              </Link>
            </div>
          </div>
        </header>

        <Sheet open={menuOpen} onOpenChange={setMenuOpen}>
          <SheetContent
            id="site-nav-sheet"
            side="start"
            closeLabel={tCommon("close")}
            className="flex w-full max-w-none flex-col gap-0 p-0 sm:max-w-none lg:w-80 lg:max-w-sm"
          >
            <SheetHeader className="border-b border-border/70 px-4 py-3.5">
              <SheetTitle className="flex items-center gap-2">
                <ChartBarIcon
                  className="size-5 shrink-0 text-primary"
                  aria-hidden
                />
                <span className="text-base font-semibold">
                  {tBrand("name")}
                </span>
              </SheetTitle>
            </SheetHeader>

            <nav
              aria-label={tNav("menuTitle")}
              className="flex min-h-0 flex-1 flex-col gap-1 overflow-y-auto px-3 py-4"
            >
              <NavMenuLink
                href="/"
                label={tNav("home")}
                icon={HomeIcon}
                active={isHome}
                onNavigate={closeMenu}
              />

              <NavMenuSection
                label={tNav("managerPanel")}
                icon={RectangleStackIcon}
                active={isLogin}
                defaultOpen
                onNavigate={closeMenu}
                items={[
                  {
                    key: "login",
                    href: "/login",
                    label: tNav("signIn"),
                    icon: LockIcon,
                    active: isLogin,
                  },
                  {
                    key: "workspace",
                    href: "/workspace",
                    label: tNav("workspace"),
                    icon: ChartBarIcon,
                    active: false,
                  },
                ]}
              />
            </nav>

            <SheetFooter className="border-t border-border/70 px-4 py-4">
              <MenuPreferences locale={locale} onNavigate={closeMenu} />
              <p className="pt-1 text-start text-[11px] text-muted-foreground">
                <span dir="ltr">buildup.demo.manova.space</span>
              </p>
            </SheetFooter>
          </SheetContent>
        </Sheet>

        <main className="mx-auto w-full max-w-5xl flex-1 px-4 py-6 sm:px-6 sm:py-12">
          {children}
        </main>

        <footer className="border-t border-border/70">
          <div className="mx-auto flex max-w-5xl flex-wrap items-center justify-between gap-x-4 gap-y-1 px-4 py-5 text-xs text-muted-foreground sm:px-6">
            <span>{tFooter("copy")}</span>
            <span dir="ltr">buildup.demo.manova.space</span>
          </div>
        </footer>
      </div>
    </DirectionProvider>
  );
}
