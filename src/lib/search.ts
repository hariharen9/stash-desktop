import { clipTitle, effectiveKind } from "./detect";
import type { Clip, ViewFilter } from "./types";

export type SortMode = "recent" | "oldest" | "used" | "az";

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
  ]
    .join(" ")
    .toLowerCase();
}

export function filterClips(
  clips: Clip[],
  opts: {
    filter: ViewFilter;
    tag?: string | null;
    source?: string | null;
    query?: string;
    sort?: SortMode;
  },
): Clip[] {
  const { filter, tag = null, source = null, query = "", sort = "recent" } = opts;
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
      if (clip.snoozedUntil && clip.snoozedUntil > now) return false;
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
      case "link":
      case "image":
      case "code":
      case "color":
      case "text":
        if (effectiveKind(clip) !== filter) return false;
        break;
      default:
        break;
    }
    if (tag && !clip.tags.includes(tag)) return false;
    if (source) {
      const app = (clip.sourceApp ?? "").toLowerCase();
      if (app !== source.toLowerCase()) return false;
    }
    if (words.length > 0) {
      const hay = clipHaystack(clip);
      return words.every((w) => hay.includes(w));
    }
    return true;
  });

  return sortClips(matched, sort);
}

export function sortClips(clips: Clip[], sort: SortMode): Clip[] {
  return [...clips].sort((a, b) => {
    if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;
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
    .map((part) => ({ text: part, match: lowerWords.has(part.toLowerCase()) }));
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

export function countForFilter(clips: Clip[], filter: ViewFilter): number {
  return clips.filter((clip) => {
    if (filter === "trash") return Boolean(clip.trashedAt);
    if (clip.trashedAt) return false;
    if (filter === "archived") return clip.archived;
    if (clip.archived) return false;
    if (filter === "all") return true;
    if (filter === "saved") return clip.saved;
    if (filter === "pinned") return clip.pinned;
    if (filter === "history") return !clip.saved;
    if (filter === "untagged") return clip.tags.length === 0;
    return effectiveKind(clip) === filter;
  }).length;
}
