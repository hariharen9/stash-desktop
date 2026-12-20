import type { Clip } from "./types";

export type SourceCategory =
  | "ai"
  | "browser"
  | "editor"
  | "terminal"
  | "files"
  | "design"
  | "notes"
  | "chat"
  | "other";

export interface ParsedSource {
  /** Case-insensitive canonical app key (e.g. "brave", "code", "explorer"). */
  appKey: string;
  /** Human-friendly app name (e.g. "Brave", "VS Code", "Explorer"). */
  appName: string;
  /** Optional site / project / folder extracted from sourceWindow (e.g. "Claude", "stash-desktop"). */
  subLabel?: string;
  /** Normalized key for sub-source grouping/filtering. */
  subKey?: string;
  /** Extra window detail (e.g. tab title or filename) suitable for tooltips. */
  detail?: string;
  /** Best short label to display on clip cards and rows. */
  chipLabel: string;
  /** Rich tooltip describing app, sub-source, and window detail. */
  tooltip: string;
  /** Category used to choose the icon and accent color. */
  category: SourceCategory;
  /** Category for the parent app itself (used in sidebar parent rows). */
  appCategory: SourceCategory;
}

export interface SmartSourceSub {
  key: string;
  label: string;
  category: SourceCategory;
  count: number;
}

export interface SmartSourceGroup {
  appKey: string;
  appName: string;
  category: SourceCategory;
  count: number;
  rawNames: string[];
  subs: SmartSourceSub[];
}

const APP_ALIASES: Record<string, { key: string; name: string; category: SourceCategory }> = {
  brave: { key: "brave", name: "Brave", category: "browser" },
  "brave browser": { key: "brave", name: "Brave", category: "browser" },
  chrome: { key: "chrome", name: "Chrome", category: "browser" },
  "google chrome": { key: "chrome", name: "Chrome", category: "browser" },
  msedge: { key: "edge", name: "Edge", category: "browser" },
  edge: { key: "edge", name: "Edge", category: "browser" },
  "microsoft edge": { key: "edge", name: "Edge", category: "browser" },
  firefox: { key: "firefox", name: "Firefox", category: "browser" },
  "mozilla firefox": { key: "firefox", name: "Firefox", category: "browser" },
  arc: { key: "arc", name: "Arc", category: "browser" },
  safari: { key: "safari", name: "Safari", category: "browser" },
  opera: { key: "opera", name: "Opera", category: "browser" },
  vivaldi: { key: "vivaldi", name: "Vivaldi", category: "browser" },
  zen: { key: "zen", name: "Zen", category: "browser" },
  "zen browser": { key: "zen", name: "Zen", category: "browser" },
  browser: { key: "browser", name: "Browser", category: "browser" },
  code: { key: "code", name: "VS Code", category: "editor" },
  "visual studio code": { key: "code", name: "VS Code", category: "editor" },
  cursor: { key: "cursor", name: "Cursor", category: "editor" },
  windsurf: { key: "windsurf", name: "Windsurf", category: "editor" },
  zed: { key: "zed", name: "Zed", category: "editor" },
  sublime_text: { key: "sublime", name: "Sublime Text", category: "editor" },
  "sublime text": { key: "sublime", name: "Sublime Text", category: "editor" },
  idea64: { key: "intellij", name: "IntelliJ IDEA", category: "editor" },
  pycharm64: { key: "pycharm", name: "PyCharm", category: "editor" },
  webstorm64: { key: "webstorm", name: "WebStorm", category: "editor" },
  goland64: { key: "goland", name: "GoLand", category: "editor" },
  rider64: { key: "rider", name: "Rider", category: "editor" },
  xcode: { key: "xcode", name: "Xcode", category: "editor" },
  neovim: { key: "neovim", name: "Neovim", category: "editor" },
  nvim: { key: "neovim", name: "Neovim", category: "editor" },
  vim: { key: "vim", name: "Vim", category: "editor" },
  windowsterminal: { key: "terminal", name: "Terminal", category: "terminal" },
  wt: { key: "terminal", name: "Terminal", category: "terminal" },
  terminal: { key: "terminal", name: "Terminal", category: "terminal" },
  iterm2: { key: "iterm2", name: "iTerm2", category: "terminal" },
  iterm: { key: "iterm2", name: "iTerm2", category: "terminal" },
  warp: { key: "warp", name: "Warp", category: "terminal" },
  alacritty: { key: "alacritty", name: "Alacritty", category: "terminal" },
  wezterm: { key: "wezterm", name: "WezTerm", category: "terminal" },
  kitty: { key: "kitty", name: "Kitty", category: "terminal" },
  ghostty: { key: "ghostty", name: "Ghostty", category: "terminal" },
  powershell: { key: "powershell", name: "PowerShell", category: "terminal" },
  pwsh: { key: "powershell", name: "PowerShell", category: "terminal" },
  cmd: { key: "cmd", name: "Command Prompt", category: "terminal" },
  explorer: { key: "explorer", name: "Explorer", category: "files" },
  finder: { key: "finder", name: "Finder", category: "files" },
  nautilus: { key: "files", name: "Files", category: "files" },
  figma: { key: "figma", name: "Figma", category: "design" },
  canva: { key: "canva", name: "Canva", category: "design" },
  photoshop: { key: "photoshop", name: "Photoshop", category: "design" },
  illustrator: { key: "illustrator", name: "Illustrator", category: "design" },
  sketch: { key: "sketch", name: "Sketch", category: "design" },
  blender: { key: "blender", name: "Blender", category: "design" },
  notes: { key: "notes", name: "Notes", category: "notes" },
  notion: { key: "notion", name: "Notion", category: "notes" },
  obsidian: { key: "obsidian", name: "Obsidian", category: "notes" },
  excel: { key: "excel", name: "Excel", category: "notes" },
  slack: { key: "slack", name: "Slack", category: "chat" },
  discord: { key: "discord", name: "Discord", category: "chat" },
  teams: { key: "teams", name: "Teams", category: "chat" },
  telegram: { key: "telegram", name: "Telegram", category: "chat" },
  whatsapp: { key: "whatsapp", name: "WhatsApp", category: "chat" },
  claude: { key: "claude", name: "Claude", category: "ai" },
  chatgpt: { key: "chatgpt", name: "ChatGPT", category: "ai" },
  "opencode-desktop": { key: "opencode", name: "OpenCode", category: "ai" },
  opencode: { key: "opencode", name: "OpenCode", category: "ai" },
  "stash desktop": { key: "stash", name: "Stash", category: "other" },
  stash: { key: "stash", name: "Stash", category: "other" },
};

