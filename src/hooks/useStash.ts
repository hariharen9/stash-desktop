import { useCallback, useEffect, useRef, useState } from "react";
import { api, onClipsChanged, onMetaChanged } from "../lib/api";
import { isLightHex } from "../lib/format";
import {
  DEFAULT_SETTINGS,
  type Clip,
  type ClipFacets,
  type ClipListQuery,
  type Settings,
  type Snippet,
  type Workspace,
} from "../lib/types";

export interface ToastState {
  id: number;
  message: string;
  actionLabel?: string;
  onAction?: () => void;
}

export function useToast() {
  const [toast, setToast] = useState<ToastState | null>(null);
  const timerRef = useRef<number | null>(null);

  const showToast = useCallback(
    (message: string, actionLabel?: string, onAction?: () => void) => {
      if (timerRef.current) window.clearTimeout(timerRef.current);
      setToast({ id: Date.now(), message, actionLabel, onAction });
      timerRef.current = window.setTimeout(
        () => setToast(null),
        actionLabel ? 5000 : 2200,
      );
    },
    [],
  );

  useEffect(
    () => () => {
      if (timerRef.current) window.clearTimeout(timerRef.current);
    },
    [],
  );

  return { toast, showToast, dismissToast: () => setToast(null) };
}

export function useClipFacets(enabled = true) {
  const [facets, setFacets] = useState<ClipFacets | null>(null);
  const debounceRef = useRef<number | null>(null);

  const reloadFacets = useCallback(async () => {
    try {
      const f = await api.getClipFacets();
      setFacets(f);
    } catch (err) {
      console.error("Failed to load clip facets", err);
    }
  }, []);

  useEffect(() => {
    if (!enabled) return;
    void reloadFacets();
    const offClips = onClipsChanged(() => {
      if (typeof document !== "undefined" && document.visibilityState === "hidden") {
        return;
      }
      if (debounceRef.current !== null) window.clearTimeout(debounceRef.current);
      debounceRef.current = window.setTimeout(() => {
        debounceRef.current = null;
        void reloadFacets();
      }, 120);
    });
    return () => {
      offClips();
      if (debounceRef.current !== null) window.clearTimeout(debounceRef.current);
    };
  }, [enabled, reloadFacets]);

  return { facets, reloadFacets };
}

export function useStashData(enabled = true, skipClips = false) {
  const [clips, setClips] = useState<Clip[]>([]);
  const [snippets, setSnippets] = useState<Snippet[]>([]);
  const [workspaces, setWorkspaces] = useState<Workspace[]>([]);
  const [loading, setLoading] = useState(!skipClips);
  const loadedRef = useRef(false);
  const debounceRef = useRef<number | null>(null);

  const reloadClips = useCallback(async () => {
    if (skipClips) {
      setLoading(false);
      return;
    }
    try {
      const c = await api.listClips();
      setClips(c);
      loadedRef.current = true;
    } catch (err) {
      console.error("Failed to load clips", err);
    } finally {
      setLoading(false);
    }
  }, [skipClips]);

  const reloadMeta = useCallback(async () => {
    try {
      const [s, w] = await Promise.all([api.listSnippets(), api.listWorkspaces()]);
      setSnippets(s);
      setWorkspaces(w);
    } catch (err) {
      console.error("Failed to load snippets/workspaces", err);
    }
  }, []);

  const reload = useCallback(async () => {
    await Promise.all([reloadClips(), reloadMeta()]);
  }, [reloadClips, reloadMeta]);

  useEffect(() => {
    if (!enabled) return;
    // First activation loads everything; subsequent activations refresh only clips
    // while keeping the cached list on screen for instant panel opening.
    if (loadedRef.current) void reloadClips();
    else void reload();

    const offClips = onClipsChanged(() => {
      if (typeof document !== "undefined" && document.visibilityState === "hidden") {
        return;
      }
      if (debounceRef.current !== null) window.clearTimeout(debounceRef.current);
      debounceRef.current = window.setTimeout(() => {
        debounceRef.current = null;
        void reloadClips();
      }, 120);
    });
    const offMeta = onMetaChanged(() => {
      void reloadMeta();
    });
    const onVisibility = () => {
      if (document.visibilityState === "visible") {
        void reloadClips();
      }
    };
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      offClips();
      offMeta();
      document.removeEventListener("visibilitychange", onVisibility);
      if (debounceRef.current !== null) {
        window.clearTimeout(debounceRef.current);
        debounceRef.current = null;
      }
    };
  }, [enabled, reload, reloadClips, reloadMeta]);

  return { clips, snippets, workspaces, loading: enabled && loading, reload };
}

