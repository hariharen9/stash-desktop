import { ArrowRight, Library, Lock, Scissors, X } from "lucide-react";
import { api, isTauri, startWindowDrag } from "../../lib/api";
import { formatHotkey } from "../../lib/format";
import { targetAppLabel } from "../../lib/smartPaste";
import type { TargetApp } from "../../lib/types";
import { Kbd } from "../ui";

export function PanelHeader({
  hotkey,
  targetApp,
  vaultMode,
  embedded,
  onToggleVault,
  onStartSnip,
  onClose,
}: {
  hotkey: string;
  targetApp: TargetApp | null;
  vaultMode: boolean;
  embedded: boolean;
  onToggleVault: () => void;
  onStartSnip: () => void;
  onClose: () => void;
}) {
  return (
    <div
      className="panel-drag"
      data-tauri-drag-region
      onMouseDown={(e) => {
        if ((e.target as HTMLElement).closest("button, input")) return;
        void startWindowDrag();
      }}
    >
      <div className="row gap-8">
        <span className="logo small">Stash</span>
        <span className="panel-sub">Quick Panel</span>
        {targetApp?.app && (
          <span className="target-chip" title={targetAppLabel(targetApp) ?? undefined}>
            <ArrowRight size={11} /> {targetApp.app}
          </span>
        )}
      </div>
      <div className="row gap-6">
        <span className="hotkey-hint">
          <Kbd>{formatHotkey(hotkey)}</Kbd>
        </span>
        <button
          type="button"
          className={`icon-btn${vaultMode ? " on" : ""}`}
          title="Encrypted Vault"
          onClick={onToggleVault}
        >
          <Lock size={15} />
        </button>
        <button
          type="button"
          className="icon-btn"
          title="Snip & Stash (Ctrl/⌘ + Shift + Alt + S)"
          onClick={onStartSnip}
        >
          <Scissors size={15} />
        </button>
        {!embedded && (
          <button
            type="button"
            className="icon-btn"
            title="Open Stash"
            onClick={() => {
              void api.showMain();
              if (isTauri()) void api.hidePanel();
            }}
          >
            <Library size={16} />
          </button>
        )}
        <button
          type="button"
          className="icon-btn"
          title="Close"
          onClick={onClose}
        >
          <X size={17} />
        </button>
      </div>
    </div>
  );
}
