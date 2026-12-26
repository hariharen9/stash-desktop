import { useState } from "react";
import {
  ArrowUpRight,
  Command,
  Copy,
  CornerDownLeft,
  Layers,
  Lock,
  Pin,
  SlidersHorizontal,
  Sparkles,
  Star,
  Trash2,
} from "lucide-react";
import { mockGetClipboard, openUrl } from "../../lib/api";
import { effectiveKind } from "../../lib/detect";
import { formatDateTime, timeAgo } from "../../lib/format";
import { expandSnippet } from "../../lib/snippet";
import type { Transform } from "../../lib/transform";
import type { Clip, ClipPatch, Snippet, TargetApp } from "../../lib/types";
import { ClipPreview } from "../ClipPreview";
import { KindBadge, TagPill } from "../ui";

export function PanelPreview({
  selectedSnippet,
  selectedClip,
  query,
  tagInput,
  transformId,
  transformOptions,
  transformedResult,
  onTagInputChange,
  onAddTag,
  onRemoveTag,
  onTransformChange,
  onCopyTransformed,
  onPasteTransformed,
  onToggleCheckbox,
  onUpdateClip,
  onPasteSelected,
  onCopySelected,
  onAddToStack,
  onMoveToVault,
  onTrashSelected,
}: {
  selectedSnippet?: Snippet;
  selectedClip?: Clip;
  query: string;
  targetApp?: TargetApp | null;
  tagInput: string;
  transformId: string;
  transformOptions: Transform[];
  transformedResult: string | null;
  onTagInputChange: (val: string) => void;
  onAddTag: () => void;
  onRemoveTag: (tag: string) => void;
  onTransformChange: (id: string) => void;
  onCopyTransformed: () => void;
  onPasteTransformed: () => void;
  onToggleCheckbox: (lineIndex: number) => void;
  onUpdateClip: (id: string, patch: ClipPatch, msg?: string) => void;
  onPasteSelected: (opts?: { plain?: boolean; keepOpen?: boolean }) => void;
  onCopySelected: () => void;
  onAddToStack: () => void;
  onMoveToVault: (clip: Clip) => void;
  onTrashSelected: () => void;
}) {
  const [showTools, setShowTools] = useState(false);

  return (
    <div className="panel-preview">
      {selectedSnippet ? (
        <div className="preview-inner">
          <div className="row gap-8">
            <span className="kind-badge" style={{ background: "#ffd93d" }}>
              <Sparkles size={11} color="#7a4a00" /> snippet
            </span>
            <span className="mut small">
              updated {timeAgo(selectedSnippet.updatedAt)}
            </span>
          </div>
          <h2 className="preview-title">{selectedSnippet.title}</h2>
          <div className="snippet-expanded">
            <div className="set-sec-ttl">Expanded preview</div>
            <pre>
              {expandSnippet(selectedSnippet.body, {
                clipboard: mockGetClipboard(),
              })}
            </pre>
          </div>
          <div className="preview-actions">
            <button
              type="button"
              className="btn pri"
              onClick={() => onPasteSelected()}
            >
              <CornerDownLeft size={15} /> Paste snippet
            </button>
            <button type="button" className="btn" onClick={onCopySelected}>
              <Copy size={15} /> Copy
            </button>
          </div>
          <p className="mut small">
            Placeholders like <code>{"{{date}}"}</code>, <code>{"{{time}}"}</code>,{" "}
            <code>{"{{uuid}}"}</code> expand at paste time.
          </p>
        </div>
      ) : selectedClip ? (
        <div className="preview-inner">
          <div className="row gap-8 wrap">
            <KindBadge clip={selectedClip} />
            <span className="mut small">
              {formatDateTime(selectedClip.lastUsedAt)} · used{" "}
              {selectedClip.useCount}×
            </span>
            <span className="sp" />
            <button
              type="button"
              className={`icon-btn${selectedClip.pinned ? " on" : ""}`}
              title={selectedClip.pinned ? "Unpin" : "Pin"}
              onClick={() =>
                onUpdateClip(
                  selectedClip.id,
                  { pinned: !selectedClip.pinned },
                  selectedClip.pinned ? "Unpinned" : "Pinned",
                )
              }
            >
              <Pin size={15} />
            </button>
            <button
              type="button"
              className={`icon-btn${selectedClip.saved ? " on" : ""}`}
              title={selectedClip.saved ? "Remove from Saved" : "Save to library"}
              onClick={() =>
                onUpdateClip(
                  selectedClip.id,
                  { saved: !selectedClip.saved },
                  selectedClip.saved ? "Removed from Saved" : "Saved to library",
                )
              }
            >
              <Star size={15} />
            </button>
            <button
              type="button"
              className="icon-btn danger-ghost"
              title="Move to trash"
              onClick={onTrashSelected}
            >
              <Trash2 size={15} />
            </button>
          </div>

          {selectedClip.title && selectedClip.kind !== "link" && (
            <h2 className="preview-title">{selectedClip.title}</h2>
          )}

          <div className="preview-content">
            <ClipPreview
              clip={selectedClip}
              query={query}
              onToggleCheckbox={onToggleCheckbox}
            />
          </div>

          {selectedClip.note && (
            <div className="preview-note">
              <div className="set-sec-ttl">Annotation</div>
              <p>{selectedClip.note}</p>
            </div>
          )}

          {showTools && (
            <div className="panel-tools-drawer">
              <div className="preview-tags">
                {selectedClip.tags.map((t) => (
                  <TagPill key={t} tag={t} onRemove={() => onRemoveTag(t)} />
                ))}
                <input
                  className="tag-input"
                  placeholder="+ tag"
                  value={tagInput}
                  onChange={(e) => onTagInputChange(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      e.preventDefault();
                      onAddTag();
                    }
                  }}
                />
              </div>

              <div className="preview-meta">
                {selectedClip.sourceApp && (
                  <span>
                    from <strong>{selectedClip.sourceApp}</strong>
                  </span>
                )}
                {selectedClip.sourceWindow && (
                  <span className="mut"> · {selectedClip.sourceWindow}</span>
                )}
                {selectedClip.imageWidth && selectedClip.imageHeight && (
                  <span className="mut">
                    {" "}
                    · {selectedClip.imageWidth}×{selectedClip.imageHeight}
                  </span>
                )}
              </div>

              {selectedClip.kind !== "image" && selectedClip.kind !== "files" && (
                <div className="transform-box">
                  <div className="transform-row">
                    <Sparkles size={13} className="mut" />
                    <span className="set-sec-ttl" style={{ whiteSpace: "nowrap" }}>
                      Paste as
                    </span>
                    <select
                      className="mini-select transform-select"
                      value={transformId}
                      onChange={(e) => onTransformChange(e.target.value)}
                    >
                      {transformOptions.map((t) => (
                        <option key={t.id} value={t.id}>
                          {t.group} · {t.label}
                        </option>
                      ))}
                    </select>
                    <button
                      type="button"
                      className="btn tiny"
                      onClick={onCopyTransformed}
                      title="Copy transformed"
                    >
                      <Copy size={12} />
                    </button>
                    <button
                      type="button"
                      className="btn tiny pri"
                      onClick={onPasteTransformed}
                    >
                      <CornerDownLeft size={12} /> Paste
                    </button>
                  </div>
                  {transformedResult !== null && (
                    <pre
                      className={`transform-preview${transformedResult.startsWith("Error: ") ? " is-err" : ""}`}
                    >
                      {transformedResult.startsWith("Error: ")
                        ? transformedResult.slice(7)
                        : transformedResult.slice(0, 600)}
                    </pre>
                  )}
                </div>
              )}
            </div>
          )}

          <div className="preview-actions">
            <button
              type="button"
              className="btn pri"
              onClick={() => onPasteSelected()}
            >
              <CornerDownLeft size={14} /> Paste
            </button>
            <button
              type="button"
              className="btn"
              onClick={() => onPasteSelected({ plain: true })}
              title="Paste as plain text"
            >
              Plain
            </button>
            <button type="button" className="btn" onClick={onCopySelected}>
              <Copy size={14} /> Copy
            </button>
            {effectiveKind(selectedClip) === "link" && (
              <button
                type="button"
                className="btn"
                title="Open link"
                onClick={() => void openUrl(selectedClip.text.trim())}
              >
                <ArrowUpRight size={14} />
              </button>
            )}
            <span className="sp" />
            <button
              type="button"
              className={`btn${showTools ? " on" : ""}`}
              title="Tags & Paste as transforms"
              onClick={() => setShowTools((v) => !v)}
            >
              <SlidersHorizontal size={14} />
            </button>
            <button
              type="button"
              className="btn"
              title="Add to paste stack (Tab)"
              onClick={onAddToStack}
            >
              <Layers size={14} />
            </button>
            <button
              type="button"
              className="btn"
              title="Move to Vault (encrypted)"
              onClick={() => onMoveToVault(selectedClip)}
            >
              <Lock size={14} />
            </button>
          </div>
        </div>
      ) : (
        <div className="preview-empty">
          <div className="empty-mark">
            <Command size={28} color="#f08c00" />
          </div>
          <p className="mut">Select a clip to preview, transform, and paste.</p>
        </div>
      )}
    </div>
  );
}