export function useClipPage(
  query: ClipListQuery,
  pageSize = 200,
  enabled = true,
) {
  const [items, setItems] = useState<Clip[]>([]);
  const [total, setTotal] = useState(0);
  const [hasMore, setHasMore] = useState(false);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const requestIdRef = useRef(0);
  const debounceRef = useRef<number | null>(null);
  const offsetRef = useRef(0);

  const key = JSON.stringify({
    filter: query.filter ?? "all",
    tag: query.tag ?? null,
    source: query.source ?? null,
    workspace: query.workspace ?? null,
    query: query.query ?? "",
    sort: query.sort ?? "recent",
    pageSize,
  });

  const fetchPage = useCallback(
    async (offset: number, append: boolean) => {
      const reqId = ++requestIdRef.current;
      if (append) setLoadingMore(true);
      else setLoading(true);
      try {
        const res = await api.listClipsPaged({
          ...query,
          limit: pageSize,
          offset,
        });
        if (reqId !== requestIdRef.current) return;
        setItems((prev) => (append ? [...prev, ...res.items] : res.items));
        setTotal(res.total);
        setHasMore(res.hasMore);
        offsetRef.current = offset + res.items.length;
      } catch (err) {
        console.error("Failed to load clip page", err);
      } finally {
        if (reqId === requestIdRef.current) {
          setLoading(false);
          setLoadingMore(false);
        }
      }
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [key],
  );

  useEffect(() => {
    if (!enabled) return;
    offsetRef.current = 0;
    const delay = query.query?.trim() ? 120 : 0;
    const timer = window.setTimeout(() => {
      void fetchPage(0, false);
    }, delay);

    const offClips = onClipsChanged(() => {
      if (typeof document !== "undefined" && document.visibilityState === "hidden") {
        return;
      }
      if (debounceRef.current !== null) window.clearTimeout(debounceRef.current);
      debounceRef.current = window.setTimeout(() => {
        debounceRef.current = null;
        void fetchPage(0, false);
      }, 150);
    });
    return () => {
      window.clearTimeout(timer);
      offClips();
      if (debounceRef.current !== null) {
        window.clearTimeout(debounceRef.current);
        debounceRef.current = null;
      }
    };
  }, [enabled, fetchPage, key, query.query]);

  const loadMore = useCallback(() => {
    if (loadingMore || !hasMore) return;
    void fetchPage(offsetRef.current, true);
  }, [fetchPage, hasMore, loadingMore]);

  return {
    items,
    total,
    hasMore,
    loading: enabled && loading,
    loadingMore,
    loadMore,
  };
}

export function useStashSettings() {
  const [settings, setSettings] = useState<Settings>(DEFAULT_SETTINGS);
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    let cancelled = false;
    void api
      .getSettings()
      .then((s) => {
        if (!cancelled) {
          setSettings({ ...DEFAULT_SETTINGS, ...s });
          setLoaded(true);
        }
      })
      .catch(() => setLoaded(true));
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    const root = document.documentElement;
    if (settings.theme === "auto") root.removeAttribute("data-theme");
    else root.dataset.theme = settings.theme;
    const accent =
      /^#[0-9a-f]{6}$/i.test(settings.accent) ? settings.accent : "#ffd93d";
    root.style.setProperty("--ac", accent);
    root.style.setProperty("--on", isLightHex(accent) ? "#161616" : "#ffffff");
  }, [settings.theme, settings.accent]);

  const update = useCallback(
    async (patch: Partial<Settings>): Promise<string | null> => {
      const previous = settings;
      let next: Settings = { ...settings, ...patch };
      setSettings(next);
      try {
        next = await api.updateSettings(next);
        setSettings(next);
        return null;
      } catch (err) {
        setSettings(previous);
        console.error("Failed to update settings", err);
        return err instanceof Error ? err.message : "Couldn't update settings";
      }
    },
    [settings],
  );

  return { settings, loaded, update };
}
