import { invoke } from "@tauri-apps/api/core";
import { listen, type UnlistenFn } from "@tauri-apps/api/event";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { openUrl as tauriOpenUrl } from "@tauri-apps/plugin-opener";
import {
  cleanTag,
  detectKindFromText,
  fallbackTitleFromUrl,
  isUrl,
  normalizeUrl,
} from "./detect";
import {
  DEFAULT_SETTINGS,
  type Clip,
  type ClipPatch,
  type Settings,
  type Snippet,
} from "./types";

export function isTauri(): boolean {
  return (
    typeof window !== "undefined" &&
    "__TAURI_INTERNALS__" in (window as unknown as Record<string, unknown>)
  );
}

export function getWindowLabel(): "main" | "panel" {
  if (isTauri()) {
    try {
      return getCurrentWindow().label === "panel" ? "panel" : "main";
    } catch {
      return "main";
    }
  }
  if (typeof window !== "undefined") {
    const params = new URLSearchParams(window.location.search);
    if (params.get("window") === "panel") return "panel";
  }
  return "main";
}

// ---------------------------------------------------------------------------
// Browser mock backend (lets the UI run in a normal browser during development)
// ---------------------------------------------------------------------------

const MOCK_KEY = "stash-desktop-mock-v1";
const mockListeners = new Set<() => void>();
let mockClipboardText = "";

function emitMock() {
  for (const cb of mockListeners) cb();
}

function hashText(text: string): string {
  let h = 5381;
  for (let i = 0; i < text.length; i++) {
    h = ((h << 5) + h + text.charCodeAt(i)) >>> 0;
  }
  return `txt:${h.toString(16)}`;
}

