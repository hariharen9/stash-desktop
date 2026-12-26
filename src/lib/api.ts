import { invoke } from "@tauri-apps/api/core";
import { filterClips, type SortMode } from "./search";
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
  type BackupFileEntry,
  type BackupSummary,
  type Clip,
  type ClipFacets,
  type ClipListQuery,
  type ClipPage,
  type UpdateInfo,
  type ClipPatch,
  type ImportItem,
  type ImportResult,
  type Settings,
  type Snippet,
  type TargetApp,
  type VaultItem,
  type VaultItemPatch,
  type VaultStatus,
  type ViewFilter,
  type Workspace,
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
      const label = getCurrentWindow().label;
      if (label === "panel") return "panel";
      return "main";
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
const mockMetaListeners = new Set<() => void>();
const mockVaultListeners = new Set<() => void>();
let mockClipboardText = "";
let mockVaultUnlocked = false;

function emitMock() {
  for (const cb of mockListeners) cb();
}

function emitMetaMock() {
  for (const cb of mockMetaListeners) cb();
}

function emitVaultMock() {
  for (const cb of mockVaultListeners) cb();
}

function mockVaultStatus(db: MockDB): VaultStatus {
  const items = db.vault.items;
  return {
    exists: Boolean(db.vault.passphrase),
    unlocked: mockVaultUnlocked,
    itemCount: items.filter((i) => !i.trashedAt).length,
    trashCount: items.filter((i) => Boolean(i.trashedAt)).length,
  };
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

interface MockVault {
  passphrase: string | null;
  items: VaultItem[];
}

interface MockDB {
  clips: Clip[];
  snippets: Snippet[];
  workspaces: Workspace[];
  settings: Settings;
  vault: MockVault;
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
    isSeed: true,
  };
  const clips: Clip[] = [
    {
      ...base,
      id: "mock-1",
      kind: "link",
      text: "https://github.com/hariharen9/stash",
      title: "hariharen9/stash",
      description: "A self-hosted save-for-later app for links, notes, and images — built with React and Convex.",
      siteName: "github.com",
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
      workspaceId: "ws-1",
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
    {
      ...base,
      id: "mock-10",
      kind: "table",
      text: "Property\tRent\tBHK\n99acres — Lake View\t₹45,000\t3\nMagicBricks — Green Park\t₹42,000\t2\nNoBroker — Metro Heights\t₹38,500\t2",
      title: "Apartment shortlist",
      sourceApp: "Excel",
      sourceWindow: "house-hunt.xlsx",
      tags: ["housing", "shortlist"],
      workspaceId: "ws-1",
      saved: true,
      useCount: 2,
      createdAt: now - 8 * 60 * min,
      lastUsedAt: now - 4 * 60 * min,
      contentHash: "txt:mock10",
      sizeBytes: 140,
    },
    {
      ...base,
      id: "mock-11",
      kind: "files",
      text: "C:\\Users\\demo\\Documents\\Lease Agreement.pdf\nC:\\Users\\demo\\Pictures\\Floorplan.png",
      files: [
        "C:\\Users\\demo\\Documents\\Lease Agreement.pdf",
        "C:\\Users\\demo\\Pictures\\Floorplan.png",
      ],
      title: "Lease Agreement.pdf",
      sourceApp: "Explorer",
      sourceWindow: "Documents",
      tags: ["housing", "documents"],
      saved: true,
      useCount: 1,
      createdAt: now - 9 * 60 * min,
      lastUsedAt: now - 5 * 60 * min,
      contentHash: "files:mock11",
      sizeBytes: 245_760,
    },
    {
      ...base,
      id: "mock-12",
      kind: "image",
      text: "",
      title: "Error dialog screenshot",
      thumbData: sampleSvg(),
      imageWidth: 1280,
      imageHeight: 720,
      ocrText: "Connection refused — retry after checking the local server port 1420.",
      sourceApp: "Snip",
      tags: ["debug"],
      useCount: 1,
      createdAt: now - 11 * 60 * min,
      lastUsedAt: now - 8 * 60 * min,
      contentHash: "img:mock12",
      sizeBytes: 8192,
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
  const workspaces: Workspace[] = [
    {
      id: "ws-1",
      name: "Stash Desktop",
      createdAt: now - 20 * 24 * 60 * min,
      updatedAt: now - 20 * 24 * 60 * min,
    },
    {
      id: "ws-2",
      name: "House hunt",
      createdAt: now - 10 * 24 * 60 * min,
      updatedAt: now - 10 * 24 * 60 * min,
    },
  ];
  return {
    clips,
    snippets,
    workspaces,
    settings: { ...DEFAULT_SETTINGS },
    vault: { passphrase: null, items: [] },
  };
}

function loadMock(): MockDB {
  try {
    const raw = localStorage.getItem(MOCK_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<MockDB>;
      return {
        clips: parsed.clips ?? [],
        snippets: parsed.snippets ?? [],
        workspaces: parsed.workspaces ?? [],
        settings: { ...DEFAULT_SETTINGS, ...(parsed.settings ?? {}) },
        vault: {
          passphrase: parsed.vault?.passphrase ?? null,
          items: parsed.vault?.items ?? [],
        },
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
  if (patch.workspaceId !== undefined) {
    clip.workspaceId = patch.workspaceId.trim() || undefined;
  }
  db.clips[idx] = clip;
  return clip;
}

async function mockInvoke<T>(cmd: string, args: Record<string, unknown> = {}): Promise<T> {
  const db = loadMock();
  switch (cmd) {
    case "list_clips": {
      // Mirror Rust: list payload omits thumbnail blobs; fetched lazily per view.
      return db.clips.map((c) =>
        c.thumbData ? { ...c, thumbData: undefined } : c,
      ) as unknown as T;
    }
    case "get_clip_facets": {
      const now = Date.now();
      const resurfaceCutoff = now - 3 * 86_400_000;
      const active = db.clips.filter((c) => !c.trashedAt && !c.archived);
      const tagMap = new Map<string, number>();
      const srcMap = new Map<string, { sourceApp?: string | null; sourceWindow?: string | null; count: number }>();
      const wsMap = new Map<string, number>();
      for (const c of active) {
        for (const t of c.tags ?? []) {
          const clean = t.trim();
          if (clean) tagMap.set(clean, (tagMap.get(clean) ?? 0) + 1);
        }
        if (c.sourceApp) {
          const key = `${c.sourceApp}\u0000${c.sourceWindow ?? ""}`;
          const prev = srcMap.get(key);
          if (prev) prev.count += 1;
          else srcMap.set(key, { sourceApp: c.sourceApp, sourceWindow: c.sourceWindow ?? null, count: 1 });
        }
        if (c.workspaceId) {
          wsMap.set(c.workspaceId, (wsMap.get(c.workspaceId) ?? 0) + 1);
        }
      }
      const facets: ClipFacets = {
        all: active.length,
        saved: active.filter((c) => c.saved).length,
        pinned: active.filter((c) => c.pinned).length,
        unsaved: active.filter((c) => !c.saved).length,
        snoozed: active.filter((c) => c.snoozedUntil != null && c.snoozedUntil > now).length,
        resurface: active.filter(
          (c) => c.saved && (c.snoozedUntil == null || c.snoozedUntil <= now) && c.lastUsedAt < resurfaceCutoff,
        ).length,
        link: active.filter((c) => c.kind === "link").length,
        image: active.filter((c) => c.kind === "image").length,
        code: active.filter((c) => c.kind === "code").length,
        color: active.filter((c) => c.kind === "color").length,
        text: active.filter((c) => c.kind === "text").length,
        table: active.filter((c) => c.kind === "table").length,
        files: active.filter((c) => c.kind === "files").length,
        archived: db.clips.filter((c) => !c.trashedAt && c.archived).length,
        trash: db.clips.filter((c) => Boolean(c.trashedAt)).length,
        sampleCount: db.clips.filter((c) => c.isSeed).length,
        tags: [...tagMap.entries()]
          .map(([tag, count]) => ({ tag, count }))
          .sort((a, b) => b.count - a.count || a.tag.localeCompare(b.tag)),
        sources: [...srcMap.values()].sort((a, b) => b.count - a.count),
        workspaces: [...wsMap.entries()].map(([workspaceId, count]) => ({ workspaceId, count })),
      };
      return facets as T;
    }
    case "list_backup_files":
      return [] as T;
    case "check_for_updates": {
      const info: UpdateInfo = {
        currentVersion: "0.5.1",
        latestVersion: "0.5.1",
        updateAvailable: false,
        releaseUrl: "https://github.com/hariharen9/stash-desktop/releases/latest",
        releaseNotes: "",
        publishedAt: null,
      };
      return info as T;
    }
    case "list_clips_paged": {
      const q = (args.query as ClipListQuery) ?? {};
      const limit = Math.max(1, Math.min(5000, q.limit ?? 200));
      const offset = Math.max(0, q.offset ?? 0);
      const filtered = filterClips(db.clips, {
        filter: (q.filter as ViewFilter) ?? "all",
        tag: q.tag ?? null,
        source: q.source ?? null,
        workspace: q.workspace ?? null,
        query: q.query ?? "",
        sort: (q.sort as SortMode) ?? "recent",
      });
      const items = filtered
        .slice(offset, offset + limit)
        .map((c) => (c.thumbData ? { ...c, thumbData: undefined } : c));
      const page: ClipPage = {
        items,
        total: filtered.length,
        hasMore: offset + items.length < filtered.length,
      };
      return page as unknown as T;
    }
    case "get_clip_thumbnail": {
      const c = db.clips.find((x) => x.id === args.id);
      return (c?.thumbData ?? null) as unknown as T;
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
      if (c.kind !== "image") {
        const text =
          c.kind === "files" && (c.files?.length ?? 0) > 0
            ? (c.files ?? []).join("\n")
            : c.text;
        if (text) {
          try {
            await navigator.clipboard.writeText(text);
          } catch {
            // clipboard may be blocked in browser preview
          }
          mockClipboardText = text;
        }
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
          emitMetaMock();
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
      emitMetaMock();
      return snippet as T;
    }
    case "delete_snippet": {
      db.snippets = db.snippets.filter((s) => s.id !== args.id);
      saveMock(db);
      emitMetaMock();
      return undefined as T;
    }
    case "list_workspaces": {
      return db.workspaces as unknown as T;
    }
    case "save_workspace": {
      const now = Date.now();
      const name = String(args.name ?? "").trim();
      if (!name) throw new Error("Workspace name is required");
      if (args.id) {
        const idx = db.workspaces.findIndex((w) => w.id === args.id);
        if (idx >= 0) {
          db.workspaces[idx] = { ...db.workspaces[idx], name, updatedAt: now };
          saveMock(db);
          emitMetaMock();
          return db.workspaces[idx] as T;
        }
      }
      const ws: Workspace = {
        id: `ws-${now}-${Math.random().toString(36).slice(2, 6)}`,
        name,
        createdAt: now,
        updatedAt: now,
      };
      db.workspaces.push(ws);
      saveMock(db);
      emitMetaMock();
      return ws as T;
    }
    case "delete_workspace": {
      db.workspaces = db.workspaces.filter((w) => w.id !== args.id);
      for (const c of db.clips) {
        if (c.workspaceId === args.id) c.workspaceId = undefined;
      }
      saveMock(db);
      emitMetaMock();
      emitMock();
      return undefined as T;
    }
    case "rename_tag": {
      const oldClean = cleanTag(String(args.oldTag ?? ""));
      const newClean = cleanTag(String(args.newTag ?? ""));
      if (!oldClean || !newClean) throw new Error("Tag name cannot be empty");
      if (oldClean === newClean) return 0 as unknown as T;
      let count = 0;
      for (const c of db.clips) {
        if (c.tags.includes(oldClean)) {
          c.tags = [...new Set(c.tags.map((t) => (t === oldClean ? newClean : t)))];
          count++;
        }
      }
      saveMock(db);
      emitMock();
      return count as unknown as T;
    }
    case "delete_tag": {
      const clean = cleanTag(String(args.tag ?? ""));
      let count = 0;
      for (const c of db.clips) {
        if (c.tags.includes(clean)) {
          c.tags = c.tags.filter((t) => t !== clean);
          count++;
        }
      }
      saveMock(db);
      emitMock();
      return count as unknown as T;
    }
    case "bulk_import": {
      const items = (args.items as ImportItem[]) ?? [];
      const skipDuplicates = args.skipDuplicates !== false;
      const now = Date.now();
      const seenLinks = new Set(
        db.clips
          .filter((c) => c.kind === "link" && !c.trashedAt)
          .map((c) => c.text.trim()),
      );
      let imported = 0;
      let skipped = 0;
      for (const entry of items) {
        const rawUrl = entry.url?.trim();
        const isLink = entry.type === "link" || Boolean(rawUrl);
        if (isLink) {
          if (!rawUrl) {
            skipped++;
            continue;
          }
          if (seenLinks.has(rawUrl)) {
            if (skipDuplicates) {
              skipped++;
              continue;
            }
          } else {
            seenLinks.add(rawUrl);
          }
          const note =
            entry.text.trim() && entry.text.trim() !== rawUrl
              ? entry.text.trim()
              : undefined;
          db.clips.unshift({
            id: `clip-${now}-${Math.random().toString(36).slice(2, 7)}`,
            kind: "link",
            text: rawUrl,
            title: entry.title,
            description: entry.description,
            siteName: entry.siteName ?? fallbackTitleFromUrl(rawUrl),
            note,
            tags: (entry.tags ?? []).map(cleanTag).filter(Boolean),
            pinned: Boolean(entry.pinned),
            saved: false,
            archived: Boolean(entry.archived),
            sensitive: false,
            loading: false,
            sourceApp: "Import",
            useCount: 1,
            createdAt: entry.createdAt ?? now,
            lastUsedAt: entry.createdAt ?? now,
            contentHash: hashText(rawUrl),
            sizeBytes: rawUrl.length,
          });
          imported++;
        } else {
          const text = entry.text ?? "";
          if (!text.trim()) {
            skipped++;
            continue;
          }
          db.clips.unshift({
            id: `clip-${now}-${Math.random().toString(36).slice(2, 7)}`,
            kind: detectKindFromText(text),
            text,
            title: entry.title,
            description: entry.description,
            tags: (entry.tags ?? []).map(cleanTag).filter(Boolean),
            pinned: Boolean(entry.pinned),
            saved: false,
            archived: Boolean(entry.archived),
            sensitive: false,
            loading: false,
            sourceApp: "Import",
            useCount: 1,
            createdAt: entry.createdAt ?? now,
            lastUsedAt: entry.createdAt ?? now,
            contentHash: hashText(text),
            sizeBytes: text.length,
          });
          imported++;
        }
      }
      saveMock(db);
      emitMock();
      const result: ImportResult = { imported, skipped, enriched: 0 };
      return result as unknown as T;
    }
    case "save_export": {
      const filename = String(args.filename ?? "stash-export.txt");
      const content = String(args.content ?? "");
      try {
        const blob = new Blob([content], { type: "text/plain;charset=utf-8" });
        const url = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = url;
        a.download = filename;
        document.body.appendChild(a);
        a.click();
        a.remove();
        URL.revokeObjectURL(url);
      } catch {
        // ignore download failure in browser preview
      }
      return filename as unknown as T;
    }
    case "get_target_app": {
      const target: TargetApp = { app: "Code", window: "stash-desktop — App.tsx" };
      return target as unknown as T;
    }
    case "ocr_available": {
      return false as unknown as T;
    }
    case "ocr_engine": {
      return "Unavailable (browser preview)" as unknown as T;
    }
    case "ocr_clip": {
      return null as unknown as T;
    }
    case "enrich_clip": {
      const c = db.clips.find((x) => x.id === args.id);
      if (c && c.kind === "link") {
        if (!c.title) c.title = fallbackTitleFromUrl(c.text);
        if (!c.description) c.description = "Link preview (mock enrichment)";
        if (!c.siteName) c.siteName = fallbackTitleFromUrl(c.text);
        c.loading = false;
        saveMock(db);
        emitMock();
      }
      return undefined as T;
    }
    case "load_samples": {
      const seeded = seedMock();
      const userClips = db.clips.filter((c) => !c.isSeed);
      const userSnippets = db.snippets.filter((s) => !/^snip-\d+$/.test(s.id));
      const userWorkspaces = db.workspaces.filter((w) => !/^ws-\d+$/.test(w.id));
      db.clips = [...userClips, ...seeded.clips];
      db.snippets = [...userSnippets, ...seeded.snippets];
      db.workspaces = [...userWorkspaces, ...seeded.workspaces];
      saveMock(db);
      emitMetaMock();
      emitMock();
      return seeded.clips.length as unknown as T;
    }
    case "unload_samples": {
      const removed = db.clips.filter((c) => c.isSeed).length;
      const removedWs = new Set(
        db.workspaces.filter((w) => /^ws-\d+$/.test(w.id)).map((w) => w.id),
      );
      db.clips = db.clips
        .filter((c) => !c.isSeed)
        .map((c) =>
          c.workspaceId && removedWs.has(c.workspaceId)
            ? { ...c, workspaceId: undefined }
            : c,
        );
      db.snippets = db.snippets.filter((s) => !/^snip-\d+$/.test(s.id));
      db.workspaces = db.workspaces.filter((w) => !/^ws-\d+$/.test(w.id));
      saveMock(db);
      emitMetaMock();
      emitMock();
      return removed as unknown as T;
    }
    case "vault_status": {
      return mockVaultStatus(db) as unknown as T;
    }
    case "vault_setup": {
      const passphrase = String(args.passphrase ?? "");
      if (passphrase.length < 6) throw new Error("Passphrase must be at least 6 characters");
      if (db.vault.passphrase) throw new Error("Vault already exists");
      db.vault.passphrase = passphrase;
      mockVaultUnlocked = true;
      saveMock(db);
      emitVaultMock();
      return mockVaultStatus(db) as unknown as T;
    }
    case "vault_unlock": {
      if (!db.vault.passphrase) throw new Error("Vault is not set up");
      if (String(args.passphrase ?? "") !== db.vault.passphrase) {
        throw new Error("Wrong passphrase");
      }
      mockVaultUnlocked = true;
      emitVaultMock();
      return mockVaultStatus(db) as unknown as T;
    }
    case "vault_lock": {
      mockVaultUnlocked = false;
      emitVaultMock();
      return undefined as T;
    }
    case "vault_change_passphrase": {
      if (!db.vault.passphrase) throw new Error("Vault is not set up");
      if (String(args.currentPassphrase ?? "") !== db.vault.passphrase) {
        throw new Error("Wrong passphrase");
      }
      const next = String(args.newPassphrase ?? "");
      if (next.length < 6) throw new Error("New passphrase must be at least 6 characters");
      db.vault.passphrase = next;
      saveMock(db);
      emitVaultMock();
      return undefined as T;
    }
    case "vault_destroy": {
      if (!db.vault.passphrase) throw new Error("Vault is not set up");
      if (String(args.passphrase ?? "") !== db.vault.passphrase) {
        throw new Error("Wrong passphrase");
      }
      db.vault = { passphrase: null, items: [] };
      mockVaultUnlocked = false;
      saveMock(db);
      emitVaultMock();
      return undefined as T;
    }
    case "vault_list_items": {
      if (!mockVaultUnlocked) throw new Error("Vault is locked — unlock it first");
      const items = [...db.vault.items].sort(
        (a, b) => Number(b.pinned) - Number(a.pinned) || b.updatedAt - a.updatedAt,
      );
      return items as unknown as T;
    }
    case "vault_create_item": {
      if (!mockVaultUnlocked) throw new Error("Vault is locked — unlock it first");
      const text = String(args.text ?? "");
      const now = Date.now();
      const item: VaultItem = {
        id: `vault-${now}-${Math.random().toString(36).slice(2, 7)}`,
        kind: (args.kind as Clip["kind"]) || detectKindFromText(text),
        text,
        title: (args.title as string) || undefined,
        tags: ((args.tags as string[]) ?? []).map(cleanTag).filter(Boolean),
        note: (args.note as string) || undefined,
        sensitive: /sk-|ghp_|password\s*[:=]/i.test(text),
        sourceApp: "Vault",
        pinned: false,
        createdAt: now,
        updatedAt: now,
      };
      db.vault.items.unshift(item);
      saveMock(db);
      emitVaultMock();
      return item as unknown as T;
    }
    case "vault_update_item": {
      if (!mockVaultUnlocked) throw new Error("Vault is locked — unlock it first");
      const idx = db.vault.items.findIndex((i) => i.id === args.id);
      if (idx < 0) throw new Error("Vault item not found");
      const patch = (args.patch as VaultItemPatch) ?? {};
      const item = { ...db.vault.items[idx] };
      if (patch.title !== undefined) item.title = patch.title.trim() || undefined;
      if (patch.text !== undefined) item.text = patch.text;
      if (patch.tags !== undefined) item.tags = patch.tags.map(cleanTag).filter(Boolean);
      if (patch.note !== undefined) item.note = patch.note.trim() || undefined;
      if (patch.status !== undefined) item.status = patch.status || undefined;
      if (patch.sensitive !== undefined) item.sensitive = patch.sensitive;
      item.updatedAt = Date.now();
      db.vault.items[idx] = item;
      saveMock(db);
      emitVaultMock();
      return item as unknown as T;
    }
    case "vault_set_pinned": {
      if (!mockVaultUnlocked) throw new Error("Vault is locked — unlock it first");
      const item = db.vault.items.find((i) => i.id === args.id);
      if (item) {
        item.pinned = Boolean(args.pinned);
        item.updatedAt = Date.now();
      }
      saveMock(db);
      emitVaultMock();
      return undefined as T;
    }
    case "vault_trash": {
      if (!mockVaultUnlocked) throw new Error("Vault is locked — unlock it first");
      const item = db.vault.items.find((i) => i.id === args.id);
      if (item) {
        item.trashedAt = Date.now();
        item.updatedAt = Date.now();
      }
      saveMock(db);
      emitVaultMock();
      return undefined as T;
    }
    case "vault_restore": {
      if (!mockVaultUnlocked) throw new Error("Vault is locked — unlock it first");
      const item = db.vault.items.find((i) => i.id === args.id);
      if (item) {
        item.trashedAt = undefined;
        item.updatedAt = Date.now();
      }
      saveMock(db);
      emitVaultMock();
      return undefined as T;
    }
    case "vault_purge": {
      if (!mockVaultUnlocked) throw new Error("Vault is locked — unlock it first");
      db.vault.items = db.vault.items.filter((i) => i.id !== args.id);
      saveMock(db);
      emitVaultMock();
      return undefined as T;
    }
    case "vault_empty_trash": {
      if (!mockVaultUnlocked) throw new Error("Vault is locked — unlock it first");
      const before = db.vault.items.length;
      db.vault.items = db.vault.items.filter((i) => !i.trashedAt);
      saveMock(db);
      emitVaultMock();
      return (before - db.vault.items.length) as unknown as T;
    }
    case "vault_move_clip": {
      if (!mockVaultUnlocked) throw new Error("Vault is locked — unlock it first");
      const idx = db.clips.findIndex((c) => c.id === args.clipId);
      if (idx < 0) throw new Error("Clip not found");
      const clip = db.clips[idx];
      const now = Date.now();
      const item: VaultItem = {
        id: `vault-${now}-${Math.random().toString(36).slice(2, 7)}`,
        kind: clip.kind,
        text: clip.text,
        title: clip.title,
        description: clip.description,
        siteName: clip.siteName,
        thumbnailUrl: clip.thumbnailUrl,
        faviconUrl: clip.faviconUrl,
        html: clip.html,
        rtf: clip.rtf,
        files: clip.files,
        thumbData: clip.thumbData,
        imageWidth: clip.imageWidth,
        imageHeight: clip.imageHeight,
        ocrText: clip.ocrText,
        tags: clip.tags,
        note: clip.note,
        status: clip.status,
        sensitive: clip.sensitive,
        sourceApp: clip.sourceApp,
        sourceWindow: clip.sourceWindow,
        pinned: clip.pinned,
        createdAt: clip.createdAt,
        updatedAt: now,
      };
      db.vault.items.unshift(item);
      db.clips.splice(idx, 1);
      saveMock(db);
      emitMock();
      emitVaultMock();
      return item as unknown as T;
    }
    case "vault_get_item_image": {
      const item = db.vault.items.find((i) => i.id === args.id);
      return (item?.thumbData ?? null) as unknown as T;
    }
    case "vault_paste_item": {
      if (!mockVaultUnlocked) throw new Error("Vault is locked — unlock it first");
      const item = db.vault.items.find((i) => i.id === args.id);
      if (!item) throw new Error("Vault item not found");
      const text =
        item.kind === "files" && item.files?.length ? item.files.join("\n") : item.text;
      if (text) {
        try {
          await navigator.clipboard.writeText(text);
        } catch {
          // ignore
        }
        mockClipboardText = text;
      }
      return undefined as T;
    }
    case "open_vault_in_main": {
      window.dispatchEvent(new CustomEvent("stash-open-vault"));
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
    case "hide_panel": {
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
  listClipsPaged(query: ClipListQuery): Promise<ClipPage> {
    return call<ClipPage>("list_clips_paged", { query });
  },
  getClipFacets(): Promise<ClipFacets> {
    return call<ClipFacets>("get_clip_facets");
  },
  checkForUpdates(): Promise<UpdateInfo> {
    return call<UpdateInfo>("check_for_updates");
  },
  createEncryptedBackup(passphrase: string): Promise<BackupSummary> {
    return call<BackupSummary>("create_encrypted_backup", { passphrase });
  },
  restoreEncryptedBackup(path: string, passphrase: string): Promise<number> {
    return call<number>("restore_encrypted_backup", { path, passphrase });
  },
  listBackupFiles(): Promise<BackupFileEntry[]> {
    return call<BackupFileEntry[]>("list_backup_files");
  },
  getClipImage(id: string): Promise<string | null> {
    return call<string | null>("get_clip_image", { id });
  },
  getClipThumbnail(id: string): Promise<string | null> {
    return call<string | null>("get_clip_thumbnail", { id });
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
  listWorkspaces(): Promise<Workspace[]> {
    return call<Workspace[]>("list_workspaces");
  },
  saveWorkspace(id: string | null, name: string): Promise<Workspace> {
    return call<Workspace>("save_workspace", { id, name });
  },
  deleteWorkspace(id: string): Promise<void> {
    return call<void>("delete_workspace", { id });
  },
  renameTag(oldTag: string, newTag: string): Promise<number> {
    return call<number>("rename_tag", { oldTag, newTag });
  },
  deleteTag(tag: string): Promise<number> {
    return call<number>("delete_tag", { tag });
  },
  bulkImport(
    items: ImportItem[],
    skipDuplicates: boolean,
    enrichMissingMetadata: boolean,
  ): Promise<ImportResult> {
    return call<ImportResult>("bulk_import", {
      items,
      skipDuplicates,
      enrichMissingMetadata,
    });
  },
  saveExport(filename: string, content: string): Promise<string> {
    return call<string>("save_export", { filename, content });
  },
  getTargetApp(): Promise<TargetApp | null> {
    return call<TargetApp | null>("get_target_app");
  },
  ocrAvailable(): Promise<boolean> {
    return call<boolean>("ocr_available");
  },
  ocrEngine(): Promise<string> {
    return call<string>("ocr_engine");
  },
  ocrClip(id: string): Promise<string | null> {
    return call<string | null>("ocr_clip", { id });
  },
  enrichClip(id: string): Promise<void> {
    return call<void>("enrich_clip", { id });
  },
  loadSamples(): Promise<number> {
    return call<number>("load_samples");
  },
  unloadSamples(): Promise<number> {
    return call<number>("unload_samples");
  },
  vaultStatus(): Promise<VaultStatus> {
    return call<VaultStatus>("vault_status");
  },
  vaultSetup(passphrase: string): Promise<VaultStatus> {
    return call<VaultStatus>("vault_setup", { passphrase });
  },
  vaultUnlock(passphrase: string): Promise<VaultStatus> {
    return call<VaultStatus>("vault_unlock", { passphrase });
  },
  vaultLock(): Promise<void> {
    return call<void>("vault_lock");
  },
  vaultChangePassphrase(
    currentPassphrase: string,
    newPassphrase: string,
  ): Promise<void> {
    return call<void>("vault_change_passphrase", {
      currentPassphrase,
      newPassphrase,
    });
  },
  vaultDestroy(passphrase: string): Promise<void> {
    return call<void>("vault_destroy", { passphrase });
  },
  vaultListItems(): Promise<VaultItem[]> {
    return call<VaultItem[]>("vault_list_items");
  },
  vaultCreateItem(input: {
    text: string;
    kind?: VaultItem["kind"];
    title?: string;
    tags?: string[];
    note?: string;
  }): Promise<VaultItem> {
    return call<VaultItem>("vault_create_item", {
      text: input.text,
      kind: input.kind,
      title: input.title,
      tags: input.tags ?? [],
      note: input.note,
    });
  },
  vaultUpdateItem(id: string, patch: VaultItemPatch): Promise<VaultItem> {
    return call<VaultItem>("vault_update_item", { id, patch });
  },
  vaultSetPinned(id: string, pinned: boolean): Promise<void> {
    return call<void>("vault_set_pinned", { id, pinned });
  },
  vaultTrash(id: string): Promise<void> {
    return call<void>("vault_trash", { id });
  },
  vaultRestore(id: string): Promise<void> {
    return call<void>("vault_restore", { id });
  },
  vaultPurge(id: string): Promise<void> {
    return call<void>("vault_purge", { id });
  },
  vaultEmptyTrash(): Promise<number> {
    return call<number>("vault_empty_trash");
  },
  vaultMoveClip(clipId: string): Promise<VaultItem> {
    return call<VaultItem>("vault_move_clip", { clipId });
  },
  vaultGetItemImage(id: string): Promise<string | null> {
    return call<string | null>("vault_get_item_image", { id });
  },
  vaultPasteItem(id: string, plain = false, auto = true): Promise<void> {
    return call<void>("vault_paste_item", { id, plain, auto });
  },
  openVaultInMain(): Promise<void> {
    return call<void>("open_vault_in_main");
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
  hidePanel(): Promise<void> {
    return call<void>("hide_panel");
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

export function onMetaChanged(cb: () => void): () => void {
  if (!isTauri()) {
    mockMetaListeners.add(cb);
    return () => mockMetaListeners.delete(cb);
  }
  let unlisten: UnlistenFn | undefined;
  let cancelled = false;
  void listen("meta-changed", cb).then((fn) => {
    if (cancelled) fn();
    else unlisten = fn;
  });
  return () => {
    cancelled = true;
    unlisten?.();
  };
}

export function onPanelHidden(cb: () => void): () => void {
  if (!isTauri()) return () => {};
  let unlisten: UnlistenFn | undefined;
  let cancelled = false;
  void listen("panel-hidden", cb).then((fn) => {
    if (cancelled) fn();
    else unlisten = fn;
  });
  return () => {
    cancelled = true;
    unlisten?.();
  };
}

export function onVaultChanged(cb: () => void): () => void {
  if (!isTauri()) {
    mockVaultListeners.add(cb);
    return () => mockVaultListeners.delete(cb);
  }
  let unlisten: UnlistenFn | undefined;
  let cancelled = false;
  void listen("vault-changed", cb).then((fn) => {
    if (cancelled) fn();
    else unlisten = fn;
  });
  return () => {
    cancelled = true;
    unlisten?.();
  };
}

export function onVaultLocked(cb: () => void): () => void {
  if (!isTauri()) {
    mockVaultListeners.add(cb);
    return () => mockVaultListeners.delete(cb);
  }
  let unlisten: UnlistenFn | undefined;
  let cancelled = false;
  void listen("vault-locked", cb).then((fn) => {
    if (cancelled) fn();
    else unlisten = fn;
  });
  return () => {
    cancelled = true;
    unlisten?.();
  };
}

export function onOpenVault(cb: () => void): () => void {
  if (!isTauri()) {
    const handler = () => cb();
    window.addEventListener("stash-open-vault", handler);
    return () => window.removeEventListener("stash-open-vault", handler);
  }
  let unlisten: UnlistenFn | undefined;
  let cancelled = false;
  void listen("open-vault", cb).then((fn) => {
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

export async function openFilePath(path: string): Promise<void> {
  if (!isTauri()) return;
  await invoke("open_file_path", { path });
}

export async function revealFilePath(path: string): Promise<void> {
  if (!isTauri()) return;
  await invoke("reveal_file_path", { path });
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
