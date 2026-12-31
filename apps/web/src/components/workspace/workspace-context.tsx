"use client";

import type {
  AuthUser,
  DashboardPage,
  Locale,
  SourceManifest,
  SourceSummary,
  WidgetSpec,
} from "@buildup/shared";
import { toast } from "@manovaspace/ui";
import { useLocale, useTranslations } from "next-intl";
import {
  createContext,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from "react";

import { usePathname, useRouter } from "@/i18n/navigation";
import { ApiError, apiClient } from "@/lib/api-client";
import { localizeDashboardPage } from "@/lib/localize-widget";

export interface WorkspaceContextValue {
  user: AuthUser | null;
  sources: SourceSummary[];
  activeSource: SourceSummary | null;
  activeManifest: SourceManifest | null;
  pages: DashboardPage[];
  loading: boolean;
  error: string | null;
  createPageOpen: boolean;
  inspectorOpen: boolean;
  activePage: DashboardPage | null;
  openAssistant: (prompt?: string) => void;
  setCreatePageOpen: (open: boolean) => void;
  setInspectorOpen: (open: boolean) => void;
  refreshWorkspace: () => Promise<void>;
  refreshSource: (sourceId: string) => Promise<SourceSummary | null>;
  createCustomPage: (title: string) => Promise<DashboardPage | null>;
  removeCustomPage: (pageId: string) => Promise<boolean>;
  pinWidgetToPage: (
    pageId: string,
    spec: WidgetSpec,
    queryParams?: Record<string, unknown>,
  ) => Promise<boolean>;
  removeWidgetFromPage: (pageId: string, widgetId: string) => Promise<boolean>;
  handleLogout: () => Promise<void>;
}

const WorkspaceContext = createContext<WorkspaceContextValue | null>(null);

function buildPageSlug(title: string): string {
  const ascii = title
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9\s-]/g, "")
    .replace(/\s+/g, "-")
    .replace(/-+/g, "-")
    .replace(/^-|-$/g, "");
  if (ascii.length >= 2) {
    return `${ascii.slice(0, 48)}-${Date.now().toString(36).slice(-4)}`;
  }
  return `page-${Date.now().toString(36)}`;
}