const BROWSER_SUFFIX_RE =
  /\s*(?:[-–—|·]\s*)(?:google chrome|microsoft edge|mozilla firefox|brave(?: browser)?|arc|opera|vivaldi|safari|zen(?: browser)?)(?:\s+and\s+\d+\s+more\s+pages?)?\s*$/i;

const EDITOR_SUFFIX_RE =
  /\s*(?:[-–—|·]\s*)(?:visual studio code|vs code|cursor|windsurf|zed|sublime text|intellij idea|pycharm|webstorm|goland|rider)\s*$/i;

const UNREAD_PREFIX_RE = /^\(\d+\+?\)\s+/;

const KNOWN_WEB_APPS: Array<{ match: RegExp; label: string; category: SourceCategory }> = [
  { match: /\bclaude\b/i, label: "Claude", category: "ai" },
  { match: /\bchatgpt\b/i, label: "ChatGPT", category: "ai" },
  { match: /\bgemini\b/i, label: "Gemini", category: "ai" },
  { match: /\bperplexity\b/i, label: "Perplexity", category: "ai" },
  { match: /\bdeepseek\b/i, label: "DeepSeek", category: "ai" },
  { match: /\bgrok\b/i, label: "Grok", category: "ai" },
  { match: /\bcopilot\b/i, label: "Copilot", category: "ai" },
  { match: /\bgithub\b/i, label: "GitHub", category: "editor" },
  { match: /\bgitlab\b/i, label: "GitLab", category: "editor" },
  { match: /\bstack overflow\b/i, label: "Stack Overflow", category: "editor" },
  { match: /\byoutube\b/i, label: "YouTube", category: "browser" },
  { match: /\bfigma\b/i, label: "Figma", category: "design" },
  { match: /\bcanva\b/i, label: "Canva", category: "design" },
  { match: /\bdribbble\b/i, label: "Dribbble", category: "design" },
  { match: /\bnotion\b/i, label: "Notion", category: "notes" },
  { match: /\blinear\b/i, label: "Linear", category: "notes" },
  { match: /\bgoogle docs\b/i, label: "Google Docs", category: "notes" },
  { match: /\bgoogle sheets\b/i, label: "Google Sheets", category: "notes" },
  { match: /\bgoogle drive\b/i, label: "Google Drive", category: "files" },
  { match: /\bgmail\b/i, label: "Gmail", category: "chat" },
  { match: /\bslack\b/i, label: "Slack", category: "chat" },
  { match: /\bdiscord\b/i, label: "Discord", category: "chat" },
  { match: /\bwhatsapp\b/i, label: "WhatsApp", category: "chat" },
  { match: /\breddit\b/i, label: "Reddit", category: "browser" },
  { match: /\bhacker news\b/i, label: "Hacker News", category: "browser" },
  { match: /\bwikipedia\b/i, label: "Wikipedia", category: "notes" },
  { match: /\btwitter\b|\b\s\/\sX\b|^X$/i, label: "X", category: "chat" },
  { match: /\b99acres\b/i, label: "99acres", category: "browser" },
  { match: /\bmagicbricks\b/i, label: "MagicBricks", category: "browser" },
];

