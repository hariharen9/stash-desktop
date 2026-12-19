import { useState, type FormEvent } from "react";
import {
  Archive,
  CheckSquare,
  FolderKanban,
  Lock,
  RotateCcw,
  Tag,
  Trash2,
  X,
} from "lucide-react";
import type { Workspace } from "../../lib/types";

export function BulkActionBar({
  count,
  totalVisible,
  isTrash,
  isArchived,
  workspaces,
  busy,
  onSelectAll,
  onClear,
  onAddTag,
  onMoveWorkspace,
  onToggleArchive,
  onTrashOrRestore,
  onMoveToVault,
}: {
  count: number;
  totalVisible: number;
  isTrash: boolean;
  isArchived: boolean;
  workspaces: Workspace[];
  busy: boolean;
  onSelectAll: () => void;
  onClear: () => void;
  onAddTag: (rawTag: string) => void;
  onMoveWorkspace: (workspaceId: string) => void;
  onToggleArchive: () => void;
  onTrashOrRestore: () => void;
  onMoveToVault: () => void;
}) {
  const [tagDraft, setTagDraft] = useState("");
  const [wsDraft, setWsDraft] = useState("");

  if (count === 0) return null;

  const submitTag = (e: FormEvent) => {
    e.preventDefault();
    const cleaned = tagDraft.trim();
    if (!cleaned) return;
    onAddTag(cleaned);
    setTagDraft("");
  };

  return (
    <div className="bulk-bar" role="region" aria-label="Bulk actions">
      <div className="row gap-8 wrap">
        <span className="bulk-count">
          <CheckSquare size={14} /> {count} selected
        </span>
        {count < totalVisible && (
          <button
            type="button"
            className="btn tiny"
            disabled={busy}
            onClick={onSelectAll}
          >
            Select all ({totalVisible})
          </button>
        )}
      </div>

      <div className="row gap-8 wrap">
        {!isTrash && (
          <form className="bulk-inline-form" onSubmit={submitTag}>
            <Tag size={13} className="mut" />
            <input
              value={tagDraft}
              onChange={(e) => setTagDraft(e.target.value)}
              placeholder="Add tag…"
              disabled={busy}
            />
            <button
              type="submit"
              className="btn tiny pri"
              disabled={busy || !tagDraft.trim()}
            >
              Tag
            </button>
          </form>
        )}

        {!isTrash && (
          <div className="bulk-inline-form">
            <FolderKanban size={13} className="mut" />
            <select
              className="mini-select"
              value={wsDraft}
              disabled={busy}
              onChange={(e) => {
                const value = e.target.value;
                setWsDraft("");
                if (value === "__none__") onMoveWorkspace("");
                else if (value) onMoveWorkspace(value);
              }}
            >
              <option value="">Workspace…</option>
              <option value="__none__">Unassigned</option>
              {workspaces.map((w) => (
                <option key={w.id} value={w.id}>
                  {w.name}
                </option>
              ))}
            </select>
          </div>
        )}

        {!isTrash && (
          <button
            type="button"
            className="btn tiny"
            disabled={busy}
            onClick={onToggleArchive}
          >
            <Archive size={13} /> {isArchived ? "Unarchive" : "Archive"}
          </button>
        )}

        {!isTrash && (
          <button
            type="button"
            className="btn tiny"
            disabled={busy}
            onClick={onMoveToVault}
            title="Encrypt and move selected clips into Vault"
          >
            <Lock size={13} /> Vault
          </button>
        )}

        <button
          type="button"
          className={`btn tiny${isTrash ? " pri" : " danger"}`}
          disabled={busy}
          onClick={onTrashOrRestore}
        >
          {isTrash ? (
            <>
              <RotateCcw size={13} /> Restore
            </>
          ) : (
            <>
              <Trash2 size={13} /> Trash
            </>
          )}
        </button>

        <button
          type="button"
          className="icon-btn tiny"
          title="Clear selection"
          onClick={onClear}
        >
          <X size={14} />
        </button>
      </div>
    </div>
  );
}
