import { useCallback, useEffect, useRef, useState } from "react";
import { api, onClipsChanged } from "../lib/api";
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

export function useStashData() {
  const [clips, setClips] = useState<Clip[]>([]);
  const [snippets, setSnippets] = useState<Snippet[]>([]);
  const [workspaces, setWorkspaces] = useState<Workspace[]>([]);
  const [loading, setLoading] = useState(true);

  const reload = useCallback(async () => {
    try {
      const [c, s, w] = await Promise.all([
        api.listClips(),
        api.listSnippets(),
        api.listWorkspaces(),
      ]);
      setClips(c);
      setSnippets(s);
      setWorkspaces(w);
    } catch (err) {
      console.error("Failed to load Stash data", err);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void reload();
    const off = onClipsChanged(() => {
      void reload();
    });
    return off;
  }, [reload]);

  return { clips, snippets, workspaces, loading, reload };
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