const FILE_EXT_RE = /\.[a-z0-9]{1,8}$/i;

function titleCase(s: string): string {
  return s
    .replace(/[-_]+/g, " ")
    .replace(/\b\w/g, (c) => c.toUpperCase())
    .trim();
}

function splitTitleSegments(raw: string): string[] {
  return raw
    .replace(UNREAD_PREFIX_RE, "")
    .split(/\s+(?:[-–—|·])\s+/)
    .map((s) => s.trim())
    .filter(Boolean);
}

function lookupApp(raw: string): { key: string; name: string; category: SourceCategory } {
  const cleaned = raw.trim().replace(/\.exe$/i, "");
  const lower = cleaned.toLowerCase();
  const known = APP_ALIASES[lower];
  if (known) return known;
  return {
    key: lower,
    name: cleaned === lower ? titleCase(cleaned) : cleaned,
    category: "other",
  };
}

function detectWebApp(segments: string[], rawWindow: string): {
  label: string;
  category: SourceCategory;
  detail?: string;
} | null {
  // Prefer the last segment (sites usually append " - Site Name" at the end).
  const last = segments[segments.length - 1] ?? "";
  for (const app of KNOWN_WEB_APPS) {
    if (app.match.test(last)) {
      const detail = segments.length > 1 ? segments.slice(0, -1).join(" · ") : undefined;
      return { label: app.label, category: app.category, detail };
    }
  }
  // Then check any other segment or the full title.
  for (const app of KNOWN_WEB_APPS) {
    if (app.match.test(rawWindow)) {
      const other = segments.filter((s) => !app.match.test(s));
      return {
        label: app.label,
        category: app.category,
        detail: other.length > 0 ? other.join(" · ") : undefined,
      };
    }
  }
  return null;
}

export function normalizeSourceKey(raw?: string | null): string {
  if (!raw || !raw.trim()) return "";
  return lookupApp(raw).key;
}

export function prettyAppName(raw?: string | null): string {
  if (!raw || !raw.trim()) return "";
  return lookupApp(raw).name;
}

export function parseClipSource(
  sourceApp?: string | null,
  sourceWindow?: string | null,
): ParsedSource | null {
  const appRaw = sourceApp?.trim();
  if (!appRaw) return null;

  const app = lookupApp(appRaw);
  const winRaw = sourceWindow?.trim() ?? "";

  let subLabel: string | undefined;
  let detail: string | undefined;
  let category: SourceCategory = app.category;

  if (winRaw) {
    if (app.category === "browser") {
      const stripped = winRaw
        .replace(BROWSER_SUFFIX_RE, "")
        .replace(/\s*-\s*Personal\s*$/i, "")
        .trim();
      const segments = splitTitleSegments(stripped);
      const webApp = detectWebApp(segments, stripped);
      if (webApp) {
        subLabel = webApp.label;
        category = webApp.category;
        detail = webApp.detail;
      } else if (segments.length >= 2) {
        const last = segments[segments.length - 1];
        if (last.length >= 2 && last.length <= 28) {
          subLabel = last;
          detail = segments.slice(0, -1).join(" · ");
        }
      } else if (segments.length === 1 && segments[0].toLowerCase() !== app.name.toLowerCase()) {
        detail = segments[0];
      }
    } else if (app.category === "editor") {
      const stripped = winRaw.replace(EDITOR_SUFFIX_RE, "").trim();
      const segments = splitTitleSegments(stripped);
      if (segments.length >= 2) {
        // Common patterns:
        //  - "file.ts — project — VS Code"  -> project is last, file is first
        //  - "project — file.ts"            -> project is first, file is last
        const first = segments[0];
        const last = segments[segments.length - 1];
        if (FILE_EXT_RE.test(first) && !FILE_EXT_RE.test(last)) {
          subLabel = last;
          detail = segments.slice(0, -1).join(" · ");
        } else if (FILE_EXT_RE.test(last) && !FILE_EXT_RE.test(first)) {
          subLabel = first;
          detail = last;
        } else {
          subLabel = last;
          detail = segments.slice(0, -1).join(" · ");
        }
      } else if (segments.length === 1) {
        detail = segments[0];
      }
    } else if (app.category === "files") {
      const clean = winRaw.replace(/\s*-\s*File Explorer\s*$/i, "").trim();
      if (clean && clean.toLowerCase() !== app.name.toLowerCase()) {
        subLabel = clean;
      }
    } else if (app.category === "terminal") {
      const clean = winRaw.replace(/^Administrator:\s*/i, "").trim();
      if (clean && clean.toLowerCase() !== app.name.toLowerCase() && clean.length <= 28) {
        subLabel = clean;
      } else if (clean) {
        detail = clean;
      }
    } else {
      detail = winRaw;
    }
  }

  const subKey = subLabel?.toLowerCase();
  const chipLabel =
    app.category === "browser" && subLabel
      ? subLabel
      : subLabel
        ? `${app.name} · ${subLabel}`
        : app.name;

  const tooltipParts: string[] = [];
  if (app.category === "browser" && subLabel) {
    tooltipParts.push(app.name, subLabel);
  } else {
    tooltipParts.push(app.name);
    if (subLabel) tooltipParts.push(subLabel);
  }
  if (detail && detail.toLowerCase() !== subLabel?.toLowerCase()) {
    tooltipParts.push(detail);
  }

  return {
    appKey: app.key,
    appName: app.name,
    subLabel,
    subKey,
    detail,
    chipLabel,
    tooltip: tooltipParts.join(" · "),
    category,
    appCategory: app.category,
  };
}

