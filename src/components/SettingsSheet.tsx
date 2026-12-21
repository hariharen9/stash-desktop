import { useEffect, useState } from "react";
import {
  ArrowUpRight,
  ClipboardCopy,
  Database,
  HardDrive,
  Heart,
  Info,
  Keyboard,
  LayoutGrid,
  Lock,
  Monitor,
  Moon,
  PackageOpen,
  RefreshCw,
  RotateCcw,
  Shield,
  Sliders,
  Sparkles,
  Sun,
  Table2,
  Trash2,
} from "lucide-react";
import pkg from "../../package.json";
import { api, openUrl } from "../lib/api";
import { formatBytes, formatHotkey } from "../lib/format";
import {
  ACCENT_PALETTE,
  DEFAULT_SETTINGS,
  type BackupFileEntry,
  type Clip,
  type DomainTagRule,
  type KeywordTagRule,
  type Settings,
  type UpdateInfo,
} from "../lib/types";
import { Sheet } from "./ui";

type SettingsTab =
  | "general"
  | "capture"
  | "privacy"
  | "paste"
  | "autotag"
  | "storage"
  | "about";

const TABS: ReadonlyArray<{ id: SettingsTab; label: string; icon: typeof Sliders }> = [
  { id: "general", label: "General", icon: Sliders },
  { id: "capture", label: "Capture", icon: ClipboardCopy },
  { id: "privacy", label: "Privacy & Vault", icon: Shield },
  { id: "paste", label: "Paste & Panel", icon: Keyboard },
  { id: "autotag", label: "Auto-tag & OCR", icon: Sparkles },
  { id: "storage", label: "Storage & Data", icon: HardDrive },
  { id: "about", label: "About", icon: Info },
];

interface AutoTagPreset {
  id: string;
  label: string;
  domains: DomainTagRule[];
  keywords?: KeywordTagRule[];
}

const AUTO_TAG_PRESETS: AutoTagPreset[] = [
  {
    id: "dev-docs",
    label: "Dev & Docs",
    domains: [
      { domain: "developer.mozilla.org", tag: "docs" },
      { domain: "docs.rs", tag: "docs" },
      { domain: "react.dev", tag: "docs" },
      { domain: "typescriptlang.org", tag: "docs" },
      { domain: "notion.so", tag: "docs" },
      { domain: "linear.app", tag: "dev" },
    ],
  },
  {
    id: "research",
    label: "Research",
    domains: [
      { domain: "arxiv.org", tag: "research" },
      { domain: "scholar.google.com", tag: "research" },
      { domain: "medium.com", tag: "reading" },
      { domain: "substack.com", tag: "reading" },
      { domain: "pubmed.ncbi.nlm.nih.gov", tag: "research" },
    ],
  },
  {
    id: "design",
    label: "Design",
    domains: [
      { domain: "dribbble.com", tag: "design" },
      { domain: "behance.net", tag: "design" },
      { domain: "coolors.co", tag: "design" },
      { domain: "fonts.google.com", tag: "design" },
      { domain: "mobbin.com", tag: "design" },
    ],
  },
  {
    id: "shopping",
    label: "Shopping",
    domains: [
      { domain: "amazon.com", tag: "shopping" },
      { domain: "amazon.in", tag: "shopping" },
      { domain: "flipkart.com", tag: "shopping" },
      { domain: "ebay.com", tag: "shopping" },
      { domain: "etsy.com", tag: "shopping" },
    ],
  },
  {
    id: "finance",
    label: "Finance",
    domains: [
      { domain: "stripe.com", tag: "finance" },
      { domain: "razorpay.com", tag: "finance" },
      { domain: "paypal.com", tag: "finance" },
    ],
    keywords: [
      { keyword: "invoice", tag: "finance" },
      { keyword: "receipt", tag: "finance" },
    ],
  },
  {
    id: "housing",
    label: "Housing portals",
    domains: [
      { domain: "99acres.com", tag: "housing" },
      { domain: "magicbricks.com", tag: "housing" },
      { domain: "housing.com", tag: "housing" },
      { domain: "nobroker.in", tag: "housing" },
      { domain: "squareyards.com", tag: "housing" },
      { domain: "commonfloor.com", tag: "housing" },
    ],
  },
];

