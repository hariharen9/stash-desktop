import type { Clip, ClipKind } from "./types";

export interface LinkKindInfo {
  kind: string;
  label: string;
  color: string;
  host: string;
  ytId?: string;
  ytStart?: number | null;
  ghRepo?: { owner: string; repo: string };
}

const URL_RE = /^(https?:\/\/)?([\w-]+\.)+[a-z]{2,24}(\/\S*)?$/i;
const JWT_LIKE_RE = /^eyJ[A-Za-z0-9_-]{8,}\.eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]+$/;
const COLOR_RE =
  /^(#([0-9a-f]{3}|[0-9a-f]{4}|[0-9a-f]{6}|[0-9a-f]{8})|rgba?\(\s*\d{1,3}\s*,\s*\d{1,3}\s*,\s*\d{1,3}(?:\s*,\s*(?:0|1|0?\.\d+))?\s*\)|hsla?\(\s*\d{1,3}\s*,\s*\d{1,3}%\s*,\s*\d{1,3}%(?:\s*,\s*(?:0|1|0?\.\d+))?\s*\))$/i;

export function isUrl(input: string): boolean {
  const s = input.trim();
  if (!s || /\s/.test(s) || JWT_LIKE_RE.test(s)) return false;
  return URL_RE.test(s);
}

export function normalizeUrl(input: string): string {
  const s = input.trim();
  return /^https?:\/\//i.test(s) ? s : `https://${s}`;
}

export function hostname(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return url;
  }
}

export function fallbackTitleFromUrl(url: string): string {
  try {
    const u = new URL(url);
    const last = u.pathname.split("/").filter(Boolean).pop();
    if (!last) return hostname(url);
    return decodeURIComponent(last)
      .replace(/[-_]+/g, " ")
      .replace(/^./, (c) => c.toUpperCase());
  } catch {
    return url;
  }
}

export function isColorText(input: string): boolean {
  return COLOR_RE.test(input.trim());
}

export function extractYouTubeId(rawUrl: string): string | null {
  try {
    const u = new URL(rawUrl);
    const host = u.hostname.replace(/^(www\.|m\.|music\.)/, "").toLowerCase();
    if (host === "youtu.be") {
      const id = u.pathname.split("/").filter(Boolean)[0];
      return id && /^[\w-]{11}$/.test(id) ? id : null;
    }
    if (host === "youtube.com" || host === "youtube-nocookie.com") {
      const v = u.searchParams.get("v");
      if (v && /^[\w-]{11}$/.test(v)) return v;
      const parts = u.pathname.split("/").filter(Boolean);
      if (
        parts.length >= 2 &&
        (parts[0] === "shorts" || parts[0] === "live" || parts[0] === "embed")
      ) {
        return /^[\w-]{11}$/.test(parts[1]) ? parts[1] : null;
      }
    }
    return null;
  } catch {
    return null;
  }
}

export function parseYouTubeStartSeconds(rawUrl: string): number | null {
  try {
    const u = new URL(rawUrl);
    const raw = u.searchParams.get("t") ?? u.searchParams.get("start");
    if (!raw) return null;
    if (/^\d+$/.test(raw)) return Number(raw);
    const m = raw.match(/^(?:(\d+)h)?(?:(\d+)m)?(?:(\d+)s?)?$/i);
    if (!m) return null;
    const secs =
      Number(m[1] ?? 0) * 3600 +
      Number(m[2] ?? 0) * 60 +
      Number(m[3] ?? 0);
    return secs > 0 ? secs : null;
  } catch {
    return null;
  }
}

export function formatDuration(seconds: number): string {
  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  const s = seconds % 60;
  const pad = (n: number) => String(n).padStart(2, "0");
  return h > 0 ? `${h}:${pad(m)}:${pad(s)}` : `${m}:${pad(s)}`;
}

