"use client";

import type { DashboardPage, Locale } from "@buildup/shared";
import {
  Badge,
  Button,
  cn,
  EmptyState,
  foldPersian,
  persianizeDigits,
  SearchInput,
  Skeleton,
} from "@manovaspace/ui";
import { ResponsiveSheet } from "@manovaspace/ui/experimental";
import {
  CheckIcon,
  HomeIcon,
  MagnifyingGlassIcon,
  RectangleStackIcon,
} from "@manovaspace/ui/icons";
import { useLocale, useTranslations } from "next-intl";
import { type RefObject, useEffect, useMemo, useRef, useState } from "react";

export interface PagePickerSheetProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  pages: DashboardPage[];
  selectedPageId: string;
  onSelect: (pageId: string) => void;
  loading?: boolean;
  returnFocus?: RefObject<HTMLElement | null>;
}

function normalizeQuery(text: string): string {
  return foldPersian(text).trim().toLowerCase();
}

export function PagePickerSheet({
  open,
  onOpenChange,
  pages,
  selectedPageId,
  onSelect,
  loading = false,
  returnFocus,
}: PagePickerSheetProps) {
  const locale = useLocale() as Locale;
  const dir = locale === "fa" ? "rtl" : "ltr";
  const t = useTranslations("copilot");
  const tPages = useTranslations("pages");
  const tWs = useTranslations("workspace");
  const tCommon = useTranslations("common");

  const [query, setQuery] = useState("");
  const headingRef = useRef<HTMLHeadingElement | null>(null);
  const searchInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!open) {
      setQuery("");
    }
  }, [open]);

  const filteredPages = useMemo(() => {
    const normalized = normalizeQuery(query);
    if (!normalized) return pages;

    const prefixMatches: DashboardPage[] = [];
    const substringMatches: DashboardPage[] = [];

    for (const page of pages) {
      const titleNorm = normalizeQuery(page.title);
      const slugNorm = normalizeQuery(page.slug);
      if (titleNorm.startsWith(normalized) || slugNorm.startsWith(normalized)) {
        prefixMatches.push(page);
      } else if (
        titleNorm.includes(normalized) ||
        slugNorm.includes(normalized)
      ) {
        substringMatches.push(page);
      }
    }

    return [...prefixMatches, ...substringMatches];
  }, [pages, query]);

  const formatCount = (count: number) =>
    locale === "fa" ? persianizeDigits(String(count)) : String(count);

  const searchBar = (
    <div className="border-b border-border bg-background px-4 py-3">
      <SearchInput
        ref={searchInputRef}
        value={query}
        onChange={(event) => setQuery(event.target.value)}
        onClear={() => setQuery("")}
        locale={locale}
        dir={dir}
        placeholder={t("pagePickerSearchPlaceholder")}
        aria-label={t("pagePickerSearchPlaceholder")}
        className="w-full"
      />
    </div>
  );

  return (
    <ResponsiveSheet
      open={open}
      onOpenChange={onOpenChange}
      presentation="auto"
      title={t("pagePickerTitle")}
      description={t("pagePickerDescription")}
      closeLabel={tCommon("close")}
      returnFocus={returnFocus}
      headingRef={headingRef}
      stickySubheader={searchBar}
      bodyClassName="p-2"
      className="md:max-w-md"
      onOpenAutoFocus={(event) => {
        event.preventDefault();
        if (
          typeof window !== "undefined" &&
          window.matchMedia("(min-width: 768px)").matches
        ) {
          searchInputRef.current?.focus();
        } else {
          headingRef.current?.focus();
        }
      }}
    >
      {loading ? (
        <div className="flex flex-col gap-2 p-2">
          <Skeleton className="h-14 w-full" />
          <Skeleton className="h-14 w-full" />
          <Skeleton className="h-14 w-full" />
        </div>
      ) : pages.length === 0 ? (
        <div className="p-4">
          <EmptyState
            icon={<RectangleStackIcon className="size-6" aria-hidden />}
            title={tPages("emptyTitle")}
            description={tPages("emptyDescription")}
          />
        </div>
      ) : filteredPages.length === 0 ? (
        <div className="p-4">
          <EmptyState
            icon={<MagnifyingGlassIcon className="size-6" aria-hidden />}
            title={t("pagePickerEmptyTitle")}
            description={t("pagePickerEmptyDescription")}
            action={
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => {
                  setQuery("");
                  searchInputRef.current?.focus();
                }}
              >
                {t("pagePickerClearSearch")}
              </Button>
            }
          />
        </div>
      ) : (
        <div
          role="listbox"
          aria-label={t("pagePickerTitle")}
          className="flex flex-col gap-1"
        >
          {filteredPages.map((page) => {
            const isSelected = page.id === selectedPageId;
            const PageIcon = page.isDefault ? HomeIcon : RectangleStackIcon;

            return (
              <button
                key={page.id}
                type="button"
                role="option"
                aria-selected={isSelected}
                onClick={() => {
                  onSelect(page.id);
                  onOpenChange(false);
                }}
                className={cn(
                  "flex w-full cursor-pointer items-center justify-between gap-3 rounded-xl px-3 py-3 text-start transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                  isSelected
                    ? "bg-primary/10 text-foreground"
                    : "text-foreground hover:bg-accent/60 active:bg-accent",
                )}
              >
                <div className="flex min-w-0 flex-1 items-center gap-3">
                  <span
                    aria-hidden="true"
                    className={cn(
                      "flex size-9 shrink-0 items-center justify-center rounded-lg",
                      isSelected
                        ? "bg-primary text-primary-foreground"
                        : "bg-muted text-muted-foreground",
                    )}
                  >
                    <PageIcon className="size-4" aria-hidden />
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      <span className="truncate text-sm font-medium">
                        {page.title}
                      </span>
                      {page.isDefault ? (
                        <Badge variant="secondary" className="shrink-0">
                          {tWs("tabs.overview")}
                        </Badge>
                      ) : null}
                    </div>
                    <p className="mt-0.5 truncate text-xs text-muted-foreground">
                      {tPages("widgetCount", {
                        count: formatCount(page.widgets.length),
                      })}
                    </p>
                  </div>
                </div>
                {isSelected ? (
                  <CheckIcon
                    className="size-4 shrink-0 text-primary"
                    aria-hidden
                  />
                ) : null}
              </button>
            );
          })}
        </div>
      )}
    </ResponsiveSheet>
  );
}
