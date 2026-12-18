import type { TargetApp } from "./types";

const TERMINAL_APPS = [
  "windowsterminal",
  "wt",
  "powershell",
  "pwsh",
  "cmd",
  "conhost",
  "mintty",
  "git-bash",
  "bash",
  "zsh",
  "iterm2",
  "iterm",
  "terminal",
  "warp",
  "alacritty",
  "kitty",
  "wezterm",
  "gnome-terminal",
  "konsole",
  "xterm",
  "hyper",
  "ghostty",
  "tabby",
];

const CODE_EDITOR_APPS = [
  "code",
  "visual studio code",
  "cursor",
  "zed",
  "sublime_text",
  "sublime text",
  "vim",
  "nvim",
  "neovim",
  "idea64",
  "intellij idea",
  "pycharm64",
  "webstorm64",
  "goland64",
  "rider64",
  "android studio",
  "xcode",
  "emacs",
  "fleet",
  "windsurf",
];

const SPREADSHEET_APPS = [
  "excel",
  "numbers",
  "soffice",
  "libreoffice",
  "calc",
  "google sheets",
  "airtable",
  "notion",
];

const BROWSER_APPS = [
  "chrome",
  "google chrome",
  "msedge",
  "microsoft edge",
  "firefox",
  "arc",
  "brave",
  "brave browser",
  "opera",
  "vivaldi",
  "safari",
  "zen",
];

const DESIGN_APPS = [
  "figma",
  "photoshop",
  "illustrator",
  "sketch",
  "affinity designer",
  "canva",
  "pixelmator",
  "blender",
];

export function normalizeAppName(app?: string | null): string {
  if (!app) return "";
  return app
    .trim()
    .toLowerCase()
    .replace(/\.exe$/i, "")
    .replace(/^.*[\\/]/, "");
}

export type TargetCategory = "terminal" | "editor" | "spreadsheet" | "browser" | "design" | "other";

export function targetCategory(app?: string | null): TargetCategory {
  const name = normalizeAppName(app);
  if (!name) return "other";
  const matches = (list: string[]) =>
    list.some((item) => name === item || name.includes(item));
  if (matches(TERMINAL_APPS)) return "terminal";
  if (matches(CODE_EDITOR_APPS)) return "editor";
  if (matches(SPREADSHEET_APPS)) return "spreadsheet";
  if (matches(BROWSER_APPS)) return "browser";
  if (matches(DESIGN_APPS)) return "design";
  return "other";
}

/** Smart Paste: terminals, code editors, and spreadsheets prefer plain text. */
export function prefersPlainText(app?: string | null): boolean {
  const cat = targetCategory(app);
  return cat === "terminal" || cat === "editor" || cat === "spreadsheet";
}

export function targetAppLabel(target?: TargetApp | null): string | null {
  if (!target) return null;
  const app = target.app?.trim();
  const win = target.window?.trim();
  if (app && win) return `${app} — ${win}`;
  return app || win || null;
}

export function targetTransformPriority(app?: string | null): string[] {
  switch (targetCategory(app)) {
    case "terminal":
      return ["shell-quote", "trim", "strip-tracking", "extract-urls"];
    case "spreadsheet":
      return ["tsv-csv", "join-commas", "trim", "extract-urls"];
    case "browser":
      return ["md-link", "strip-tracking", "extract-urls", "url-decode"];
    case "design":
      return ["color-hex", "color-rgb", "lower"];
    case "editor":
      return ["json-pretty", "json-minify", "trim", "base64-encode", "shell-quote"];
    default:
      return [];
  }
}

export function orderTransformsForTarget<T extends { id: string }>(
  transforms: T[],
  app?: string | null,
): T[] {
  const priority = targetTransformPriority(app);
  if (priority.length === 0) return transforms;
  const rank = (id: string) => {
    const idx = priority.indexOf(id);
    return idx < 0 ? priority.length + 1 : idx;
  };
  return transforms
    .map((t, i) => ({ t, i }))
    .sort((a, b) => rank(a.t.id) - rank(b.t.id) || a.i - b.i)
    .map((x) => x.t);
}

export function smartPasteLabel(target?: TargetApp | null): string | null {
  if (!target?.app) return null;
  const cat = targetCategory(target.app);
  switch (cat) {
    case "terminal":
      return `Smart Paste: plain text for ${target.app}`;
    case "editor":
      return `Smart Paste: plain text for ${target.app}`;
    case "spreadsheet":
      return `Smart Paste: plain TSV for ${target.app}`;
    case "browser":
      return `Smart Paste: links & rich text for ${target.app}`;
    case "design":
      return `Smart Paste: color/text helpers for ${target.app}`;
    default:
      return `Pasting into ${target.app}`;
  }
}
