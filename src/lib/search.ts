import { clipTitle, effectiveKind } from "./detect";
import type { Clip, ViewFilter } from "./types";

export type SortMode = "recent" | "oldest" | "used" | "az";

const DAY_MS = 86_400_000;

const SYNONYMS: Record<string, string[]> = {
  screenshot: ["image", "screen", "snip"],
  screenshot_: [],
  image: ["img", "picture", "photo", "screenshot"],
  picture: ["image", "photo"],
  photo: ["image", "picture"],
  link: ["url", "http", "https", "www"],
  url: ["link", "http", "https"],
  video: ["youtube", "vimeo", "watch"],
  repo: ["github", "repository"],
  repository: ["github", "repo"],
  code: ["snippet", "json", "function", "const"],
  color: ["colour", "hex", "rgb"],
  colour: ["color", "hex", "rgb"],
  note: ["text", "todo", "checklist"],
  todo: ["checklist", "- [ ]"],
  file: ["files", "path", "folder"],
  files: ["file", "folder", "path"],
  table: ["spreadsheet", "tsv", "csv", "rows"],
  spreadsheet: ["table", "excel", "tsv"],
  mail: ["email"],
  email: ["mail"],
  secret: ["sensitive", "password", "token"],
  password: ["secret", "sensitive"],
};

export function clipHaystack(clip: Clip): string {
  return [
    clip.title ?? "",
    clip.text,
    clip.note ?? "",
    clip.tags.join(" "),
    clip.sourceApp ?? "",
    clip.sourceWindow ?? "",
    clip.status ?? "",
    clip.kind,
    clip.description ?? "",
    clip.siteName ?? "",
    clip.ocrText ?? "",
    (clip.files ?? []).join(" "),
  ]
    .join(" ")
    .toLowerCase();
}

function matchesWord(haystack: string, word: string): boolean {
  if (haystack.includes(word)) return true;
  const syns = SYNONYMS[word];
  if (!syns) return false;
  return syns.some((s) => s && haystack.includes(s));
}

export function isDueSnooze(clip: Clip, now = Date.now()): boolean {
  return clip.snoozedUntil != null && clip.snoozedUntil > 0 && clip.snoozedUntil <= now;
}

function isResurfaceCandidate(clip: Clip, now: number): boolean {
  if (!clip.saved || clip.pinned) return false;
  if (isDueSnooze(clip, now)) return true;
  return now - clip.lastUsedAt >= 2 * DAY_MS;
}

export function filterClips(
  clips: Clip[],
  opts: {
    filter: ViewFilter;
    tag?: string | null;
    source?: string | null;
    workspace?: string | null;
    query?: string;
    sort?: SortMode;
  },
): Clip[] {
  const {
    filter,
    tag = null,
    source = null,
    workspace = null,
    query = "",
    sort = "recent",
  } = opts;
  const words = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const now = Date.now();

  const matched = clips.filter((clip) => {
    const trashed = Boolean(clip.trashedAt);
    if (filter === "trash") {
      if (!trashed) return false;
    } else {
      if (trashed) return false;
      if (filter === "archived") {
        if (!clip.archived) return false;
      } else if (clip.archived) {
        return false;
      }
    }
    if (filter !== "trash" && filter !== "archived") {
      const snoozedFuture =
        clip.snoozedUntil != null && clip.snoozedUntil > 0 && clip.snoozedUntil > now;
      if (filter === "snoozed") {
        if (!snoozedFuture) return false;
      } else if (snoozedFuture) {
        return false;
      }
    }
    switch (filter) {
      case "saved":
        if (!clip.saved) return false;
        break;
      case "pinned":
        if (!clip.pinned) return false;
        break;
      case "history":
        if (clip.saved) return false;
        break;
      case "untagged":
        if (clip.tags.length > 0) return false;
        break;
      case "resurface":
        if (!isResurfaceCandidate(clip, now)) return false;
        break;
      case "link":
      case "image":
      case "code":
      case "color":
      case "text":
      case "table":
      case "files":
        if (effectiveKind(clip) !== filter) return false;
        break;
      default:
        break;
    }
    if (tag && !clip.tags.includes(tag)) return false;
    if (workspace && clip.workspaceId !== workspace) return false;
    if (source) {
      const app = (clip.sourceApp ?? "").toLowerCase();
      if (app !== source.toLowerCase()) return false;
    }
    if (words.length > 0) {
      const hay = clipHaystack(clip);
      return words.every((w) => matchesWord(hay, w));
    }
    return true;
  });

  if (filter === "resurface") {
    return [...matched].sort((a, b) => {
      const aDue = isDueSnooze(a, now) ? 0 : 1;
      const bDue = isDueSnooze(b, now) ? 0 : 1;
      return aDue - bDue || a.lastUsedAt - b.lastUsedAt;
    });
  }
  return sortClips(matched, sort, now);
}

