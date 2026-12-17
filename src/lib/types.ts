export type ClipKind = "text" | "link" | "image" | "code" | "color";

export interface Clip {
  id: string;
  kind: ClipKind;
  text: string;
  title?: string;
  html?: string;
  blobPath?: string;
  thumbData?: string;
  imageWidth?: number;
  imageHeight?: number;
  sourceApp?: string;
  sourceWindow?: string;
  tags: string[];
  note?: string;
  status?: string;
  pinned: boolean;
  saved: boolean;
  archived: boolean;
  sensitive: boolean;
  useCount: number;
  createdAt: number;
  lastUsedAt: number;
  trashedAt?: number;
  snoozedUntil?: number;
  contentHash: string;
  sizeBytes: number;
}

export interface ClipPatch {
  title?: string;
  text?: string;
  tags?: string[];
  note?: string;
  status?: string;
  pinned?: boolean;
  saved?: boolean;
  archived?: boolean;
  sensitive?: boolean;
  snoozedUntil?: number;
  clearSnooze?: boolean;
}

export interface Snippet {
  id: string;
  title: string;
  body: string;
  createdAt: number;
  updatedAt: number;
}

export interface Settings {
  theme: "light" | "dark" | "auto";
  accent: string;
  retentionDays: number;
  maxHistory: number;
  ignoreApps: string[];
  ignoreSensitive: boolean;
  autoPaste: boolean;
  hotkey: string;
  autoClearSensitive: boolean;
}

export const DEFAULT_SETTINGS: Settings = {
  theme: "light",
  accent: "#ffd93d",
  retentionDays: 0,
  maxHistory: 5000,
  ignoreApps: [
    "1password",
    "bitwarden",
    "keepass",
    "lastpass",
    "dashlane",
    "proton pass",
    "enpass",
    "keeper",
    "nordpass",
    "keychain access",
  ],
  ignoreSensitive: false,
  autoPaste: true,
  hotkey: "CmdOrCtrl+Shift+Space",
  autoClearSensitive: false,
};

export type ViewFilter =
  | "all"
  | "saved"
  | "pinned"
  | "history"
  | "link"
  | "image"
  | "code"
  | "color"
  | "text"
  | "archived"
  | "trash"
  | "untagged";

export type SpecialView = "snippets" | "settings";

export const FILTER_LIST: ReadonlyArray<{
  id: ViewFilter;
  label: string;
  emoji?: string;
}> = [
  { id: "all", label: "All clips" },
  { id: "saved", label: "Saved", emoji: "★" },
  { id: "pinned", label: "Pinned", emoji: "📌" },
  { id: "history", label: "History" },
  { id: "link", label: "Links", emoji: "🔗" },
  { id: "image", label: "Images", emoji: "🖼" },
  { id: "code", label: "Code", emoji: "⌘" },
  { id: "color", label: "Colors", emoji: "🎨" },
  { id: "text", label: "Notes", emoji: "✎" },
  { id: "archived", label: "Archived", emoji: "📦" },
  { id: "trash", label: "Trash", emoji: "🗑" },
];

export const STATUS_LIST: ReadonlyArray<{
  value: string;
  label: string;
  color: string;
}> = [
  { value: "shortlisted", label: "★ Shortlisted", color: "#ffd93d" },
  { value: "contacted", label: "📌 Follow up", color: "#74c0fc" },
  { value: "visited", label: "✓ Done", color: "#8ce99a" },
  { value: "ruled_out", label: "✕ Passed", color: "#ffc9c9" },
];

export const ACCENT_PALETTE = [
  "#ffd93d",
  "#ff7eb6",
  "#74c0fc",
  "#8ce99a",
  "#ffa94d",
  "#d0bfff",
  "#ff8787",
  "#66d9e8",
] as const;