export function SettingsSheet({
  open,
  onClose,
  settings,
  update,
  clips,
  sampleCount,
  onLoadSamples,
  onUnloadSamples,
  onClearHistory,
  onEmptyTrash,
  onToast,
}: {
  open: boolean;
  onClose: () => void;
  settings: Settings;
  update: (patch: Partial<Settings>) => Promise<string | null>;
  clips: Clip[];
  sampleCount: number;
  onLoadSamples: () => Promise<void>;
  onUnloadSamples: () => Promise<void>;
  onClearHistory: () => void;
  onEmptyTrash: () => void;
  onToast: (msg: string) => void;
}) {
  const [tab, setTab] = useState<SettingsTab>("general");
  const [sampleBusy, setSampleBusy] = useState(false);
  const [ignoreText, setIgnoreText] = useState(settings.ignoreApps.join("\n"));
  const [domainText, setDomainText] = useState(
    settings.domainTagRules.map((r) => `${r.domain} = ${r.tag}`).join("\n"),
  );
  const [keywordText, setKeywordText] = useState(
    settings.keywordTagRules.map((r) => `${r.keyword} = ${r.tag}`).join("\n"),
  );
  const [autostart, setAutostart] = useState<boolean | null>(null);
  const [ocrReady, setOcrReady] = useState<boolean | null>(null);
  const [ocrEngine, setOcrEngine] = useState<string | null>(null);
  const [recording, setRecording] = useState(false);

  const [checkingUpdate, setCheckingUpdate] = useState(false);
  const [updateInfo, setUpdateInfo] = useState<UpdateInfo | null>(null);
  const [updateErr, setUpdateErr] = useState<string | null>(null);
  const [backupPass, setBackupPass] = useState("");
  const [restorePath, setRestorePath] = useState("");
  const [restorePass, setRestorePass] = useState("");
  const [backupBusy, setBackupBusy] = useState(false);
  const [backupMsg, setBackupMsg] = useState<string | null>(null);
  const [backupFiles, setBackupFiles] = useState<BackupFileEntry[]>([]);

  const refreshBackupFiles = () => {
    void api
      .listBackupFiles()
      .then((list) => {
        setBackupFiles(list);
        if (!restorePath && list.length > 0) setRestorePath(list[0].path);
      })
      .catch(() => setBackupFiles([]));
  };

  const handleCreateBackup = async () => {
    if (backupPass.length < 4) {
      setBackupMsg("Error: Passphrase must be at least 4 characters.");
      return;
    }
    setBackupBusy(true);
    setBackupMsg(null);
    try {
      const res = await api.createEncryptedBackup(backupPass);
      setBackupPass("");
      setBackupMsg(
        `Saved ${res.fileName} (${formatBytes(res.sizeBytes)}, ${res.blobCount} images) to Downloads.`,
      );
      onToast(`Backup saved: ${res.fileName}`);
      refreshBackupFiles();
    } catch (e) {
      setBackupMsg(`Error: ${e instanceof Error ? e.message : String(e)}`);
    } finally {
      setBackupBusy(false);
    }
  };

  const handleRestoreBackup = async () => {
    if (!restorePath.trim()) {
      setBackupMsg("Error: Enter or pick a .stash backup file path.");
      return;
    }
    if (restorePass.length < 4) {
      setBackupMsg("Error: Enter the backup passphrase.");
      return;
    }
    setBackupBusy(true);
    setBackupMsg(null);
    try {
      const blobs = await api.restoreEncryptedBackup(restorePath.trim(), restorePass);
      setRestorePass("");
      setBackupMsg(`Restored database and ${blobs} image${blobs === 1 ? "" : "s"}.`);
      onToast("Encrypted backup restored");
    } catch (e) {
      setBackupMsg(`Error: ${e instanceof Error ? e.message : String(e)}`);
    } finally {
      setBackupBusy(false);
    }
  };

  const handleCheckUpdate = async () => {
    setCheckingUpdate(true);
    setUpdateErr(null);
    try {
      const info = await api.checkForUpdates();
      setUpdateInfo(info);
      if (info.updateAvailable) {
        onToast(`Update available: v${info.latestVersion}`);
      } else {
        onToast(`You're on the latest version (v${info.currentVersion})`);
      }
    } catch (e) {
      setUpdateErr(e instanceof Error ? e.message : String(e));
    } finally {
      setCheckingUpdate(false);
    }
  };

  useEffect(() => {
    setIgnoreText(settings.ignoreApps.join("\n"));
  }, [settings.ignoreApps, open]);

  useEffect(() => {
    setDomainText(
      settings.domainTagRules.map((r) => `${r.domain} = ${r.tag}`).join("\n"),
    );
    setKeywordText(
      settings.keywordTagRules.map((r) => `${r.keyword} = ${r.tag}`).join("\n"),
    );
  }, [settings.domainTagRules, settings.keywordTagRules, open]);

  useEffect(() => {
    if (!open) {
      setRecording(false);
      return;
    }
    void api
      .getAutostart()
      .then(setAutostart)
      .catch(() => setAutostart(false));
    void api
      .ocrAvailable()
      .then(setOcrReady)
      .catch(() => setOcrReady(false));
    void api
      .ocrEngine()
      .then(setOcrEngine)
      .catch(() => setOcrEngine(null));
    refreshBackupFiles();
  }, [open]);

  const parseRuleLines = (text: string) =>
    text
      .split("\n")
      .map((line) => line.trim())
      .filter(Boolean)
      .map((line) => {
        const m = line.match(/^(.+?)\s*(?:=|:|->|>)\s*(.+)$/);
        if (!m) return null;
        const left = m[1].trim();
        const tag = m[2].trim().toLowerCase().replace(/^#/, "");
        if (!left || !tag) return null;
        return { left, tag };
      })
      .filter((x): x is { left: string; tag: string } => Boolean(x));

  const commitDomainRules = () => {
    const rules = parseRuleLines(domainText).map(({ left, tag }) => ({
      domain: left.toLowerCase().replace(/^www\./, ""),
      tag,
    }));
    if (JSON.stringify(rules) !== JSON.stringify(settings.domainTagRules)) {
      void update({ domainTagRules: rules });
    }
  };

  const commitKeywordRules = () => {
    const rules = parseRuleLines(keywordText).map(({ left, tag }) => ({
      keyword: left.toLowerCase(),
      tag,
    }));
    if (JSON.stringify(rules) !== JSON.stringify(settings.keywordTagRules)) {
      void update({ keywordTagRules: rules });
    }
  };

  const commitIgnoreApps = () => {
    const list = ignoreText
      .split("\n")
      .map((l) => l.trim().toLowerCase())
      .filter(Boolean);
    if (JSON.stringify(list) !== JSON.stringify(settings.ignoreApps)) {
      void update({ ignoreApps: list });
    }
  };

  useEffect(() => {
    if (!recording) return;
    const onKey = (ev: KeyboardEvent) => {
      ev.preventDefault();
      ev.stopPropagation();
      if (ev.key === "Escape") {
        setRecording(false);
        return;
      }
      if (["Control", "Shift", "Alt", "Meta"].includes(ev.key)) return;
      const parts: string[] = [];
      if (ev.ctrlKey || ev.metaKey) parts.push("CommandOrControl");
      if (ev.altKey) parts.push("Alt");
      if (ev.shiftKey) parts.push("Shift");
      if (parts.length === 0) {
        onToast("Hold Ctrl/Cmd, Alt, or Shift plus a key");
        return;
      }
      const keyCode = ev.code && ev.code !== "Unidentified" ? ev.code : ev.key;
      parts.push(keyCode);
      const combo = parts.join("+");
      setRecording(false);
      void update({ hotkey: combo }).then((err) => {
        if (err) onToast(err);
        else onToast(`Shortcut set to ${formatHotkey(combo)}`);
      });
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [recording, update, onToast]);

  const toggleAutostart = async (enabled: boolean) => {
    try {
      const actual = await api.setAutostart(enabled);
      setAutostart(actual);
      onToast(actual ? "Stash will launch at login" : "Launch at login disabled");
    } catch (err) {
      onToast(err instanceof Error ? err.message : "Couldn't change launch at login");
    }
  };

  const totalBytes = clips.reduce((sum, c) => sum + (c.sizeBytes || 0), 0);
  const savedCount = clips.filter((c) => c.saved && !c.trashedAt).length;
  const imageCount = clips.filter((c) => c.kind === "image" && !c.trashedAt).length;
  const trashCount = clips.filter((c) => c.trashedAt).length;

  return (
    <Sheet open={open} onClose={onClose} title="Settings" wide>
      <div className="set-layout">
        {/* Left Navigation Rail */}
        <nav className="set-nav" role="tablist" aria-label="Settings sections">
          {TABS.map((t) => {
            const Icon = t.icon;
            return (
              <button
                key={t.id}
                type="button"
                role="tab"
                aria-selected={tab === t.id}
                className={`set-nav-item${tab === t.id ? " active" : ""}`}
                onClick={() => setTab(t.id)}
              >
                <Icon size={15} />
                <span>{t.label}</span>
              </button>
            );
          })}
        </nav>

        {/* Right Content Pane */}
        <div className="set-content">
          {tab === "general" && (
            <>
              <section className="set-sec">
                <div className="set-sec-ttl">Appearance</div>
                <div className="row gap-8 wrap">
                  {(["light", "dark", "auto"] as const).map((theme) => (
                    <button
                      key={theme}
                      type="button"
                      className={`chip${settings.theme === theme ? " on" : ""}`}
                      onClick={() => void update({ theme })}
                    >
                      {theme === "light" ? (
                        <>
                          <Sun size={14} color="#f08c00" /> Light
                        </>
                      ) : theme === "dark" ? (
                        <>
                          <Moon size={14} color="#7950f2" /> Dark
                        </>
                      ) : (
                        <>
                          <Monitor size={14} color="#1c7ed6" /> Auto
                        </>
                      )}
                    </button>
                  ))}
                </div>
                <div className="row gap-6 wrap" style={{ marginTop: 10 }}>
                  {ACCENT_PALETTE.map((color) => (
                    <button
                      key={color}
                      type="button"
                      className={`accent-dot${settings.accent.toLowerCase() === color ? " on" : ""}`}
                      style={{ background: color }}
                      onClick={() => void update({ accent: color })}
                      aria-label={`Accent ${color}`}
                    />
                  ))}
                  <label className="accent-custom">
                    <input
                      type="color"
                      value={settings.accent}
                      onChange={(e) => void update({ accent: e.target.value })}
                    />
                    Custom
                  </label>
                </div>
              </section>

              <section className="set-sec">
                <div className="set-sec-ttl">Library Defaults</div>
                <div className="row gap-12 wrap">
                  <div className="field-label">
                    Default layout
                    <div className="row gap-6">
                      <button
                        type="button"
                        className={`chip${settings.defaultLayout === "cards" ? " on" : ""}`}
                        onClick={() => void update({ defaultLayout: "cards" })}
                      >
                        <LayoutGrid size={13} /> Cards
                      </button>
                      <button
                        type="button"
                        className={`chip${settings.defaultLayout === "table" ? " on" : ""}`}
                        onClick={() => void update({ defaultLayout: "table" })}
                      >
                        <Table2 size={13} /> Table
                      </button>
                    </div>
                  </div>
                  <label className="field-label">
                    Default sort order
                    <select
                      className="fld"
                      value={settings.defaultSort}
                      onChange={(e) =>
                        void update({
                          defaultSort: e.target.value as Settings["defaultSort"],
                        })
                      }
                    >
                      <option value="recent">Recent</option>
                      <option value="oldest">Oldest</option>
                      <option value="used">Most used</option>
                      <option value="az">A → Z</option>
                    </select>
                  </label>
                </div>
              </section>

              <section className="set-sec">
                <div className="set-sec-ttl">Shortcut &amp; Startup</div>
                <div className="row gap-8 wrap">
                  <span className="kbd-display">{formatHotkey(settings.hotkey)}</span>
                  <button
                    type="button"
                    className={`btn tiny${recording ? " pri" : ""}`}
                    onClick={() => setRecording((r) => !r)}
                  >
                    <Keyboard size={13} />
                    {recording ? "Press keys… (Esc to cancel)" : "Record shortcut"}
                  </button>
                  <span className="mut small">Toggles the Quick Panel from any app.</span>
                </div>
                <label className="toggle-row" style={{ marginTop: 10 }}>
                  <input
                    type="checkbox"
                    checked={autostart ?? false}
                    disabled={autostart === null}
                    onChange={(e) => void toggleAutostart(e.target.checked)}
                  />
                  <span>
                    <strong>Launch Stash at login</strong>
                    <span className="mut small block">
                      Starts quietly in the tray when you sign in.
                    </span>
                  </span>
                </label>
              </section>
            </>
          )}

          {tab === "capture" && (
            <>
              <section className="set-sec">
                <div className="set-sec-ttl">What Stash Captures</div>
                <label className="toggle-row">
                  <input
                    type="checkbox"
                    checked={settings.captureImages}
                    onChange={(e) => void update({ captureImages: e.target.checked })}
                  />
                  <span>
                    <strong>Images &amp; screenshots</strong>
                    <span className="mut small block">
                      Stores copied images as content-addressed PNG blobs with thumbnails.
                    </span>
                  </span>
                </label>
                <label className="toggle-row">
                  <input
                    type="checkbox"
                    checked={settings.captureFiles}
                    onChange={(e) => void update({ captureFiles: e.target.checked })}
                  />
                  <span>
                    <strong>Files &amp; folders</strong>
                    <span className="mut small block">
                      Records file paths copied from Explorer, Finder, or your file manager.
                    </span>
                  </span>
                </label>
                <label className="toggle-row">
                  <input
                    type="checkbox"
                    checked={settings.captureRichFormats}
                    onChange={(e) => void update({ captureRichFormats: e.target.checked })}
                  />
                  <span>
                    <strong>Rich formatting (HTML &amp; RTF)</strong>
                    <span className="mut small block">
                      Turn off to keep clipboard history lean with plain text only.
                    </span>
                  </span>
                </label>
                <label className="toggle-row">
                  <input
                    type="checkbox"
                    checked={settings.enrichLinks}
                    onChange={(e) => void update({ enrichLinks: e.target.checked })}
                  />
                  <span>
                    <strong>Fetch link previews automatically</strong>
                    <span className="mut small block">
                      Fetches title, description, thumbnail, and favicon for copied URLs.
                    </span>
                  </span>
                </label>
                <div className="row gap-12 wrap" style={{ marginTop: 10 }}>
                  <label className="field-label">
                    Max text clip size (KB)
                    <input
                      className="fld"
                      type="number"
                      min={32}
                      max={10240}
                      step={64}
                      value={settings.maxTextKb}
                      onChange={(e) =>
                        void update({
                          maxTextKb: Math.max(
                            32,
                            Math.min(10240, Number(e.target.value) || 2048),
                          ),
                        })
                      }
                    />
                  </label>
                  <span className="mut small" style={{ alignSelf: "end", paddingBottom: 8 }}>
                    Currently {formatBytes(settings.maxTextKb * 1024)} max per text clip.
                  </span>
                </div>
              </section>

              <section className="set-sec">
                <div className="row gap-8" style={{ justifyContent: "space-between" }}>
                  <div className="set-sec-ttl" style={{ margin: 0 }}>
                    Ignored Apps
                  </div>
                  <button
                    type="button"
                    className="btn tiny"
                    onClick={() => {
                      const merged = [
                        ...new Set([...settings.ignoreApps, ...DEFAULT_SETTINGS.ignoreApps]),
                      ];
                      setIgnoreText(merged.join("\n"));
                      void update({ ignoreApps: merged });
                      onToast("Restored default password managers");
                    }}
                  >
                    <RotateCcw size={12} /> + Password managers
                  </button>
                </div>
                <label className="field-label" style={{ marginTop: 8 }}>
                  One rule per line (matches app name or window title)
                  <textarea
                    className="fld"
                    rows={6}
                    value={ignoreText}
                    onChange={(e) => setIgnoreText(e.target.value)}
                    onBlur={commitIgnoreApps}
                  />
                </label>
              </section>
            </>
          )}

          {tab === "privacy" && (
            <>
              <section className="set-sec">
                <div className="set-sec-ttl">Sensitive Data Protection</div>
                <label className="toggle-row">
                  <input
                    type="checkbox"
                    checked={settings.ignoreSensitive}
                    onChange={(e) => void update({ ignoreSensitive: e.target.checked })}
                  />
                  <span>
                    <strong>Never record sensitive-looking text</strong>
                    <span className="mut small block">
                      Skips API keys, private keys, JWTs, and password assignments entirely.
                    </span>
                  </span>
                </label>
                <label className="toggle-row">
                  <input
                    type="checkbox"
                    checked={settings.autoClearSensitive}
                    onChange={(e) => void update({ autoClearSensitive: e.target.checked })}
                  />
                  <span>
                    <strong>Auto-clear sensitive clipboard</strong>
                    <span className="mut small block">
                      Clears detected secrets from the OS clipboard after the delay below and
                      expires unsaved sensitive clips after 60s.
                    </span>
                  </span>
                </label>
                <div className="row gap-12 wrap" style={{ marginTop: 8 }}>
                  <label className="field-label">
                    Clipboard clear delay
                    <select
                      className="fld"
                      value={settings.sensitiveClearSeconds}
                      disabled={!settings.autoClearSensitive}
                      onChange={(e) =>
                        void update({ sensitiveClearSeconds: Number(e.target.value) })
                      }
                    >
                      <option value={10}>10 seconds</option>
                      <option value={15}>15 seconds</option>
                      <option value={30}>30 seconds</option>
                      <option value={60}>1 minute</option>
                      <option value={120}>2 minutes</option>
                    </select>
                  </label>
                </div>
              </section>

              <section className="set-sec">
                <div className="set-sec-ttl">
                  <Lock size={13} /> Encrypted Vault
                </div>
                <label className="field-label">
                  Auto-lock after inactivity
                  <select
                    className="fld"
                    value={settings.vaultAutoLockMinutes}
                    onChange={(e) =>
                      void update({ vaultAutoLockMinutes: Number(e.target.value) })
                    }
                  >
                    <option value={1}>1 minute</option>
                    <option value={5}>5 minutes</option>
                    <option value={15}>15 minutes</option>
                    <option value={30}>30 minutes</option>
                    <option value={60}>1 hour</option>
                  </select>
                </label>
                <p className="mut small" style={{ marginTop: 8 }}>
                  Vault items use Argon2id + AES-256-GCM encryption in native Rust and also
                  auto-lock when the app window is hidden or your screen locks. They are never
                  indexed for search, OCR, or exports.
                </p>
              </section>
            </>
          )}

          {tab === "paste" && (
            <section className="set-sec">
              <div className="set-sec-ttl">Quick Panel &amp; Paste Behavior</div>
              <label className="toggle-row">
                <input
                  type="checkbox"
                  checked={settings.autoPaste}
                  onChange={(e) => void update({ autoPaste: e.target.checked })}
                />
                <span>
                  <strong>Auto-paste after choosing a clip</strong>
                  <span className="mut small block">
                    Hides the panel, restores focus to the previous app, and sends Ctrl/Cmd+V.
                  </span>
                </span>
              </label>
              <label className="toggle-row">
                <input
                  type="checkbox"
                  checked={settings.defaultPastePlain}
                  onChange={(e) => void update({ defaultPastePlain: e.target.checked })}
                />
                <span>
                  <strong>Always paste as plain text by default</strong>
                  <span className="mut small block">
                    Strips HTML/RTF styling even outside terminals and code editors.
                  </span>
                </span>
              </label>
              <label className="toggle-row">
                <input
                  type="checkbox"
                  checked={settings.panelCloseOnCopy}
                  onChange={(e) => void update({ panelCloseOnCopy: e.target.checked })}
                />
                <span>
                  <strong>Close Quick Panel after Ctrl/⌘+Enter copy</strong>
                  <span className="mut small block">
                    Turn off to keep the panel open when copying multiple clips.
                  </span>
                </span>
              </label>
              <div className="field-label" style={{ marginTop: 10 }}>
                Quick Panel position
                <div className="row gap-6">
                  <button
                    type="button"
                    className={`chip${settings.panelPosition === "cursor" ? " on" : ""}`}
                    onClick={() => void update({ panelPosition: "cursor" })}
                  >
                    Near cursor
                  </button>
                  <button
                    type="button"
                    className={`chip${settings.panelPosition === "center" ? " on" : ""}`}
                    onClick={() => void update({ panelPosition: "center" })}
                  >
                    Center of screen
                  </button>
                </div>
              </div>
            </section>
          )}

          {tab === "autotag" && (
            <section className="set-sec">
              <div className="set-sec-ttl">Auto-tagging &amp; OCR</div>
              <label className="toggle-row">
                <input
                  type="checkbox"
                  checked={settings.autoTagEnabled}
                  onChange={(e) => void update({ autoTagEnabled: e.target.checked })}
                />
                <span>
                  <strong>Auto-tag captured links</strong>
                  <span className="mut small block">
                    Adds kind tags (video, repo, pdf…) and your custom rules below.
                  </span>
                </span>
              </label>
              <div className="row gap-8 wrap" style={{ alignItems: "flex-start" }}>
                <label className="field-label grow" style={{ minWidth: 180 }}>
                  Domain → tag rules (one per line: domain = tag)
                  <textarea
                    className="fld"
                    rows={4}
                    value={domainText}
                    placeholder={"arxiv.org = research\nnotion.so = docs"}
                    onChange={(e) => setDomainText(e.target.value)}
                    onBlur={commitDomainRules}
                  />
                </label>
                <label className="field-label grow" style={{ minWidth: 180 }}>
                  Keyword → tag rules (one per line: keyword = tag)
                  <textarea
                    className="fld"
                    rows={4}
                    value={keywordText}
                    placeholder={"invoice = finance\ntodo = tasks"}
                    onChange={(e) => setKeywordText(e.target.value)}
                    onBlur={commitKeywordRules}
                  />
                </label>
              </div>
              <div className="row gap-8 wrap" style={{ marginTop: 8 }}>
                <span className="mut small">Optional presets:</span>
                {AUTO_TAG_PRESETS.map((preset) => (
                  <button
                    key={preset.id}
                    type="button"
                    className="btn tiny"
                    onClick={() => {
                      const existingDomains = new Set(
                        settings.domainTagRules.map(
                          (r) => `${r.domain.toLowerCase()}=${r.tag.toLowerCase()}`,
                        ),
                      );
                      const existingKeywords = new Set(
                        settings.keywordTagRules.map(
                          (r) => `${r.keyword.toLowerCase()}=${r.tag.toLowerCase()}`,
                        ),
                      );
                      const addedDomains = preset.domains.filter(
                        (r) => !existingDomains.has(`${r.domain}=${r.tag}`),
                      );
                      const addedKeywords = (preset.keywords ?? []).filter(
                        (r) => !existingKeywords.has(`${r.keyword}=${r.tag}`),
                      );
                      const totalAdded = addedDomains.length + addedKeywords.length;
                      if (totalAdded === 0) {
                        onToast(`${preset.label} rules already added`);
                        return;
                      }
                      const nextDomains = [...settings.domainTagRules, ...addedDomains];
                      const nextKeywords = [...settings.keywordTagRules, ...addedKeywords];
                      setDomainText(
                        nextDomains.map((r) => `${r.domain} = ${r.tag}`).join("\n"),
                      );
                      setKeywordText(
                        nextKeywords.map((r) => `${r.keyword} = ${r.tag}`).join("\n"),
                      );
                      void update({
                        domainTagRules: nextDomains,
                        keywordTagRules: nextKeywords,
                      });
                      onToast(
                        `Added ${totalAdded} ${preset.label.toLowerCase()} rule${totalAdded === 1 ? "" : "s"}`,
                      );
                    }}
                  >
                    + {preset.label}
                  </button>
                ))}
              </div>
              <label className="toggle-row" style={{ marginTop: 12 }}>
                <input
                  type="checkbox"
                  checked={settings.ocrEnabled}
                  onChange={(e) => void update({ ocrEnabled: e.target.checked })}
                />
                <span>
                  <strong>OCR screenshots &amp; images</strong>
                  <span className="mut small block">
                    {ocrReady === null
                      ? "Checking OCR engine…"
                      : ocrReady
                        ? `${ocrEngine ?? "OCR"} active — image text is indexed for search.`
                        : "No OCR engine available — on Linux, install Tesseract CLI to enable OCR."}
                  </span>
                </span>
              </label>
            </section>
          )}

          {tab === "storage" && (
            <>
              <section className="set-sec">
                <div className="set-sec-ttl">Retention &amp; Storage</div>
                <div className="row gap-12 wrap">
                  <label className="field-label">
                    Auto-expire unsaved history
                    <select
                      className="fld"
                      value={settings.retentionDays}
                      onChange={(e) => void update({ retentionDays: Number(e.target.value) })}
                    >
                      <option value={0}>Never</option>
                      <option value={7}>After 7 days</option>
                      <option value={30}>After 30 days</option>
                      <option value={90}>After 90 days</option>
                      <option value={365}>After 1 year</option>
                    </select>
                  </label>
                  <label className="field-label">
                    Max unsaved history items
                    <input
                      className="fld"
                      type="number"
                      min={50}
                      max={100000}
                      value={settings.maxHistory}
                      onChange={(e) =>
                        void update({
                          maxHistory: Math.max(50, Number(e.target.value) || 5000),
                        })
                      }
                    />
                  </label>
                </div>
                <div className="stats-row">
                  <div className="stat-box">
                    <span className="stat-n">{clips.length}</span>
                    <span className="mut small">clips</span>
                  </div>
                  <div className="stat-box">
                    <span className="stat-n">{savedCount}</span>
                    <span className="mut small">saved</span>
                  </div>
                  <div className="stat-box">
                    <span className="stat-n">{imageCount}</span>
                    <span className="mut small">images</span>
                  </div>
                  <div className="stat-box">
                    <span className="stat-n">{formatBytes(totalBytes)}</span>
                    <span className="mut small">stored</span>
                  </div>
                </div>
                <div className="row gap-8 wrap" style={{ marginTop: 10 }}>
                  <button
                    type="button"
                    className="btn"
                    onClick={onClearHistory}
                    disabled={clips.every((c) => c.saved || c.pinned)}
                  >
                    <Database size={15} /> Clear unsaved history
                  </button>
                  <button
                    type="button"
                    className="btn danger"
                    onClick={onEmptyTrash}
                    disabled={trashCount === 0}
                  >
                    <Trash2 size={15} /> Empty trash ({trashCount})
                  </button>
                </div>
                <p className="mut small" style={{ marginTop: 8 }}>
                  Saved and pinned items are never removed by Clear history. Data stays on
                  this device in SQLite — no account, no cloud required.
                </p>
              </section>

              <section className="set-sec">
                <div className="set-sec-ttl">
                  <Lock size={13} /> Encrypted backup (.stash)
                </div>
                <p className="mut small" style={{ marginTop: 0 }}>
                  Exports a single Argon2id + AES-256-GCM encrypted archive containing
                  your SQLite database, Vault table, and all images. Saved to Downloads.
                </p>
                <div className="row gap-8 wrap" style={{ marginBottom: 10 }}>
                  <input
                    type="password"
                    className="field-input"
                    style={{ flex: 1, minWidth: 180 }}
                    placeholder="Backup passphrase (min 4 chars)"
                    value={backupPass}
                    onChange={(e) => setBackupPass(e.target.value)}
                  />
                  <button
                    type="button"
                    className="btn pri"
                    disabled={backupBusy}
                    onClick={() => void handleCreateBackup()}
                  >
                    <Lock size={14} /> {backupBusy ? "Working…" : "Create backup"}
                  </button>
                </div>

                {backupFiles.length > 0 && (
                  <div className="row gap-6 wrap" style={{ marginBottom: 8 }}>
                    <span className="mut small">In Downloads:</span>
                    {backupFiles.slice(0, 4).map((f) => (
                      <button
                        key={f.path}
                        type="button"
                        className={`chip${restorePath === f.path ? " on" : ""}`}
                        onClick={() => setRestorePath(f.path)}
                        title={f.path}
                      >
                        {f.fileName} ({formatBytes(f.sizeBytes)})
                      </button>
                    ))}
                  </div>
                )}

                <div className="row gap-8 wrap">
                  <input
                    type="text"
                    className="field-input"
                    style={{ flex: 2, minWidth: 200 }}
                    placeholder="Path to .stash backup file"
                    value={restorePath}
                    onChange={(e) => setRestorePath(e.target.value)}
                  />
                  <input
                    type="password"
                    className="field-input"
                    style={{ flex: 1, minWidth: 150 }}
                    placeholder="Passphrase"
                    value={restorePass}
                    onChange={(e) => setRestorePass(e.target.value)}
                  />
                  <button
                    type="button"
                    className="btn"
                    disabled={backupBusy}
                    onClick={() => void handleRestoreBackup()}
                  >
                    <RotateCcw size={14} /> Restore
                  </button>
                </div>
                {backupMsg && (
                  <p
                    className="small"
                    style={{
                      marginTop: 8,
                      marginBottom: 0,
                      color: backupMsg.startsWith("Error:") ? "var(--err)" : "var(--ok, #2b8a3e)",
                      fontWeight: 600,
                    }}
                  >
                    {backupMsg}
                  </p>
                )}
              </section>

              <section className="set-sec">
                <div className="set-sec-ttl">
                  <PackageOpen size={13} /> Sample pack
                </div>
                <p className="mut small" style={{ marginTop: 0 }}>
                  Load a showcase set of clips, workspaces, and snippets without touching
                  your own data.
                </p>
                <div className="row gap-8 wrap">
                  <button
                    type="button"
                    className="btn pri"
                    disabled={sampleBusy}
                    onClick={() => {
                      setSampleBusy(true);
                      void onLoadSamples().finally(() => setSampleBusy(false));
                    }}
                  >
                    <PackageOpen size={15} />
                    {sampleBusy
                      ? "Loading…"
                      : sampleCount > 0
                        ? `Reload sample pack (${sampleCount})`
                        : "Load sample pack"}
                  </button>
                  <button
                    type="button"
                    className="btn"
                    disabled={sampleBusy || sampleCount === 0}
                    onClick={() => {
                      setSampleBusy(true);
                      void onUnloadSamples().finally(() => setSampleBusy(false));
                    }}
                  >
                    <Trash2 size={15} /> Unload samples
                  </button>
                  <span className="mut small">
                    {sampleCount > 0
                      ? `${sampleCount} sample clips loaded`
                      : "No sample clips loaded"}
                  </span>
                </div>
              </section>
            </>
          )}

          {tab === "about" && (
            <section className="set-sec about-card">
              <div className="about-hero">
                <span className="logo">Stash</span>
                <span className="side-badge">DESKTOP</span>
                <span className="about-ver">v{pkg.version}</span>
              </div>
              <p className="about-tag">
                The clipboard that understands everything. Fast, local-first, and
                private by default — no account, no cloud, no telemetry.
              </p>

              <div className="about-creator">
                <div className="about-creator-text">
                  <span className="mut small">
                    <Heart size={11} color="#e64980" style={{ verticalAlign: "-1px" }} />{" "}
                    Created by
                  </span>
                  <strong className="creator-mark">Hariharen</strong>
                </div>
                <button
                  type="button"
                  className="btn tiny pri"
                  onClick={() => void openUrl("https://hariharen.space")}
                >
                  hariharen.space <ArrowUpRight size={13} />
                </button>
              </div>

              <div className="row gap-8 wrap">
                <button
                  type="button"
                  className="btn tiny"
                  onClick={() => void handleCheckUpdate()}
                  disabled={checkingUpdate}
                >
                  <RefreshCw size={12} className={checkingUpdate ? "spin" : ""} />{" "}
                  {checkingUpdate ? "Checking…" : "Check for updates"}
                </button>
                <button
                  type="button"
                  className="btn tiny"
                  onClick={() =>
                    void openUrl("https://github.com/hariharen9/stash-desktop")
                  }
                >
                  GitHub <ArrowUpRight size={12} />
                </button>
                <button
                  type="button"
                  className="btn tiny"
                  onClick={() =>
                    void openUrl("https://github.com/hariharen9/stash-desktop/releases")
                  }
                >
                  Releases <ArrowUpRight size={12} />
                </button>
                <button
                  type="button"
                  className="btn tiny"
                  onClick={() =>
                    void openUrl("https://github.com/hariharen9/stash-desktop/issues")
                  }
                >
                  Report issue <ArrowUpRight size={12} />
                </button>
              </div>

              {updateErr && <div className="file-err">{updateErr}</div>}
              {updateInfo && (
                <div className="about-creator" style={{ marginTop: 4 }}>
                  <div className="about-creator-text">
                    <strong>
                      {updateInfo.updateAvailable
                        ? `v${updateInfo.latestVersion} is available`
                        : `Up to date (v${updateInfo.currentVersion})`}
                    </strong>
                    <span className="mut small">
                      {updateInfo.updateAvailable
                        ? `You're currently running v${updateInfo.currentVersion}.`
                        : "No newer GitHub Release found."}
                    </span>
                  </div>
                  {updateInfo.updateAvailable && (
                    <button
                      type="button"
                      className="btn tiny pri"
                      onClick={() => void openUrl(updateInfo.releaseUrl)}
                    >
                      Download <ArrowUpRight size={12} />
                    </button>
                  )}
                </div>
              )}

              <div className="about-stack">
                <span className="ds-fmt-badge">Tauri 2</span>
                <span className="ds-fmt-badge">Rust</span>
                <span className="ds-fmt-badge">SQLite FTS5</span>
                <span className="ds-fmt-badge">Argon2id + AES-256-GCM</span>
                <span className="ds-fmt-badge">MIT License</span>
              </div>
            </section>
          )}

          <div className="row" style={{ marginTop: 6 }}>
            <span className="mut small">Changes save automatically.</span>
            <span className="sp" />
            <button type="button" className="btn pri" onClick={onClose}>
              Done
            </button>
          </div>
        </div>
      </div>
    </Sheet>
  );
}
