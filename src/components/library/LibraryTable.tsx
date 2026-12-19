import type { MouseEvent } from "react";
import { Copy, RotateCcw, Star, Trash2 } from "lucide-react";
import { timeAgo } from "../../lib/format";
import type { Clip } from "../../lib/types";
import { ClipPreview } from "../ClipPreview";
import { KindBadge, TagPill } from "../ui";

export function LibraryTable({
  clips,
  query,
  onOpen,
  onCopy,
  onSave,
  onRestore,
  onTrash,
}: {
  clips: Clip[];
  query: string;
  onOpen: (clip: Clip) => void;
  onCopy: (clip: Clip) => void;
  onSave: (clip: Clip) => void;
  onRestore: (clip: Clip) => void;
  onTrash: (clip: Clip) => void;
}) {
  return (
    <div className="table-wrap card">
      <table className="cmp-table">
        <thead>
          <tr>
            <th>Type</th>
            <th>Clip</th>
            <th>Source</th>
            <th>Tags</th>
            <th>Used</th>
            <th>Actions</th>
          </tr>
        </thead>
        <tbody>
          {clips.map((clip) => (
            <tr key={clip.id} onClick={() => onOpen(clip)}>
              <td>
                <KindBadge clip={clip} />
              </td>
              <td className="table-clip">
                <ClipPreview clip={clip} query={query} compact />
              </td>
              <td className="mut small">
                {clip.sourceApp ?? "—"}
                {clip.sourceWindow ? (
                  <div className="truncate small">{clip.sourceWindow}</div>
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
          ))}
        </tbody>
      </table>
    </div>
  );
}