export function detectLinkInfo(rawUrl: string): LinkKindInfo {
  const url = normalizeUrl(rawUrl);
  let host = "";
  try {
    host = new URL(url).hostname.replace(/^www\./, "").toLowerCase();
  } catch {
    host = hostname(url);
  }

  const ytId = extractYouTubeId(url);
  if (ytId) {
    return {
      kind: "youtube",
      label: "youtube",
      color: "#ff6b6b",
      host,
      ytId,
      ytStart: parseYouTubeStartSeconds(url),
    };
  }
  try {
    const u = new URL(url);
    const parts = u.pathname.split("/").filter(Boolean);
    if (host === "github.com" && parts.length >= 2) {
      return {
        kind: "github",
        label: "github",
        color: "#d0bfff",
        host,
        ghRepo: { owner: parts[0], repo: parts[1] },
      };
    }
    if (
      (host === "x.com" || host === "twitter.com") &&
      parts.length >= 3 &&
      parts[1] === "status"
    ) {
      return { kind: "x", label: "x post", color: "#dee2e6", host };
    }
    if (host === "reddit.com" || host === "old.reddit.com") {
      return { kind: "reddit", label: "reddit", color: "#ffa94d", host };
    }
    if (host === "news.ycombinator.com" && parts[0] === "item") {
      return { kind: "hn", label: "hacker news", color: "#ff922b", host };
    }
    if (host === "stackoverflow.com" && parts[0] === "questions") {
      return { kind: "stackoverflow", label: "stackoverflow", color: "#ffd43b", host };
    }
    if (host === "npmjs.com" && parts[0] === "package") {
      return { kind: "npm", label: "npm", color: "#ffa8a8", host };
    }
    if (host === "pypi.org" && parts[0] === "project") {
      return { kind: "pypi", label: "pypi", color: "#74c0fc", host };
    }
    if (host === "open.spotify.com") {
      return { kind: "spotify", label: "spotify", color: "#69db7c", host };
    }
    if (host === "vimeo.com") {
      return { kind: "vimeo", label: "vimeo", color: "#4dabf7", host };
    }
    if (host === "figma.com") {
      return { kind: "figma", label: "figma", color: "#f783ac", host };
    }
    if (/^[a-z]{2,3}\.wikipedia\.org$/.test(host)) {
      return { kind: "wikipedia", label: "wiki", color: "#e9ecef", host };
    }
    const lower = u.pathname.toLowerCase();
    if (lower.endsWith(".pdf")) {
      return { kind: "pdf", label: "pdf", color: "#ffc9c9", host };
    }
    if (/\.(png|jpe?g|webp|gif|avif)$/i.test(lower)) {
      return { kind: "image", label: "image", color: "#ff7eb6", host };
    }
  } catch {
    // generic link
  }
  return { kind: "link", label: "link", color: "#74c0fc", host };
}

