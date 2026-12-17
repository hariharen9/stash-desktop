import { useEffect, useState } from "react";
import { Database, Trash2 } from "lucide-react";
import { formatBytes } from "../lib/format";
import { ACCENT_PALETTE, type Clip, type Settings } from "../lib/types";
import { Sheet } from "./ui";

export function SettingsSheet({
  open,
  onClose,
  settings,
  update,
  clips,
  onClearHistory,
  onEmptyTrash,
  onToast,
}: {
  open: boolean;
  onClose: () => void;
  settings: Settings;
  update: (patch: Partial<Settings>) => Promise<void>;
  clips: Clip[];
  onClearHistory: () => void;
  onEmptyTrash: () => void;
  onToast: (msg: string) => void;
}) {
  const [ignoreText, setIgnoreText] = useState(settings.ignoreApps.join("\n"));

  useEffect(() => {
    setIgnoreText(settings.ignoreApps.join("\n"));
  }, [settings.ignoreApps, open]);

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
                {theme === "light" ? "☀ Light" : theme === "dark" ? "☾ Dark" : "◐ Auto"}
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
              <strong>Mark sensitive clips and mask them</strong>
              <span className="mut small block">
                Sensitive items are hidden behind a reveal button in lists and previews.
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
          <div className="set-sec-ttl">History & Storage</div>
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
              Max history items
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
          <div className="set-sec-ttl">Global Shortcut</div>
          <div className="row gap-8 wrap">
            <span className="kbd-display">{settings.hotkey}</span>
            <span className="mut small">
              Opens the Quick Panel from any app.
            </span>
          </div>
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
