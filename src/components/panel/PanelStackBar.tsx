import { Clipboard, Layers, X } from "lucide-react";
import { clipTitle } from "../../lib/detect";
import type { Clip } from "../../lib/types";

export function PanelStackBar({
  stackClips,
  onRemove,
  onClear,
  onPasteAll,
}: {
  stackClips: Clip[];
  onRemove: (id: string) => void;
  onClear: () => void;
  onPasteAll: () => void;
}) {
  if (stackClips.length === 0) return null;
  return (
    <div className="stack-bar">
      <div className="row gap-6 wrap">
        <Layers size={14} />
        <strong className="small">Paste stack ({stackClips.length})</strong>
        {stackClips.map((c) => (
          <span key={c.id} className="stack-chip">
            {clipTitle(c).slice(0, 24)}
            <button
              type="button"
              onClick={() => onRemove(c.id)}
              aria-label="Remove from stack"
            >
              <X size={11} />
            </button>
          </span>
        ))}
      </div>
      <div className="row gap-6">
        <button type="button" className="btn tiny" onClick={onClear}>
          Clear
        </button>
        <button type="button" className="btn tiny pri" onClick={onPasteAll}>
          <Clipboard size={12} /> Paste all
        </button>
      </div>
    </div>
  );
}
