"use client";

import { DirectionProvider, ThemeSwitcher } from "@manovaspace/ui";
import { useTranslations } from "next-intl";
import type { ReactNode } from "react";

import { LocaleSwitcher } from "@/components/layout/locale-switcher";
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
  const tTheme = useTranslations("theme");
  const tFooter = useTranslations("footer");
  const pathname = usePathname();
  const dir = locale === "fa" ? "rtl" : "ltr";

  const isWorkspaceRoute =
    pathname === "/workspace" || pathname.startsWith("/workspace/");

  if (isWorkspaceRoute) {
    return <DirectionProvider direction={dir}>{children}</DirectionProvider>;
  }

  return (
    <DirectionProvider direction={dir}>
      <div className="flex min-h-dvh flex-col">
        <header className="sticky top-0 z-30 border-b border-border bg-background/90 backdrop-blur">
          <div className="mx-auto flex h-14 max-w-5xl items-center justify-between gap-3 px-4 sm:px-6">
            <Link
              href="/"
              className="text-base font-semibold tracking-tight text-foreground"
            >
              {tBrand("name")}
            </Link>

            <div className="flex items-center gap-2">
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
          </div>
        </header>

        <main className="mx-auto w-full max-w-5xl flex-1 px-4 py-6 sm:px-6 sm:py-12">
          {children}
        </main>

        <footer className="border-t border-border">
          <div className="mx-auto flex max-w-5xl items-center justify-between gap-4 px-4 py-5 text-xs text-muted-foreground sm:px-6">
            <span>{tFooter("copy")}</span>
            <span dir="ltr">buildup.demo.manova.space</span>
          </div>
        </footer>
      </div>
    </DirectionProvider>
  );
}
