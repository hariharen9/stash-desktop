import type { MouseEvent } from "react";
import { Copy, RotateCcw, Star, Trash2 } from "lucide-react";
import { timeAgo } from "../../lib/format";
import { parseClipSource } from "../../lib/sources";
import type { Clip } from "../../lib/types";
import { ClipPreview } from "../ClipPreview";
import { SourceIcon } from "../icons";
import { KindBadge, TagPill } from "../ui";

export function LibraryTable({
  clips,
  query,
  selectedIds,
  onToggleSelect,
  onToggleSelectAll,
  onOpen,
  onCopy,
  onSave,
  onRestore,
  onTrash,
}: {
  clips: Clip[];
  query: string;
  selectedIds: Set<string>;
  onToggleSelect: (clip: Clip) => void;
  onToggleSelectAll: () => void;
  onOpen: (clip: Clip) => void;
  onCopy: (clip: Clip) => void;
  onSave: (clip: Clip) => void;
  onRestore: (clip: Clip) => void;
  onTrash: (clip: Clip) => void;
}) {
  const allSelected =
    clips.length > 0 && clips.every((c) => selectedIds.has(c.id));
  return (
    <div className="table-wrap card">
      <table className="cmp-table">
        <thead>
          <tr>
            <th style={{ width: 34 }}>
              <input
                type="checkbox"
                className="select-check always"
                checked={allSelected}
                onChange={onToggleSelectAll}
                aria-label="Select all visible clips"
              />
            </th>
            <th>Type</th>
            <th>Clip</th>
            <th>Source</th>
            <th>Tags</th>
            <th>Used</th>
            <th>Actions</th>
          </tr>
        </thead>
        <tbody>
          {clips.map((clip) => {
            const isSelected = selectedIds.has(clip.id);
            const parsedSource = parseClipSource(clip.sourceApp, clip.sourceWindow);
            return (
            <tr
              key={clip.id}
              className={isSelected ? "selected" : undefined}
              onClick={(e) => {
                if (e.shiftKey || selectedIds.size > 0) {
                  onToggleSelect(clip);
                  return;
                }
                onOpen(clip);
              }}
            >
              <td onClick={(e) => e.stopPropagation()}>
                <input
                  type="checkbox"
                  className="select-check always"
                  checked={isSelected}
                  onChange={() => onToggleSelect(clip)}
                  aria-label={`Select clip ${clip.title ?? clip.id}`}
                />
              </td>
              <td>
                <KindBadge clip={clip} />
              </td>
              <td className="table-clip">
                <ClipPreview clip={clip} query={query} compact />
              </td>
              <td className="mut small" title={parsedSource?.tooltip}>
                {parsedSource ? (
                  <span className="row gap-4">
                    <SourceIcon category={parsedSource.category} size={12} />
                    <span>{parsedSource.chipLabel}</span>
                  </span>
                ) : (
                  "—"
                )}
                {parsedSource?.detail ? (
                  <div className="truncate small">{parsedSource.detail}</div>
                ) : null}
              </td>
              <td>
                <div className="row gap-4 wrap">
                  {clip.tags.map((t) => (
                    <TagPill key={t} tag={t} />
                  ))}
                </div>
              </td>
              <td className="mono small">
                ×{clip.useCount}
                <div className="mut small">{timeAgo(clip.lastUsedAt)}</div>
              </td>
              <td>
                <div className="row gap-4">
                  <button
                    type="button"
                    className="icon-btn tiny"
                    title="Copy"
                    onClick={(e: MouseEvent) => {
                      e.stopPropagation();
                      onCopy(clip);
                    }}
                  >
                    <Copy size={13} />
                  </button>
                  <button
                    type="button"
                    className={`icon-btn tiny${clip.saved ? " on" : ""}`}
                    title="Save"
                    onClick={(e: MouseEvent) => {
                      e.stopPropagation();
                      onSave(clip);
                    }}
                  >
                    <Star size={13} />
                  </button>
                  {clip.trashedAt ? (
                    <button
                      type="button"
                      className="icon-btn tiny"
                      title="Restore"
                      onClick={(e: MouseEvent) => {
                        e.stopPropagation();
                        onRestore(clip);
                      }}
                    >
                      <RotateCcw size={13} />
                    </button>
                  ) : (
                    <button
                      type="button"
                      className="icon-btn tiny danger"
                      title="Trash"
                      onClick={(e: MouseEvent) => {
                        e.stopPropagation();
                        onTrash(clip);
                      }}
                    >
                      <Trash2 size={13} />
                    </button>
                  )}
                </div>
              </td>
            </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
