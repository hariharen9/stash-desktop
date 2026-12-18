import { useCallback, useEffect, useRef, useState } from "react";
import { api, onClipsChanged, onMetaChanged } from "../lib/api";
import { isLightHex } from "../lib/format";
import {
  DEFAULT_SETTINGS,
  type Clip,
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

export function useStashData(enabled = true) {
  const [clips, setClips] = useState<Clip[]>([]);
  const [snippets, setSnippets] = useState<Snippet[]>([]);
  const [workspaces, setWorkspaces] = useState<Workspace[]>([]);
  const [loading, setLoading] = useState(true);
  const loadedRef = useRef(false);
  const debounceRef = useRef<number | null>(null);

  const reloadClips = useCallback(async () => {
    try {
      const c = await api.listClips();
      setClips(c);
      loadedRef.current = true;
    } catch (err) {
      console.error("Failed to load clips", err);
    } finally {
      setLoading(false);
    }
  }, []);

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
