import { useEffect, useState } from "react";
import { Database, Keyboard, Trash2 } from "lucide-react";
import { api } from "../lib/api";
import { formatBytes, formatHotkey } from "../lib/format";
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
  update: (patch: Partial<Settings>) => Promise<string | null>;
  clips: Clip[];
  onClearHistory: () => void;
  onEmptyTrash: () => void;
  onToast: (msg: string) => void;
}) {
  const [ignoreText, setIgnoreText] = useState(settings.ignoreApps.join("\n"));
  const [autostart, setAutostart] = useState<boolean | null>(null);
  const [recording, setRecording] = useState(false);

  useEffect(() => {
    setIgnoreText(settings.ignoreApps.join("\n"));
  }, [settings.ignoreApps, open]);

  useEffect(() => {
    if (!open) {
      setRecording(false);
      return;
    }
    void api
      .getAutostart()
      .then(setAutostart)
      .catch(() => setAutostart(false));
  }, [open]);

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