export function detectLanguage(text: string): string | null {
  const t = text.trim();
  if (!t) return null;
  if (
    (t.startsWith("{") && t.endsWith("}")) ||
    (t.startsWith("[") && t.endsWith("]"))
  ) {
    try {
      JSON.parse(t);
      return "json";
    } catch {
      // continue
    }
  }
  if (/^#!\/bin\/(ba)?sh|^\s*(npm|git|cd|curl|echo|sudo)\s+|^\s*export\s+[A-Za-z_]\w*=/m.test(t)) {
    return "shell";
  }
  if (/^\s*(SELECT|INSERT INTO|UPDATE|DELETE FROM|CREATE TABLE)\b/im.test(t)) {
    return "sql";
  }
  if (/^\s*(def |import |from \w+ import|class \w+.*:)/m.test(t)) return "python";
  if (/\b(fn |let mut |pub fn |use \w+::|impl )\b/.test(t)) return "rust";
  const hasRealHtml =
    /<!doctype html/i.test(t) ||
    /<\/[a-z][\w-]*>/i.test(t) ||
    /<(br|hr|img|input|meta|link|source|area|base|col|embed|param|track|wbr)(\s[^>]*)?\/?>/i.test(
      t,
    );
  if (hasRealHtml) return "html";
  if (/^\s*(import|export|const|let|var|function|interface|type)\b/m.test(t)) {
    return /:\s*(string|number|boolean|Record|Array)/.test(t) ? "typescript" : "javascript";
  }
  if (/^\s*[.#][\w-]+\s*\{[^}]*\}/m.test(t)) return "css";
  if (/^\s*#{1,6}\s+\S/m.test(t)) return "markdown";
  return null;
}

export function isTableText(text: string): boolean {
  const lines = text
    .split(/\r?\n/)
    .map((l) => l.trimEnd())
    .filter((l) => l.trim().length > 0);
  if (lines.length < 2) return false;
  const counts = lines.map((l) => l.split("\t").length - 1);
  const first = counts[0];
  return first >= 1 && counts.every((c) => c === first);
}

export function parseTableRows(text: string): string[][] {
  return text
    .split(/\r?\n/)
    .filter((l) => l.trim().length > 0)
    .map((l) => l.replace(/\r$/, "").split("\t"));
}

export function detectKindFromText(text: string): ClipKind {
  const t = text.trim();
  if (!t) return "text";
  if (isUrl(t)) return "link";
  if (isColorText(t)) return "color";
  if (isTableText(text)) return "table";
  if (detectLanguage(t)) return "code";
  return "text";
}

export function effectiveKind(clip: Clip): ClipKind {
  if (clip.kind === "image") return "image";
  if (clip.kind === "files" || (clip.files && clip.files.length > 0)) return "files";
  if (clip.kind === "table" || isTableText(clip.text)) return "table";
  if (clip.kind === "link" && clip.text && isUrl(clip.text.trim())) return "link";
  if (clip.kind === "color" && clip.text && isColorText(clip.text)) return "color";
  if (clip.kind === "code") return "code";
  if (clip.text && isUrl(clip.text.trim())) return "link";
  if (clip.text && isColorText(clip.text)) return "color";
  return clip.kind || "text";
}

export function clipTitle(clip: Clip): string {
  if (clip.title && clip.title.trim()) return clip.title.trim();
  if (clip.kind === "image") return clip.note || "Image clip";
  if (clip.kind === "files") {
    const files = clip.files ?? [];
    if (files.length === 1) return files[0].split(/[\\/]/).pop() || files[0];
    return `${files.length} file${files.length === 1 ? "" : "s"}`;
  }
  if (clip.kind === "link" || isUrl(clip.text.trim())) {
    return fallbackTitleFromUrl(normalizeUrl(clip.text.trim()));
  }
  if (clip.kind === "table") {
    const rows = parseTableRows(clip.text);
    if (rows.length > 0) {
      const joined = rows[0].filter(Boolean).join(" | ");
      return joined.length > 80 ? `${joined.slice(0, 80)}…` : joined || "Table";
    }
    return "Table";
  }
  const firstLine = clip.text.split("\n").find((l) => l.trim()) ?? "";
  return firstLine.length > 80 ? `${firstLine.slice(0, 80)}…` : firstLine || "Untitled";
}

export function cleanTag(raw: string): string {
  return raw
    .trim()
    .toLowerCase()
    .replace(/^#/, "")
    .replace(/\s+/g, "-")
    .replace(/[^a-z0-9_-]/g, "")
    .slice(0, 32);
}

export function extractInlineTags(input: string): {
  cleanText: string;
  tags: string[];
} {
  const found = new Set<string>();
  const cleaned = input
    .replace(/(^|\s)#([a-z0-9_-]{1,32})(?=\s|$)/gi, (_m, prefix, tag) => {
      found.add(String(tag).toLowerCase());
      return prefix;
    })
    .replace(/[ \t]+\n/g, "\n")
    .replace(/[ \t]{2,}/g, " ")
    .trim();
  return { cleanText: cleaned, tags: [...found] };
}
