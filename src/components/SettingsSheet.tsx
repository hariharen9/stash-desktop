import { useEffect, useState } from "react";
import { Database, Keyboard, Monitor, Moon, PackageOpen, Sun, Trash2 } from "lucide-react";
import { api } from "../lib/api";
import { formatBytes, formatHotkey } from "../lib/format";
import {
  ACCENT_PALETTE,
  type Clip,
  type DomainTagRule,
  type KeywordTagRule,
  type Settings,
} from "../lib/types";
import { Sheet } from "./ui";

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

  // Capture the next key combo while recording a new global shortcut.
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

  const commitIgnoreApps = () => {
    const list = ignoreText
      .split("\n")
      .map((l) => l.trim().toLowerCase())
      .filter(Boolean);
    if (JSON.stringify(list) !== JSON.stringify(settings.ignoreApps)) {
      void update({ ignoreApps: list });
    }
  };

  return (
    <Sheet open={open} onClose={onClose} title="Settings" wide>
      <div className="set-wrap">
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
          <div className="set-sec-ttl">Capture & Paste</div>
          <label className="toggle-row">
            <input
              type="checkbox"
              checked={settings.autoPaste}
              onChange={(e) => void update({ autoPaste: e.target.checked })}
            />
            <span>
              <strong>Auto-paste after choosing a clip</strong>
              <span className="mut small block">
                Hides the panel and sends Ctrl/Cmd+V to the previous app.
              </span>
            </span>
          </label>
          <label className="toggle-row">
            <input
              type="checkbox"
              checked={settings.ignoreSensitive}
              onChange={(e) => void update({ ignoreSensitive: e.target.checked })}
            />
            <span>
              <strong>Never record sensitive-looking text</strong>
              <span className="mut small block">
                Skips API keys, private keys, JWTs, and password assignments.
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
                Clears sensitive text from the OS clipboard after 30s and auto-expires
                unsaved sensitive clips after 60s. Sensitive items are always masked.
              </span>
            </span>
          </label>
          <label className="field-label" style={{ marginTop: 10 }}>
            Ignore apps (one per line, matches app name or window title)
            <textarea
              className="fld"
              rows={5}
              value={ignoreText}
              onChange={(e) => setIgnoreText(e.target.value)}
              onBlur={commitIgnoreApps}
            />
          </label>
        </section>

        <section className="set-sec">
          <div className="set-sec-ttl">Auto-tagging & OCR</div>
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
                rows={3}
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
                rows={3}
                value={keywordText}
                placeholder={"3bhk = 3bhk\ninvoice = finance"}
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
                  setDomainText(nextDomains.map((r) => `${r.domain} = ${r.tag}`).join("\n"));
                  setKeywordText(nextKeywords.map((r) => `${r.keyword} = ${r.tag}`).join("\n"));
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
          <label className="toggle-row" style={{ marginTop: 10 }}>
            <input
              type="checkbox"
              checked={settings.ocrEnabled}
              onChange={(e) => void update({ ocrEnabled: e.target.checked })}
            />
            <span>
              <strong>OCR screenshots & images</strong>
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

        <section className="set-sec">
          <div className="set-sec-ttl">Retention & Storage</div>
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
                  void update({ maxHistory: Math.max(50, Number(e.target.value) || 5000) })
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
            Saved and pinned items are never removed by Clear history. Trash items are
            permanently deleted.
          </p>
        </section>

        <section className="set-sec">
          <div className="set-sec-ttl">
            <PackageOpen size={13} /> Sample pack
          </div>
          <p className="mut small" style={{ marginTop: 0 }}>
            Load a showcase set of clips with enriched link cards (GitHub, YouTube, PDF,
            HN, housing portals), a spreadsheet table, copied files, generated
            screenshots with OCR text, colors, code, rich HTML/RTF text, checklists, a
            masked sensitive clip, snoozed &amp; resurfacing clips, archived/trash items,
            three workspaces, and four snippets.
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
                ? `${sampleCount} sample clips currently loaded`
                : "No sample clips loaded"}
            </span>
          </div>
          <p className="mut small" style={{ marginTop: 8 }}>
            Samples are tagged internally and can be removed without touching your own
            clips. Unloading removes only sample clips, sample snippets, and sample
            workspaces.
          </p>
        </section>

        <section className="set-sec">
          <div className="set-sec-ttl">Startup & Shortcut</div>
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
            <span className="mut small">Opens the Quick Panel from any app.</span>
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
          <p className="mut small" style={{ marginTop: 8 }}>
            Clipboard watcher runs in the background. Data stays on this device in
            SQLite — no account, no cloud required.
          </p>
        </section>

        <div className="row">
          <span className="sp" />
          <button
            type="button"
            className="btn pri"
            onClick={() => {
              onToast("Settings saved");
              onClose();
            }}
          >
            Done
          </button>
        </div>
      </div>
    </Sheet>
  );
}