function sampleSvg(): string {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="800" height="480" viewBox="0 0 800 480">
    <rect width="800" height="480" fill="#74c0fc"/>
    <circle cx="610" cy="140" r="76" fill="#ffd93d" stroke="#161616" stroke-width="10"/>
    <path d="M0 480 L230 210 L400 360 L540 250 L800 480 Z" fill="#8ce99a" stroke="#161616" stroke-width="10" stroke-linejoin="round"/>
    <rect x="36" y="36" width="230" height="54" rx="12" fill="#fffdf6" stroke="#161616" stroke-width="6"/>
    <text x="151" y="71" text-anchor="middle" font-family="system-ui, sans-serif" font-weight="800" font-size="22" fill="#161616">MOODBOARD</text>
  </svg>`;
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}

interface MockDB {
  clips: Clip[];
  snippets: Snippet[];
  settings: Settings;
}

function seedMock(): MockDB {
  const now = Date.now();
  const min = 60_000;
  const base = {
    pinned: false,
    saved: false,
    archived: false,
    sensitive: false,
    tags: [] as string[],
    useCount: 1,
  };
  const clips: Clip[] = [
    {
      ...base,
      id: "mock-1",
      kind: "link",
      text: "https://github.com/hariharen9/stash",
      title: "hariharen9/stash",
      sourceApp: "Arc",
      sourceWindow: "GitHub — stash",
      tags: ["repo", "dev"],
      note: "Original save-for-later app. Reference for the neobrutalist UI.",
      pinned: true,
      saved: true,
      useCount: 6,
      createdAt: now - 12 * min,
      lastUsedAt: now - 2 * min,
      contentHash: "txt:mock1",
      sizeBytes: 40,
    },
    {
      ...base,
      id: "mock-2",
      kind: "code",
      text: `const shortcut = "CmdOrCtrl+Shift+Space";\n\nfunction openPanel() {\n  window.show();\n  window.focus();\n}`,
      title: "Quick panel shortcut",
      sourceApp: "Code",
      sourceWindow: "stash-desktop — lib.rs",
      tags: ["code", "desktop"],
      saved: true,
      useCount: 2,
      createdAt: now - 28 * min,
      lastUsedAt: now - 9 * min,
      contentHash: "txt:mock2",
      sizeBytes: 92,
    },
    {
      ...base,
      id: "mock-3",
      kind: "color",
      text: "#ffd93d",
      sourceApp: "Figma",
      sourceWindow: "Stash Desktop — Design",
      tags: ["design", "accent"],
      saved: true,
      useCount: 3,
      createdAt: now - 44 * min,
      lastUsedAt: now - 15 * min,
      contentHash: "txt:mock3",
      sizeBytes: 7,
    },
    {
      ...base,
      id: "mock-4",
      kind: "text",
      text: "Weekend trip packing list\n- [x] Book train tickets\n- [ ] Pack charger & power bank\n- [ ] Grab sunscreen\n- [ ] Download offline maps",
      sourceApp: "Notes",
      sourceWindow: "Packing",
      tags: ["travel"],
      saved: true,
      useCount: 2,
      createdAt: now - 3 * 60 * min,
      lastUsedAt: now - 55 * min,
      contentHash: "txt:mock4",
      sizeBytes: 122,
    },
    {
      ...base,
      id: "mock-5",
      kind: "link",
      text: "https://www.youtube.com/watch?v=Tn6-PIqc4UM&t=42",
      title: "React in 100 Seconds",
      sourceApp: "Chrome",
      sourceWindow: "YouTube",
      tags: ["video", "react"],
      useCount: 1,
      createdAt: now - 4 * 60 * min,
      lastUsedAt: now - 2 * 60 * min,
      contentHash: "txt:mock5",
      sizeBytes: 55,
    },
    {
      ...base,
      id: "mock-6",
      kind: "image",
      text: "",
      title: "Moodboard — hills & sun",
      thumbData: sampleSvg(),
      imageWidth: 800,
      imageHeight: 480,
      sourceApp: "Figma",
      sourceWindow: "Moodboard.fig",
      tags: ["design", "inspiration"],
      saved: true,
      useCount: 2,
      createdAt: now - 5 * 60 * min,
      lastUsedAt: now - 3 * 60 * min,
      contentHash: "img:mock6",
      sizeBytes: 4096,
    },
    {
      ...base,
      id: "mock-7",
      kind: "text",
      text: "sk-live-thisIsADemoSensitiveTokenDoNotStore",
      sourceApp: "Terminal",
      sourceWindow: "bash",
      tags: ["secret"],
      sensitive: true,
      useCount: 1,
      createdAt: now - 6 * 60 * min,
      lastUsedAt: now - 6 * 60 * min,
      contentHash: "txt:mock7",
      sizeBytes: 42,
    },
    {
      ...base,
      id: "mock-8",
      kind: "text",
      text: "Remember: the clipboard is a stream, the library is a lake.",
      sourceApp: "Notes",
      sourceWindow: "Ideas",
      tags: [],
      useCount: 1,
      createdAt: now - 7 * 60 * min,
      lastUsedAt: now - 7 * 60 * min,
      contentHash: "txt:mock8",
      sizeBytes: 58,
    },
    {
      ...base,
      id: "mock-9",
      kind: "text",
      text: "Old Wi-Fi password draft",
      sourceApp: "Notes",
      tags: [],
      trashedAt: now - 60 * min,
      useCount: 1,
      createdAt: now - 2 * 24 * 60 * min,
      lastUsedAt: now - 2 * 24 * 60 * min,
      contentHash: "txt:mock9",
      sizeBytes: 24,
    },
  ];
  const snippets: Snippet[] = [
    {
      id: "snip-1",
      title: "Meeting notes",
      body: "## {{date}} — Meeting notes\n\nAttendees:\n- \n\nDecisions:\n- \n\nNext steps:\n- [ ] ",
      createdAt: now - 10 * 24 * 60 * min,
      updatedAt: now - 10 * 24 * 60 * min,
    },
    {
      id: "snip-2",
      title: "Friendly follow-up",
      body: "Hi {{name}},\n\nThanks for taking the time to chat today. I wanted to follow up on our conversation from {{date}}.\n\nBest,\n",
      createdAt: now - 5 * 24 * 60 * min,
      updatedAt: now - 5 * 24 * 60 * min,
    },
    {
      id: "snip-3",
      title: "Bug report",
      body: "**What happened**\n\n**Steps to reproduce**\n1. \n\n**Expected**\n\n**Environment**\n- App version:\n- OS:\n\n_Reported {{datetime}} ({{uuid}})_",
      createdAt: now - 2 * 24 * 60 * min,
      updatedAt: now - 2 * 24 * 60 * min,
    },
  ];
  return { clips, snippets, settings: { ...DEFAULT_SETTINGS } };
}

function loadMock(): MockDB {
  try {
    const raw = localStorage.getItem(MOCK_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as MockDB;
      return {
        clips: parsed.clips ?? [],
        snippets: parsed.snippets ?? [],
        settings: { ...DEFAULT_SETTINGS, ...(parsed.settings ?? {}) },
      };
    }
  } catch {
    // ignore
  }
  const seeded = seedMock();
  saveMock(seeded);
  return seeded;
}

function saveMock(db: MockDB) {
  try {
    localStorage.setItem(MOCK_KEY, JSON.stringify(db));
  } catch {
    // ignore
  }
}

function mockPatchClip(db: MockDB, id: string, patch: ClipPatch): Clip | null {
  const idx = db.clips.findIndex((c) => c.id === id);
  if (idx < 0) return null;
  const clip = { ...db.clips[idx] };
  if (patch.title !== undefined) clip.title = patch.title.trim() || undefined;
  if (patch.text !== undefined) clip.text = patch.text;
  if (patch.tags !== undefined) {
    clip.tags = [
      ...new Set(patch.tags.map(cleanTag).filter(Boolean)),
    ];
  }
  if (patch.note !== undefined) clip.note = patch.note.trim() || undefined;
  if (patch.status !== undefined) clip.status = patch.status || undefined;
  if (patch.pinned !== undefined) clip.pinned = patch.pinned;
  if (patch.saved !== undefined) clip.saved = patch.saved;
  if (patch.archived !== undefined) clip.archived = patch.archived;
  if (patch.sensitive !== undefined) clip.sensitive = patch.sensitive;
  if (patch.snoozedUntil !== undefined) clip.snoozedUntil = patch.snoozedUntil;
  if (patch.clearSnooze) clip.snoozedUntil = undefined;
  db.clips[idx] = clip;
  return clip;
}

async function mockInvoke<T>(cmd: string, args: Record<string, unknown> = {}): Promise<T> {
  const db = loadMock();
  switch (cmd) {
    case "list_clips": {
      return db.clips as unknown as T;
    }
    case "get_clip": {
      return (db.clips.find((c) => c.id === args.id) ?? null) as T;
    }
    case "create_clip": {
      const text = String(args.text ?? "");
      const hash = hashText(text);
      const existing = db.clips.find((c) => c.contentHash === hash && !c.trashedAt);
      if (existing) {
        existing.useCount += 1;
        existing.lastUsedAt = Date.now();
        saveMock(db);
        emitMock();
        return existing as T;
      }
      const now = Date.now();
      const clip: Clip = {
        id: `clip-${now}-${Math.random().toString(36).slice(2, 7)}`,
        kind: (args.kind as Clip["kind"]) || detectKindFromText(text),
        text,
        title: (args.title as string) || undefined,
        sourceApp: "Stash",
        tags: ((args.tags as string[]) ?? []).map(cleanTag).filter(Boolean),
        note: (args.note as string) || undefined,
        pinned: false,
        saved: Boolean(args.saved),
        archived: false,
        sensitive: /sk-|ghp_|password\s*[:=]/i.test(text),
        useCount: 1,
        createdAt: now,
        lastUsedAt: now,
        contentHash: hash,
        sizeBytes: text.length,
      };
      db.clips.unshift(clip);
      saveMock(db);
      emitMock();
      return clip as T;
    }
    case "update_clip": {
      const updated = mockPatchClip(db, String(args.id), (args.patch as ClipPatch) ?? {});
      saveMock(db);
      emitMock();
      return updated as T;
    }
    case "trash_clip": {
      const c = db.clips.find((x) => x.id === args.id);
      if (c) c.trashedAt = Date.now();
      saveMock(db);
      emitMock();
      return undefined as T;
    }
    case "restore_clip": {
      const c = db.clips.find((x) => x.id === args.id);
      if (c) c.trashedAt = undefined;
      saveMock(db);
      emitMock();
      return undefined as T;
    }
    case "purge_clip": {
      db.clips = db.clips.filter((c) => c.id !== args.id);
      saveMock(db);
      emitMock();
      return undefined as T;
    }
    case "empty_trash": {
      db.clips = db.clips.filter((c) => !c.trashedAt);
      saveMock(db);
      emitMock();
      return undefined as T;
    }
    case "clear_history": {
      db.clips = db.clips.filter((c) => c.saved || c.pinned);
      saveMock(db);
      emitMock();
      return undefined as T;
    }
    case "get_clip_image": {
      const c = db.clips.find((x) => x.id === args.id);
      return (c?.thumbData ?? null) as T;
    }
    case "paste_clip": {
      const c = db.clips.find((x) => x.id === args.id);
      if (!c) throw new Error("Clip not found");
      if (c.kind !== "image" && c.text) {
        try {
          await navigator.clipboard.writeText(c.text);
        } catch {
          // clipboard may be blocked in browser preview
        }
        mockClipboardText = c.text;
      }
      c.useCount += 1;
      c.lastUsedAt = Date.now();
      saveMock(db);
      emitMock();
      return undefined as T;
    }
    case "copy_text": {
      const text = String(args.text ?? "");
      try {
        await navigator.clipboard.writeText(text);
      } catch {
        // ignore
      }
      mockClipboardText = text;
      return undefined as T;
    }
    case "paste_text": {
      const text = String(args.text ?? "");
      try {
        await navigator.clipboard.writeText(text);
      } catch {
        // ignore
      }
      mockClipboardText = text;
      return undefined as T;
    }
    case "show_main_window": {
      window.dispatchEvent(new CustomEvent("stash-show-main"));
      return undefined as T;
    }
    case "list_snippets": {
      return db.snippets as unknown as T;
    }
    case "save_snippet": {
      const now = Date.now();
      if (args.id) {
        const idx = db.snippets.findIndex((s) => s.id === args.id);
        if (idx >= 0) {
          db.snippets[idx] = {
            ...db.snippets[idx],
            title: String(args.title),
            body: String(args.body),
            updatedAt: now,
          };
          saveMock(db);
          emitMock();
          return db.snippets[idx] as T;
        }
      }
      const snippet: Snippet = {
        id: `snip-${now}-${Math.random().toString(36).slice(2, 6)}`,
        title: String(args.title),
        body: String(args.body),
        createdAt: now,
        updatedAt: now,
      };
      db.snippets.unshift(snippet);
      saveMock(db);
      emitMock();
      return snippet as T;
    }
    case "delete_snippet": {
      db.snippets = db.snippets.filter((s) => s.id !== args.id);
      saveMock(db);
      emitMock();
      return undefined as T;
    }
    case "get_settings": {
      return db.settings as unknown as T;
    }
    case "update_settings": {
      db.settings = { ...DEFAULT_SETTINGS, ...(args.settings as Settings) };
      // Mirror the Rust history cap: keep the newest unsaved, unpinned clips.
      const limit = db.settings.maxHistory;
      if (limit > 0) {
        const candidates = db.clips
          .filter((c) => !c.saved && !c.pinned && !c.trashedAt)
          .sort((a, b) => b.lastUsedAt - a.lastUsedAt);
        const removeIds = new Set(candidates.slice(limit).map((c) => c.id));
        if (removeIds.size > 0) {
          db.clips = db.clips.filter((c) => !removeIds.has(c.id));
        }
      }
      saveMock(db);
      emitMock();
      return db.settings as unknown as T;
    }
    case "get_autostart": {
      return (localStorage.getItem("stash-desktop-autostart") === "1") as unknown as T;
    }
    case "set_autostart": {
      const enabled = Boolean(args.enabled);
      localStorage.setItem("stash-desktop-autostart", enabled ? "1" : "0");
      return enabled as unknown as T;
    }
    case "show_panel": {
      window.dispatchEvent(new CustomEvent("stash-open-panel"));
      return undefined as T;
    }
    default:
      throw new Error(`Unknown command: ${cmd}`);
  }
}

async function call<T>(cmd: string, args?: Record<string, unknown>): Promise<T> {
  if (isTauri()) {
    return await invoke<T>(cmd, args);
  }
  return await mockInvoke<T>(cmd, args ?? {});
}

// ---------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------

export const api = {
  listClips(filter?: string, tag?: string, query?: string): Promise<Clip[]> {
    return call<Clip[]>("list_clips", { filter, tag, query });
  },
  getClip(id: string): Promise<Clip | null> {
    return call<Clip | null>("get_clip", { id });
  },
  createClip(input: {
    text: string;
    kind?: Clip["kind"];
    title?: string;
    tags?: string[];
    note?: string;
    saved?: boolean;
  }): Promise<Clip> {
    return call<Clip>("create_clip", {
      kind: input.kind,
      text: input.text,
      title: input.title,
      tags: input.tags ?? [],
      note: input.note,
      saved: input.saved,
    });
  },
  updateClip(id: string, patch: ClipPatch): Promise<Clip | null> {
    return call<Clip | null>("update_clip", { id, patch });
  },
  trashClip(id: string): Promise<void> {
    return call<void>("trash_clip", { id });
  },
  restoreClip(id: string): Promise<void> {
    return call<void>("restore_clip", { id });
  },
  purgeClip(id: string): Promise<void> {
    return call<void>("purge_clip", { id });
  },
  emptyTrash(): Promise<void> {
    return call<void>("empty_trash");
  },
  clearHistory(): Promise<void> {
    return call<void>("clear_history");
  },
  getClipImage(id: string): Promise<string | null> {
    return call<string | null>("get_clip_image", { id });
  },
  pasteClip(id: string, plain = false, auto = true): Promise<void> {
    return call<void>("paste_clip", { id, plain, auto });
  },
  copyText(text: string): Promise<void> {
    return call<void>("copy_text", { text });
  },
  pasteText(text: string, auto = true): Promise<void> {
    return call<void>("paste_text", { text, auto });
  },
  showMain(): Promise<void> {
    return call<void>("show_main_window");
  },
  listSnippets(): Promise<Snippet[]> {
    return call<Snippet[]>("list_snippets");
  },
  saveSnippet(id: string | null, title: string, body: string): Promise<Snippet> {
    return call<Snippet>("save_snippet", { id, title, body });
  },
  deleteSnippet(id: string): Promise<void> {
    return call<void>("delete_snippet", { id });
  },
  getSettings(): Promise<Settings> {
    return call<Settings>("get_settings");
  },
  updateSettings(settings: Settings): Promise<Settings> {
    return call<Settings>("update_settings", { settings });
  },
  getAutostart(): Promise<boolean> {
    return call<boolean>("get_autostart");
  },
  setAutostart(enabled: boolean): Promise<boolean> {
    return call<boolean>("set_autostart", { enabled });
  },
  showPanel(): Promise<void> {
    return call<void>("show_panel");
  },
};

export function onClipsChanged(cb: () => void): () => void {
  if (!isTauri()) {
    mockListeners.add(cb);
    return () => mockListeners.delete(cb);
  }
  let unlisten: UnlistenFn | undefined;
  let cancelled = false;
  void listen("clips-changed", cb).then((fn) => {
    if (cancelled) fn();
    else unlisten = fn;
  });
  return () => {
    cancelled = true;
    unlisten?.();
  };
}

export function onPanelShown(cb: () => void): () => void {
  if (!isTauri()) {
    const handler = () => cb();
    window.addEventListener("stash-open-panel", handler);
    return () => window.removeEventListener("stash-open-panel", handler);
  }
  let unlisten: UnlistenFn | undefined;
  let cancelled = false;
  void listen("panel-shown", cb).then((fn) => {
    if (cancelled) fn();
    else unlisten = fn;
  });
  return () => {
    cancelled = true;
    unlisten?.();
  };
}

export function onClipboardSkipped(cb: (reason: string) => void): () => void {
  if (!isTauri()) return () => {};
  let unlisten: UnlistenFn | undefined;
  let cancelled = false;
  void listen<string>("clipboard-skipped", (event) => cb(event.payload)).then((fn) => {
    if (cancelled) fn();
    else unlisten = fn;
  });
  return () => {
    cancelled = true;
    unlisten?.();
  };
}

export async function openUrl(url: string): Promise<void> {
  const normalized = isUrl(url) ? normalizeUrl(url) : url;
  if (isTauri()) {
    await tauriOpenUrl(normalized);
  } else {
    window.open(normalized, "_blank", "noopener");
  }
}

export async function hideCurrentWindow(): Promise<void> {
  if (!isTauri()) return;
  try {
    await getCurrentWindow().hide();
  } catch {
    // ignore
  }
}

export async function startWindowDrag(): Promise<void> {
  if (!isTauri()) return;
  try {
    await getCurrentWindow().startDragging();
  } catch {
    // ignore
  }
}

export function mockGetClipboard(): string {
  return mockClipboardText;
}

export function mockSetClipboard(text: string) {
  mockClipboardText = text;
}

export function titleForClip(text: string): string {
  const t = text.trim();
  if (isUrl(t)) return fallbackTitleFromUrl(normalizeUrl(t));
  return "";
}