export function sortClips(
  clips: Clip[],
  sort: SortMode,
  now = Date.now(),
): Clip[] {
  return [...clips].sort((a, b) => {
    if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;
    const aDue = isDueSnooze(a, now);
    const bDue = isDueSnooze(b, now);
    if (aDue !== bDue) return aDue ? -1 : 1;
    if (sort === "oldest") return a.createdAt - b.createdAt;
    if (sort === "used") return b.useCount - a.useCount || b.lastUsedAt - a.lastUsedAt;
    if (sort === "az") return clipTitle(a).localeCompare(clipTitle(b));
    return b.lastUsedAt - a.lastUsedAt;
  });
}

export function splitHighlight(
  text: string,
  query: string,
): Array<{ text: string; match: boolean }> {
  const words = query.trim().split(/\s+/).filter(Boolean);
  if (!words.length || !text) return [{ text, match: false }];
  const escaped = words.map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
  const regex = new RegExp(`(${escaped.join("|")})`, "gi");
  const parts = text.split(regex);
  const lowerWords = new Set(words.map((w) => w.toLowerCase()));
  return parts
    .filter((p) => p.length > 0)
    .map((part) => ({
      text: part,
      match: lowerWords.has(part.toLowerCase()),
    }));
}

export function collectTags(clips: Clip[]): Array<{ tag: string; count: number }> {
  const map = new Map<string, number>();
  for (const clip of clips) {
    if (clip.trashedAt || clip.archived) continue;
    for (const tag of clip.tags) map.set(tag, (map.get(tag) ?? 0) + 1);
  }
  return [...map.entries()]
    .map(([tag, count]) => ({ tag, count }))
    .sort((a, b) => b.count - a.count || a.tag.localeCompare(b.tag));
}

export function collectSources(clips: Clip[]): Array<{ source: string; count: number }> {
  const map = new Map<string, number>();
  for (const clip of clips) {
    if (clip.trashedAt || clip.archived) continue;
    const app = clip.sourceApp?.trim();
    if (!app) continue;
    map.set(app, (map.get(app) ?? 0) + 1);
  }
  return [...map.entries()]
    .map(([source, count]) => ({ source, count }))
    .sort((a, b) => b.count - a.count || a.source.localeCompare(b.source));
}

export function countForFilter(
  clips: Clip[],
  filter: ViewFilter,
  now = Date.now(),
): number {
  return clips.filter((clip) => {
    if (filter === "trash") return Boolean(clip.trashedAt);
    if (clip.trashedAt) return false;
    if (filter === "archived") return clip.archived;
    if (clip.archived) return false;
    const snoozedFuture =
      clip.snoozedUntil != null && clip.snoozedUntil > 0 && clip.snoozedUntil > now;
    if (filter === "snoozed") return snoozedFuture;
    if (snoozedFuture) return false;
    if (filter === "all") return true;
    if (filter === "saved") return clip.saved;
    if (filter === "pinned") return clip.pinned;
    if (filter === "history") return !clip.saved;
    if (filter === "untagged") return clip.tags.length === 0;
    if (filter === "resurface") return isResurfaceCandidate(clip, now);
    return effectiveKind(clip) === filter;
  }).length;
}
