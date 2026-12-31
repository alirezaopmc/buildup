"use client";

import type { Locale } from "@buildup/shared";
import { SegmentedControl, useTheme } from "@manovaspace/ui";
import {
  applyDocumentLocale,
  resolveLocaleDir,
} from "@manovaspace/ui/experimental";
import { GlobeAltIcon, MoonIcon, SunIcon } from "@manovaspace/ui/icons";
import { useTranslations } from "next-intl";
import { useSyncExternalStore } from "react";

import { usePathname, useRouter } from "@/i18n/navigation";

function useMounted(): boolean {
  return useSyncExternalStore(
    () => () => {},
    () => true,
    () => false,
  );
}

export function MenuPreferences({
  locale,
  onNavigate,
}: {
  locale: Locale;
  onNavigate?: () => void;
}) {
  const tTheme = useTranslations("theme");
  const tLocale = useTranslations("locale");
  const tNav = useTranslations("nav");
  const router = useRouter();
  const pathname = usePathname();
  const mounted = useMounted();
  const { theme, resolvedTheme, setTheme } = useTheme();

  const currentTheme = mounted ? (theme ?? "system") : "system";
  const ThemeIcon = mounted && resolvedTheme === "dark" ? MoonIcon : SunIcon;

  function handleLocaleChange(next: string) {
    if (next !== "fa" && next !== "en") return;
    if (next === locale) return;
    const search = typeof window !== "undefined" ? window.location.search : "";
    applyDocumentLocale(next, resolveLocaleDir(next, ["fa"]));
    onNavigate?.();
    router.replace(`${pathname}${search}`, { locale: next });
  }

  function handleThemeChange(next: string) {
    if (next === "system" || next === "light" || next === "dark") {
      setTheme(next);
    }
  }

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-col gap-1.5">
        <span className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
          <ThemeIcon className="size-3.5 shrink-0" aria-hidden />
          <span>{tTheme("label")}</span>
        </span>
        <SegmentedControl
          size="sm"
          className="w-full"
          aria-label={tTheme("label")}
          value={currentTheme}
          disabled={!mounted}
          onChange={handleThemeChange}
          options={[
            {
              value: "system",
              label: tTheme("system"),
            },
            {
              value: "light",
              label: tTheme("light"),
            },
            {
              value: "dark",
              label: tTheme("dark"),
            },
          ]}
        />
      </div>

      <div className="flex flex-col gap-1.5">
        <span className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
          <GlobeAltIcon className="size-3.5 shrink-0" aria-hidden />
          <span>{tLocale("label")}</span>
        </span>
        <SegmentedControl
          size="sm"
          className="w-full"
          aria-label={tLocale("label")}
          value={locale}
          onChange={handleLocaleChange}
          options={[
            {
              value: "fa",
              label: tNav("langFa"),
            },
            {
              value: "en",
              label: tNav("langEn"),
            },
          ]}
        />
      </div>
    </div>
  );
}
