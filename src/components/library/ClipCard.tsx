import { memo } from "react";
import {
  AlarmClock,
  ArrowUpRight,
  Copy,
  FolderKanban,
  Pencil,
  Pin,
  RotateCcw,
  Star,
  Trash2,
} from "lucide-react";
import { effectiveKind } from "../../lib/detect";
import { timeAgo } from "../../lib/format";
import { parseClipSource } from "../../lib/sources";
import { STATUS_LIST, type Clip } from "../../lib/types";
import { ClipPreview } from "../ClipPreview";
import { SourceIcon, StatusIcon } from "../icons";
import { KindBadge, TagPill } from "../ui";

export const ClipCard = memo(function ClipCard({
  clip,
  query,
  workspaceName,
  selected = false,
  selectionMode = false,
  onToggleSelect,
  onOpen,
  onCopy,
  onPin,
  onSave,
  onTrash,
  onOpenUrl,
  onTagClick,
  onSourceClick,
  onToggleCheckbox,
}: {
  clip: Clip;
  query: string;
  workspaceName?: string;
  selected?: boolean;
  selectionMode?: boolean;
  onToggleSelect?: (clip: Clip) => void;
  onOpen: (clip: Clip) => void;
  onCopy: (clip: Clip) => void;
  onPin: (clip: Clip) => void;
  onSave: (clip: Clip) => void;
  onTrash: (clip: Clip) => void;
  onOpenUrl: (clip: Clip) => void;
  onTagClick: (tag: string) => void;
  onSourceClick: (appKey: string, subKey?: string | null) => void;
  onToggleCheckbox: (clip: Clip, lineIndex: number) => void;
}) {
  const kind = effectiveKind(clip);
  const parsedSource = parseClipSource(clip.sourceApp, clip.sourceWindow);
  const statusInfo = STATUS_LIST.find((s) => s.value === clip.status);
  const snoozedFuture =
    clip.snoozedUntil != null && clip.snoozedUntil > 0 && clip.snoozedUntil > Date.now();
  const snoozeDue =
    clip.snoozedUntil != null && clip.snoozedUntil > 0 && clip.snoozedUntil <= Date.now();

  return (
    <article
      className={`card clip-card${clip.pinned ? " pinned" : ""}${clip.sensitive ? " sensitive" : ""}${selected ? " selected" : ""}`}
      tabIndex={0}
      onClick={(e) => {
        if ((e.shiftKey || selectionMode) && onToggleSelect) {
          onToggleSelect(clip);
          return;
        }
        onOpen(clip);
      }}
      onKeyDown={(e) => {
        if (e.key === "Enter") onOpen(clip);
      }}
    >
      <div className="clip-card-top">
        {onToggleSelect && (
          <input
            type="checkbox"
            className="select-check"
            checked={selected}
            aria-label={`Select clip ${clip.title ?? clip.id}`}
            onClick={(e) => e.stopPropagation()}
            onChange={() => onToggleSelect(clip)}
          />
        )}
        <KindBadge clip={clip} />
        {statusInfo && (
          <span className="status-pill" style={{ background: statusInfo.color }}>
            <StatusIcon value={statusInfo.value} size={11} /> {statusInfo.label}
          </span>
        )}
        {clip.saved && (
          <span className="pill subtle" title="Saved to library">
            <Star size={11} color="#b35c00" /> saved
          </span>
        )}
        {snoozedFuture && (
          <span className="pill" style={{ background: "#d0bfff" }}>
            <AlarmClock size={11} color="#5f3dc4" /> snoozed
          </span>
        )}
        {snoozeDue && (
          <span className="pill" style={{ background: "#ffd93d" }}>
            <AlarmClock size={11} color="#7a4a00" /> due
          </span>
        )}
        {workspaceName && (
          <span className="pill" style={{ background: "#c0eb75" }}>
            <FolderKanban size={11} color="#365314" /> {workspaceName}
          </span>
        )}
        <span className="sp" />
        <span className="mut small">{timeAgo(clip.lastUsedAt)}</span>
        {clip.useCount > 1 && (
          <span className="use-pill" title={`Copied ${clip.useCount} times`}>
            ×{clip.useCount}
          </span>
        )}
      </div>

      <div className="clip-card-content">
        <ClipPreview
          clip={clip}
          query={query}
          compact
          onToggleCheckbox={(idx) => onToggleCheckbox(clip, idx)}
        />
      </div>

      {clip.note && (
        <div className="card-note">
          <span className="note-mark">
            <Pencil size={12} color="#7a4a00" />
          </span>{" "}
          {clip.note}
        </div>
      )}

      <div className="clip-card-meta">
        {parsedSource && (
          <button
            type="button"
            className="meta-chip clickable"
            title={parsedSource.tooltip}
            onClick={(e) => {
              e.stopPropagation();
              onSourceClick(parsedSource.appKey, parsedSource.subKey ?? null);
            }}
          >
            <SourceIcon category={parsedSource.category} size={11} />{" "}
            {parsedSource.chipLabel}
          </button>
        )}
        {clip.tags.slice(0, 5).map((t) => (
          <TagPill key={t} tag={t} onClick={() => onTagClick(t)} />
        ))}
        {clip.tags.length > 5 && (
          <span className="mut small">+{clip.tags.length - 5}</span>
        )}
      </div>

      <div className="clip-card-actions">
        {clip.trashedAt ? (
          <button
            type="button"
            className="btn tiny pri"
            onClick={(e) => {
              e.stopPropagation();
              onTrash(clip);
            }}
          >
            <RotateCcw size={13} /> Restore
          </button>
        ) : (
          <>
            <button
              type="button"
              className="btn tiny pri"
              title="Copy to clipboard"
              onClick={(e) => {
                e.stopPropagation();
                onCopy(clip);
              }}
            >
              <Copy size={13} /> Copy
            </button>
            {kind === "link" && (
              <button
                type="button"
                className="btn tiny"
                title="Open link"
                onClick={(e) => {
                  e.stopPropagation();
                  onOpenUrl(clip);
                }}
              >
                <ArrowUpRight size={13} /> Open
              </button>
            )}
            <span className="sp" />
            <button
              type="button"
              className={`icon-btn${clip.pinned ? " on" : ""}`}
              title={clip.pinned ? "Unpin" : "Pin"}
              onClick={(e) => {
                e.stopPropagation();
                onPin(clip);
              }}
            >
              <Pin size={14} />
            </button>
            <button
              type="button"
              className={`icon-btn${clip.saved ? " on" : ""}`}
              title={clip.saved ? "Remove from Saved" : "Save"}
              onClick={(e) => {
                e.stopPropagation();
                onSave(clip);
              }}
            >
              <Star size={14} />
            </button>
            <button
              type="button"
              className="icon-btn danger"
              title="Move to trash"
              onClick={(e) => {
                e.stopPropagation();
                onTrash(clip);
              }}
            >
              <Trash2 size={14} />
            </button>
          </>
        )}
      </div>
    </article>
  );
});
