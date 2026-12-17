import { useRef, useState } from "react";
import {
  Clipboard,
  Copy,
  Pencil,
  Plus,
  Sparkles,
  Trash2,
} from "lucide-react";
import { api, mockGetClipboard } from "../lib/api";
import { expandSnippet, SNIPPET_PLACEHOLDERS, snippetPreview } from "../lib/snippet";
import type { Snippet } from "../lib/types";
import { EmptyState, Sheet } from "./ui";

interface EditState {
  id: string | null;
  title: string;
  body: string;
}

export function SnippetsView({
  snippets,
  onToast,
}: {
  snippets: Snippet[];
  onToast: (message: string, actionLabel?: string, onAction?: () => void) => void;
}) {
  const [editing, setEditing] = useState<EditState | null>(null);
  const bodyRef = useRef<HTMLTextAreaElement>(null);

  const startNew = () => setEditing({ id: null, title: "", body: "" });

  const insertToken = (token: string) => {
    if (!editing) return;
    const el = bodyRef.current;
    if (!el) {
      setEditing({ ...editing, body: editing.body + token });
      return;
    }
    const start = el.selectionStart ?? editing.body.length;
    const end = el.selectionEnd ?? editing.body.length;
    const next = editing.body.slice(0, start) + token + editing.body.slice(end);
    setEditing({ ...editing, body: next });
    requestAnimationFrame(() => {
      el.focus();
      el.setSelectionRange(start + token.length, start + token.length);
    });
  };

  const save = async () => {
    if (!editing) return;
    const title = editing.title.trim();
    const body = editing.body;
    if (!title || !body.trim()) {
      onToast("Add a title and body first");
      return;
    }
    try {
      await api.saveSnippet(editing.id, title, body);
      setEditing(null);
      onToast(editing.id ? "Snippet updated ✓" : "Snippet created ✓");
    } catch (err) {
      onToast(err instanceof Error ? err.message : "Couldn't save snippet");
    }
  };

  const remove = async (snippet: Snippet) => {
    if (!window.confirm(`Delete snippet "${snippet.title}"?`)) return;
    try {
      await api.deleteSnippet(snippet.id);
      onToast("Snippet deleted");
    } catch (err) {
      onToast(err instanceof Error ? err.message : "Couldn't delete snippet");
    }
  };

  const paste = async (snippet: Snippet) => {
    const expanded = expandSnippet(snippet.body, { clipboard: mockGetClipboard() });
    try {
      await api.pasteText(expanded, false);
      onToast("Expanded snippet copied ⧉");
    } catch (err) {
      onToast(err instanceof Error ? err.message : "Copy failed");
    }
  };

  const copy = async (snippet: Snippet) => {
    const expanded = expandSnippet(snippet.body, { clipboard: mockGetClipboard() });
    await api.copyText(expanded);
    onToast("Copied ⧉");
  };

  return (
    <div className="snippets-view">
      <div className="section-head">
        <div>
          <h2>Snippets</h2>
          <p className="mut">
            Reusable text with dynamic placeholders. Expand on paste.
          </p>
        </div>
        <button type="button" className="btn pri" onClick={startNew}>
          <Plus size={16} /> New snippet
        </button>
      </div>

      {snippets.length === 0 ? (
        <EmptyState
          title="No snippets yet"
          body="Create saved replies, templates, and checklists with placeholders like {{date}} and {{uuid}}."
          action={
            <button type="button" className="btn pri" onClick={startNew}>
              <Plus size={16} /> Create your first snippet
            </button>
          }
        />
      ) : (
        <div className="snippets-grid">
          {snippets.map((snippet) => (
            <div className="card snippet-card" key={snippet.id}>
              <div className="row gap-8">
                <span className="kind-badge" style={{ background: "#ffd93d" }}>
                  ✦ snippet
                </span>
                <h3>{snippet.title}</h3>
              </div>
              <pre className="snippet-preview">{snippet.body}</pre>
              <div className="mut small">{snippetPreview(snippet.body)}</div>
              <div className="row gap-6 wrap">
                <button
                  type="button"
                  className="btn tiny pri"
                  onClick={() => void paste(snippet)}
                >
                  <Clipboard size={13} /> Copy expanded
                </button>
                <button
                  type="button"
                  className="btn tiny"
                  onClick={() => void copy(snippet)}
                >
                  <Copy size={13} /> Copy
                </button>
                <span className="sp" />
                <button
                  type="button"
                  className="btn tiny"
                  onClick={() =>
                    setEditing({
                      id: snippet.id,
                      title: snippet.title,
                      body: snippet.body,
                    })
                  }
                >
                  <Pencil size={13} /> Edit
                </button>
                <button
                  type="button"
                  className="btn tiny danger"
                  onClick={() => void remove(snippet)}
                >
                  <Trash2 size={13} />
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      <Sheet
        open={editing !== null}
        onClose={() => setEditing(null)}
        title={editing?.id ? "Edit snippet" : "New snippet"}
      >
        {editing && (
          <div className="form-grid">
            <label className="field-label">
              Title
              <input
                className="fld"
                value={editing.title}
                onChange={(e) => setEditing({ ...editing, title: e.target.value })}
                placeholder="e.g. Meeting notes"
                autoFocus
              />
            </label>
            <label className="field-label">
              Body
              <textarea
                ref={bodyRef}
                className="fld"
                rows={9}
                value={editing.body}
                onChange={(e) => setEditing({ ...editing, body: e.target.value })}
                placeholder="Write your snippet… use {{date}}, {{time}}, {{uuid}}"
              />
            </label>
            <div>
              <div className="set-sec-ttl">
                <Sparkles size={13} /> Insert placeholder
              </div>
              <div className="row gap-6 wrap">
                {SNIPPET_PLACEHOLDERS.map((p) => (
                  <button
                    key={p.token}
                    type="button"
                    className="chip"
                    title={p.desc}
                    onClick={() => insertToken(p.token)}
                  >
                    <code>{p.token}</code>
                  </button>
                ))}
              </div>
            </div>
            <div className="row gap-8">
              <span className="sp" />
              <button type="button" className="btn" onClick={() => setEditing(null)}>
                Cancel
              </button>
              <button type="button" className="btn pri" onClick={() => void save()}>
                Save snippet
              </button>
            </div>
          </div>
        )}
      </Sheet>
    </div>
  );
}