export function collectSmartSources(clips: Clip[]): SmartSourceGroup[] {
  const groups = new Map<
    string,
    {
      appKey: string;
      appName: string;
      category: SourceCategory;
      count: number;
      rawNames: Set<string>;
      subs: Map<string, SmartSourceSub>;
    }
  >();

  for (const clip of clips) {
    if (clip.trashedAt || clip.archived) continue;
    const parsed = parseClipSource(clip.sourceApp, clip.sourceWindow);
    if (!parsed) continue;
    let group = groups.get(parsed.appKey);
    if (!group) {
      group = {
        appKey: parsed.appKey,
        appName: parsed.appName,
        category: parsed.appCategory,
        count: 0,
        rawNames: new Set<string>(),
        subs: new Map<string, SmartSourceSub>(),
      };
      groups.set(parsed.appKey, group);
    }
    group.count += 1;
    if (clip.sourceApp) group.rawNames.add(clip.sourceApp.trim());
    if (parsed.subKey && parsed.subLabel) {
      const existing = group.subs.get(parsed.subKey);
      if (existing) {
        existing.count += 1;
      } else {
        group.subs.set(parsed.subKey, {
          key: parsed.subKey,
          label: parsed.subLabel,
          category: parsed.category,
          count: 1,
        });
      }
    }
  }

  return [...groups.values()]
    .map((g) => ({
      appKey: g.appKey,
      appName: g.appName,
      category: g.category,
      count: g.count,
      rawNames: [...g.rawNames],
      subs: [...g.subs.values()].sort(
        (a, b) => b.count - a.count || a.label.localeCompare(b.label),
      ),
    }))
    .sort((a, b) => b.count - a.count || a.appName.localeCompare(b.appName));
}

export function collectSmartSourcesFromCounts(
  rows: Array<{ sourceApp?: string | null; sourceWindow?: string | null; count: number }>,
): SmartSourceGroup[] {
  const groups = new Map<
    string,
    {
      appKey: string;
      appName: string;
      category: SourceCategory;
      count: number;
      rawNames: Set<string>;
      subs: Map<string, SmartSourceSub>;
    }
  >();

  for (const row of rows) {
    const parsed = parseClipSource(row.sourceApp ?? undefined, row.sourceWindow ?? undefined);
    if (!parsed) continue;
    let group = groups.get(parsed.appKey);
    if (!group) {
      group = {
        appKey: parsed.appKey,
        appName: parsed.appName,
        category: parsed.appCategory,
        count: 0,
        rawNames: new Set<string>(),
        subs: new Map<string, SmartSourceSub>(),
      };
      groups.set(parsed.appKey, group);
    }
    group.count += row.count;
    if (row.sourceApp) group.rawNames.add(row.sourceApp.trim());
    if (parsed.subKey && parsed.subLabel) {
      const existing = group.subs.get(parsed.subKey);
      if (existing) {
        existing.count += row.count;
      } else {
        group.subs.set(parsed.subKey, {
          key: parsed.subKey,
          label: parsed.subLabel,
          category: parsed.category,
          count: row.count,
        });
      }
    }
  }

  return [...groups.values()]
    .map((g) => ({
      appKey: g.appKey,
      appName: g.appName,
      category: g.category,
      count: g.count,
      rawNames: [...g.rawNames],
      subs: [...g.subs.values()].sort(
        (a, b) => b.count - a.count || a.label.localeCompare(b.label),
      ),
    }))
    .sort((a, b) => b.count - a.count || a.appName.localeCompare(b.appName));
}