export function WorkspaceProvider({ children }: { children: ReactNode }) {
  const locale = useLocale() as Locale;
  const router = useRouter();
  const pathname = usePathname();
  const tPages = useTranslations("pages");
  const tCommon = useTranslations("common");
  const tCopilot = useTranslations("copilot");

  const [user, setUser] = useState<AuthUser | null>(null);
  const [sources, setSources] = useState<SourceSummary[]>([]);
  const [activeManifest, setActiveManifest] = useState<SourceManifest | null>(
    null,
  );
  const [pages, setPages] = useState<DashboardPage[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [createPageOpen, setCreatePageOpen] = useState(false);
  const [inspectorOpen, setInspectorOpen] = useState(false);

  const refreshWorkspace = useCallback(async () => {
    setError(null);
    try {
      const me = await apiClient.getMe();
      setUser(me);

      const [sourceList, pageList] = await Promise.all([
        apiClient.listSources(),
        apiClient.listPages(),
      ]);

      setSources(sourceList);
      setPages(pageList);

      const primarySource = sourceList[0] ?? null;
      if (primarySource) {
        try {
          const manifest = await apiClient.getSourceManifest(primarySource.id);
          setActiveManifest(manifest);
        } catch {
          setActiveManifest(null);
        }
      } else {
        setActiveManifest(null);
      }
      setLoading(false);
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        setUser(null);
        router.replace("/login");
        return;
      }
      setError(err instanceof Error ? err.message : tCommon("error"));
      setLoading(false);
    }
  }, [router, tCommon]);

  useEffect(() => {
    void refreshWorkspace();
  }, [refreshWorkspace]);

  const localizedPages = useMemo(
    () => pages.map((page) => localizeDashboardPage(page, locale)),
    [locale, pages],
  );

  const activeSource = useMemo(() => sources[0] ?? null, [sources]);

  const activePage = useMemo(() => {
    if (localizedPages.length === 0) return null;
    const match = pathname.match(/^\/workspace\/pages\/([^/]+)/);
    if (match?.[1]) {
      const slug = decodeURIComponent(match[1]);
      return localizedPages.find((page) => page.slug === slug) ?? null;
    }
    return (
      localizedPages.find((page) => page.isDefault) ?? localizedPages[0] ?? null
    );
  }, [localizedPages, pathname]);

  const openAssistant = useCallback(
    (prompt?: string) => {
      const trimmed = prompt?.trim();
      router.push(
        trimmed
          ? `/workspace/agent?prompt=${encodeURIComponent(trimmed)}`
          : "/workspace/agent",
      );
    },
    [router],
  );

  const refreshSource = useCallback(async (sourceId: string) => {
    try {
      const updated = await apiClient.getSource(sourceId);
      setSources((prev) =>
        prev.map((item) => (item.id === sourceId ? updated : item)),
      );
      return updated;
    } catch {
      return null;
    }
  }, []);

  const createCustomPage = useCallback(
    async (title: string): Promise<DashboardPage | null> => {
      const sourceId = activeSource?.id ?? "fryto-prod";
      const trimmed = title.trim();
      if (!trimmed) return null;

      try {
        const created = await apiClient.createPage({
          sourceId,
          title: trimmed,
          slug: buildPageSlug(trimmed),
        });
        setPages((prev) => [...prev, created]);
        toast({ title: tPages("createdToast") });
        return created;
      } catch (err) {
        toast({
          variant: "destructive",
          title: err instanceof Error ? err.message : tCommon("error"),
        });
        return null;
      }
    },
    [activeSource?.id, tCommon, tPages],
  );

  const removeCustomPage = useCallback(
    async (pageId: string): Promise<boolean> => {
      try {
        await apiClient.deletePage(pageId);
        setPages((prev) => prev.filter((page) => page.id !== pageId));
        toast({ title: tPages("deletedToast") });
        return true;
      } catch (err) {
        toast({
          variant: "destructive",
          title: err instanceof Error ? err.message : tCommon("error"),
        });
        return false;
      }
    },
    [tCommon, tPages],
  );

  const pinWidgetToPage = useCallback(
    async (
      pageId: string,
      spec: WidgetSpec,
      queryParams: Record<string, unknown> = {},
    ): Promise<boolean> => {
      try {
        const record = await apiClient.pinWidget(pageId, {
          spec,
          queryParams,
        });
        setPages((prev) =>
          prev.map((page) =>
            page.id === pageId
              ? { ...page, widgets: [...page.widgets, record] }
              : page,
          ),
        );
        toast({ title: tCopilot("pinned") });
        return true;
      } catch (err) {
        toast({
          variant: "destructive",
          title: err instanceof Error ? err.message : tCommon("error"),
        });
        return false;
      }
    },
    [tCommon, tCopilot],
  );

  const removeWidgetFromPage = useCallback(
    async (pageId: string, widgetId: string): Promise<boolean> => {
      try {
        await apiClient.deleteWidget(pageId, widgetId);
        setPages((prev) =>
          prev.map((page) =>
            page.id === pageId
              ? {
                  ...page,
                  widgets: page.widgets.filter((w) => w.id !== widgetId),
                }
              : page,
          ),
        );
        return true;
      } catch (err) {
        toast({
          variant: "destructive",
          title: err instanceof Error ? err.message : tCommon("error"),
        });
        return false;
      }
    },
    [tCommon],
  );

  const handleLogout = useCallback(async () => {
    try {
      await apiClient.logout();
    } catch {
      // Clear local state and redirect even if logout fails remotely.
    }
    setUser(null);
    router.replace("/login");
  }, [router]);

  const value = useMemo<WorkspaceContextValue>(
    () => ({
      user,
      sources,
      activeSource,
      activeManifest,
      pages: localizedPages,
      loading,
      error,
      createPageOpen,
      inspectorOpen,
      activePage,
      openAssistant,
      setCreatePageOpen,
      setInspectorOpen,
      refreshWorkspace,
      refreshSource,
      createCustomPage,
      removeCustomPage,
      pinWidgetToPage,
      removeWidgetFromPage,
      handleLogout,
    }),
    [
      user,
      sources,
      activeSource,
      activeManifest,
      localizedPages,
      loading,
      error,
      createPageOpen,
      inspectorOpen,
      activePage,
      openAssistant,
      refreshWorkspace,
      refreshSource,
      createCustomPage,
      removeCustomPage,
      pinWidgetToPage,
      removeWidgetFromPage,
      handleLogout,
    ],
  );

  return (
    <WorkspaceContext.Provider value={value}>
      {children}
    </WorkspaceContext.Provider>
  );
}

export function useWorkspace() {
  const context = useContext(WorkspaceContext);
  if (!context) {
    throw new Error("useWorkspace must be used inside WorkspaceProvider");
  }
  return context;
}
