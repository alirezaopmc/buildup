"use client";

import type {
  AuthUser,
  Conversation,
  CreateDynamicSourceRequest,
  DashboardPage,
  SourceCheckResponse,
  SourceManifest,
  SourceSummary,
  UpdateSourceRequest,
  WidgetSpec,
} from "@buildup/shared";
import { toast } from "@manovaspace/ui";
import { useTranslations } from "next-intl";
import {
  createContext,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";

import { usePathname, useRouter } from "@/i18n/navigation";
import { ApiError, apiClient } from "@/lib/api-client";
import { safeDecodePathSegment } from "@/lib/source-prompts";

export interface WorkspaceContextValue {
  user: AuthUser | null;
  sources: SourceSummary[];
  activeSource: SourceSummary | null;
  activeManifest: SourceManifest | null;
  pages: DashboardPage[];
  conversations: Conversation[];
  conversationsLoading: boolean;
  loading: boolean;
  error: string | null;
  createPageOpen: boolean;
  addSourceOpen: boolean;
  llmSettingsOpen: boolean;
  inspectorOpen: boolean;
  activePage: DashboardPage | null;
  setActiveSourceId: (sourceId: string | null) => void;
  setCreatePageOpen: (open: boolean) => void;
  setAddSourceOpen: (open: boolean) => void;
  setLlmSettingsOpen: (open: boolean) => void;
  setInspectorOpen: (open: boolean) => void;
  openAgentWithPrompt: (prompt?: string) => void;
  openAgentForSource: (source: SourceSummary) => void;
  refreshWorkspace: () => Promise<void>;
  refreshConversations: () => Promise<void>;
  addSource: (
    input: CreateDynamicSourceRequest,
    options?: { suppressErrorToast?: boolean },
  ) => Promise<{ source: SourceSummary | null; error: string | null }>;
  updateSource: (
    sourceId: string,
    input: UpdateSourceRequest,
  ) => Promise<{ source: SourceSummary | null; error: string | null }>;
  removeSource: (sourceId: string) => Promise<boolean>;
  checkSourceConnection: (
    sourceId: string,
  ) => Promise<SourceCheckResponse | null>;
  createCustomPage: (
    title: string,
    sourceId?: string | null,
  ) => Promise<DashboardPage | null>;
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
  const router = useRouter();
  const pathname = usePathname();
  const tPages = useTranslations("pages");
  const tSources = useTranslations("sources");
  const tCommon = useTranslations("common");

  const [user, setUser] = useState<AuthUser | null>(null);
  const [sources, setSources] = useState<SourceSummary[]>([]);
  const [selectedSourceId, setSelectedSourceId] = useState<string | null>(null);
  const [activeManifest, setActiveManifest] = useState<SourceManifest | null>(
    null,
  );
  const [pages, setPages] = useState<DashboardPage[]>([]);
  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [conversationsLoading, setConversationsLoading] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [createPageOpen, setCreatePageOpen] = useState(false);
  const [addSourceOpen, setAddSourceOpen] = useState(false);
  const [llmSettingsOpen, setLlmSettingsOpen] = useState(false);
  const [inspectorOpen, setInspectorOpen] = useState(false);

  const selectedSourceIdRef = useRef<string | null>(selectedSourceId);
  useEffect(() => {
    selectedSourceIdRef.current = selectedSourceId;
  }, [selectedSourceId]);

  const refreshWorkspace = useCallback(async () => {
    setError(null);
    try {
      const me = await apiClient.getMe();
      setUser(me);

      const [sourceList, pageList, convList] = await Promise.all([
        apiClient.listSources(),
        apiClient.listPages(),
        apiClient.listConversations().catch(() => [] as Conversation[]),
      ]);

      setSources(sourceList);
      setPages(pageList);
      setConversations(convList);

      const currentId = selectedSourceIdRef.current;
      const resolvedSource =
        (currentId ? sourceList.find((s) => s.id === currentId) : undefined) ??
        sourceList[0] ??
        null;

      if (resolvedSource) {
        if (currentId !== resolvedSource.id) {
          setSelectedSourceId(resolvedSource.id);
        }
      } else {
        setSelectedSourceId(null);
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

  const activeSource = useMemo(() => {
    if (selectedSourceId) {
      const match = sources.find((item) => item.id === selectedSourceId);
      if (match) return match;
    }
    return sources[0] ?? null;
  }, [selectedSourceId, sources]);

  const activeSourceId = activeSource?.id ?? null;

  useEffect(() => {
    if (!activeSourceId) {
      setActiveManifest(null);
      return;
    }
    let cancelled = false;
    apiClient
      .getSourceManifest(activeSourceId)
      .then((manifest) => {
        if (!cancelled) setActiveManifest(manifest);
      })
      .catch(() => {
        if (!cancelled) setActiveManifest(null);
      });
    return () => {
      cancelled = true;
    };
  }, [activeSourceId]);

  const activePage = useMemo(() => {
    if (pages.length === 0) return null;
    const match = pathname.match(/^\/workspace\/pages\/([^/]+)/);
    if (match?.[1]) {
      const slug = safeDecodePathSegment(match[1]);
      return pages.find((page) => page.slug === slug) ?? null;
    }
    return pages.find((page) => page.isDefault) ?? pages[0] ?? null;
  }, [pages, pathname]);

  const refreshConversations = useCallback(async () => {
    setConversationsLoading(true);
    try {
      const list = await apiClient.listConversations();
      setConversations(list);
    } catch {
      // Keep existing conversation list on transient errors.
    } finally {
      setConversationsLoading(false);
    }
  }, []);

  const openAgentWithPrompt = useCallback(
    (prompt?: string) => {
      const trimmed = prompt?.trim();
      if (trimmed) {
        router.push(`/workspace/agent?prompt=${encodeURIComponent(trimmed)}`);
      } else {
        router.push("/workspace/agent");
      }
    },
    [router],
  );

  const openAgentForSource = useCallback(
    (source: SourceSummary) => {
      setSelectedSourceId(source.id);
      router.push(
        `/workspace/agent?sourceId=${encodeURIComponent(source.id)}&autoStart=1`,
      );
    },
    [router],
  );

  const addSource = useCallback(
    async (
      input: CreateDynamicSourceRequest,
      options?: { suppressErrorToast?: boolean },
    ): Promise<{ source: SourceSummary | null; error: string | null }> => {
      try {
        const created = await apiClient.createSource(input);
        setSources((prev) => {
          const exists = prev.some((item) => item.id === created.id);
          return exists
            ? prev.map((item) => (item.id === created.id ? created : item))
            : [...prev, created];
        });
        setSelectedSourceId(created.id);
        toast({ title: tSources("addedToast") });
        return { source: created, error: null };
      } catch (err) {
        const message = err instanceof Error ? err.message : tCommon("error");
        if (!options?.suppressErrorToast) {
          toast({
            variant: "destructive",
            title: message,
          });
        }
        return { source: null, error: message };
      }
    },
    [tCommon, tSources],
  );

  const updateSource = useCallback(
    async (
      sourceId: string,
      input: UpdateSourceRequest,
    ): Promise<{ source: SourceSummary | null; error: string | null }> => {
      try {
        const updated = await apiClient.updateSource(sourceId, input);
        setSources((prev) =>
          prev.map((item) => (item.id === updated.id ? updated : item)),
        );
        return { source: updated, error: null };
      } catch (err) {
        const message = err instanceof Error ? err.message : tCommon("error");
        return { source: null, error: message };
      }
    },
    [tCommon],
  );

  const removeSource = useCallback(
    async (sourceId: string): Promise<boolean> => {
      try {
        await apiClient.deleteSource(sourceId);
        setSources((prev) => {
          const next = prev.filter((item) => item.id !== sourceId);
          setSelectedSourceId((curr) =>
            curr === sourceId ? (next[0]?.id ?? null) : curr,
          );
          return next;
        });
        toast({ title: tSources("deletedToast") });
        return true;
      } catch (err) {
        toast({
          variant: "destructive",
          title: err instanceof Error ? err.message : tCommon("error"),
        });
        return false;
      }
    },
    [tCommon, tSources],
  );

  const checkSourceConnection = useCallback(
    async (sourceId: string): Promise<SourceCheckResponse | null> => {
      try {
        const result = await apiClient.checkSource(sourceId);
        setSources((prev) =>
          prev.map((item) =>
            item.id === result.source.id ? result.source : item,
          ),
        );
        return result;
      } catch {
        return null;
      }
    },
    [],
  );

  const createCustomPage = useCallback(
    async (
      title: string,
      sourceId?: string | null,
    ): Promise<DashboardPage | null> => {
      const trimmed = title.trim();
      if (!trimmed) return null;

      try {
        const created = await apiClient.createPage({
          sourceId:
            sourceId !== undefined ? sourceId : (activeSource?.id ?? null),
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
      pages,
      conversations,
      conversationsLoading,
      loading,
      error,
      createPageOpen,
      addSourceOpen,
      llmSettingsOpen,
      inspectorOpen,
      activePage,
      setActiveSourceId: setSelectedSourceId,
      setCreatePageOpen,
      setAddSourceOpen,
      setLlmSettingsOpen,
      setInspectorOpen,
      openAgentWithPrompt,
      openAgentForSource,
      refreshWorkspace,
      refreshConversations,
      addSource,
      updateSource,
      removeSource,
      checkSourceConnection,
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
      pages,
      conversations,
      conversationsLoading,
      loading,
      error,
      createPageOpen,
      addSourceOpen,
      llmSettingsOpen,
      inspectorOpen,
      activePage,
      openAgentWithPrompt,
      openAgentForSource,
      refreshWorkspace,
      refreshConversations,
      addSource,
      updateSource,
      removeSource,
      checkSourceConnection,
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
