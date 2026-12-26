export type ClipKind = "text" | "link" | "image" | "code" | "color" | "table" | "files";

export type ItemStatus = "shortlisted" | "follow_up" | "done" | "passed";

export interface Clip {
  id: string;
  kind: ClipKind;
  text: string;
  title?: string;
  description?: string;
  siteName?: string;
  thumbnailUrl?: string;
  faviconUrl?: string;
  html?: string;
  rtf?: string;
  files?: string[];
  blobPath?: string;
  thumbData?: string;
  imageWidth?: number;
  imageHeight?: number;
  ocrText?: string;
  sourceApp?: string;
  sourceWindow?: string;
  tags: string[];
  note?: string;
  status?: string;
  workspaceId?: string;
  pinned: boolean;
  saved: boolean;
  archived: boolean;
  sensitive: boolean;
  loading?: boolean;
  useCount: number;
  createdAt: number;
  lastUsedAt: number;
  trashedAt?: number;
  snoozedUntil?: number;
  contentHash: string;
  sizeBytes: number;
  isSeed?: boolean;
}

export interface ClipPage {
  items: Clip[];
  total: number;
  hasMore: boolean;
}

export interface ClipListQuery {
  filter?: string;
  tag?: string;
  source?: string;
  workspace?: string;
  query?: string;
  sort?: "recent" | "oldest" | "used" | "az";
  limit?: number;
  offset?: number;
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
  workspaceId?: string;
}

export interface Snippet {
  id: string;
  title: string;
  body: string;
  createdAt: number;
  updatedAt: number;
}

export interface Workspace {
  id: string;
  name: string;
  createdAt: number;
  updatedAt: number;
}

export interface DomainTagRule {
  domain: string;
  tag: string;
}

export interface KeywordTagRule {
  keyword: string;
  tag: string;
}

export interface ImportItem {
  type: "text" | "link";
  text: string;
  url?: string;
  title?: string;
  description?: string;
  siteName?: string;
  tags: string[];
  pinned?: boolean;
  archived?: boolean;
  read?: boolean;
  createdAt?: number;
}

export interface ImportResult {
  imported: number;
  skipped: number;
  enriched: number;
}

export interface TargetApp {
  app?: string;
  window?: string;
}

export interface ClipFacets {
  all: number;
  saved: number;
  pinned: number;
  unsaved: number;
  snoozed: number;
  resurface: number;
  link: number;
  image: number;
  code: number;
  color: number;
  text: number;
  table: number;
  files: number;
  archived: number;
  trash: number;
  sampleCount: number;
  tags: Array<{ tag: string; count: number }>;
  sources: Array<{ sourceApp?: string | null; sourceWindow?: string | null; count: number }>;
  workspaces: Array<{ workspaceId: string; count: number }>;
}

export interface UpdateInfo {
  currentVersion: string;
  latestVersion: string;
  updateAvailable: boolean;
  releaseUrl: string;
  releaseNotes: string;
  publishedAt?: string | null;
}

export interface BackupSummary {
  path: string;
  fileName: string;
  sizeBytes: number;
  fileCount: number;
  blobCount: number;
}

export interface BackupFileEntry {
  path: string;
  fileName: string;
  sizeBytes: number;
  modifiedMs: number;
}

export interface VaultStatus {
  exists: boolean;
  unlocked: boolean;
  itemCount: number;
  trashCount: number;
}

export interface VaultItem {
  id: string;
  kind: ClipKind;
  text: string;
  title?: string;
  description?: string;
  siteName?: string;
  thumbnailUrl?: string;
  faviconUrl?: string;
  html?: string;
  rtf?: string;
  files?: string[];
  thumbData?: string;
  imageWidth?: number;
  imageHeight?: number;
  ocrText?: string;
  tags: string[];
  note?: string;
  status?: string;
  sensitive: boolean;
  sourceApp?: string;
  sourceWindow?: string;
  pinned: boolean;
  createdAt: number;
  updatedAt: number;
  trashedAt?: number;
}

export interface VaultItemPatch {
  title?: string;
  text?: string;
  tags?: string[];
  note?: string;
  status?: string;
  sensitive?: boolean;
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
  autoTagEnabled: boolean;
  domainTagRules: DomainTagRule[];
  keywordTagRules: KeywordTagRule[];
  ocrEnabled: boolean;
  captureImages: boolean;
  captureFiles: boolean;
  captureRichFormats: boolean;
  enrichLinks: boolean;
  maxTextKb: number;
  sensitiveClearSeconds: number;
  defaultPastePlain: boolean;
  panelCloseOnCopy: boolean;
  panelPosition: "cursor" | "center";
  vaultAutoLockMinutes: number;
  defaultSort: "recent" | "oldest" | "used" | "az";
  defaultLayout: "cards" | "table";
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
  autoTagEnabled: true,
  domainTagRules: [],
  keywordTagRules: [],
  ocrEnabled: false,
  captureImages: true,
  captureFiles: true,
  captureRichFormats: true,
  enrichLinks: true,
  maxTextKb: 2048,
  sensitiveClearSeconds: 30,
  defaultPastePlain: false,
  panelCloseOnCopy: false,
  panelPosition: "cursor",
  vaultAutoLockMinutes: 5,
  defaultSort: "recent",
  defaultLayout: "cards",
};

export type ViewFilter =
  | "all"
  | "saved"
  | "pinned"
  | "history"
  | "snoozed"
  | "resurface"
  | "link"
  | "image"
  | "code"
  | "color"
  | "text"
  | "table"
  | "files"
  | "archived"
  | "trash"
  | "untagged";

export type SpecialView = "snippets" | "settings";

export const FILTER_LIST: ReadonlyArray<{
  id: ViewFilter;
  label: string;
}> = [
  { id: "all", label: "All clips" },
  { id: "saved", label: "Saved" },
  { id: "pinned", label: "Pinned" },
  { id: "history", label: "Unsaved" },
  { id: "snoozed", label: "Snoozed" },
  { id: "resurface", label: "Resurface" },
  { id: "link", label: "Links" },
  { id: "image", label: "Images" },
  { id: "code", label: "Code" },
  { id: "color", label: "Colors" },
  { id: "text", label: "Text" },
  { id: "table", label: "Tables" },
  { id: "files", label: "Files" },
  { id: "archived", label: "Archived" },
  { id: "trash", label: "Trash" },
];

export const STATUS_LIST: ReadonlyArray<{
  value: ItemStatus;
  label: string;
  color: string;
}> = [
  { value: "shortlisted", label: "Shortlisted", color: "#ffd93d" },
  { value: "follow_up", label: "Follow up", color: "#74c0fc" },
  { value: "done", label: "Done", color: "#8ce99a" },
  { value: "passed", label: "Passed", color: "#ffc9c9" },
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
