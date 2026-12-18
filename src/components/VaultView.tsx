import { useMemo, useState, type FormEvent } from "react";
import {
  Clipboard,
  Copy,
  KeyRound,
  Lock,
  Pencil,
  Pin,
  Plus,
  RotateCcw,
  Search,
  Settings,
  ShieldCheck,
  Trash2,
  Unlock,
} from "lucide-react";
import type { VaultApi } from "../hooks/useVault";
import {
  cleanTag,
  detectKindFromText,
  extractInlineTags,
} from "../lib/detect";
import { timeAgo } from "../lib/format";
import type { VaultItem } from "../lib/types";
import { vaultItemToClip } from "../lib/vault";
import { ClipPreview } from "./ClipPreview";
import { EmptyState, KindBadge, Sheet, TagPill } from "./ui";

export function VaultView({
  vault,
  onToast,
}: {
  vault: VaultApi;
  onToast: (msg: string) => void;
}) {
  const [passphrase, setPassphrase] = useState("");
  const [confirmPassphrase, setConfirmPassphrase] = useState("");
  const [search, setSearch] = useState("");
  const [tagFilter, setTagFilter] = useState<string | null>(null);
  const [showTrash, setShowTrash] = useState(false);
  const [draft, setDraft] = useState("");
  const [expanded, setExpanded] = useState(false);
  const [editing, setEditing] = useState<VaultItem | null>(null);
  const [editTitle, setEditTitle] = useState("");
  const [editText, setEditText] = useState("");
  const [editNote, setEditNote] = useState("");
  const [editTags, setEditTags] = useState("");
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [currentPass, setCurrentPass] = useState("");
  const [newPass, setNewPass] = useState("");
  const [confirmNewPass, setConfirmNewPass] = useState("");
  const [destroyPass, setDestroyPass] = useState("");

  const { status, items, busy, error } = vault;

  const visibleItems = useMemo(() => {
    const words = search.trim().toLowerCase().split(/\s+/).filter(Boolean);
    return items.filter((item) => {
      if (Boolean(item.trashedAt) !== showTrash) return false;
      if (tagFilter && !item.tags.includes(tagFilter)) return false;
      if (words.length > 0) {
        const hay = [
          item.title ?? "",
          item.text,
          item.note ?? "",
          item.tags.join(" "),
          item.ocrText ?? "",
          item.description ?? "",
        ]
          .join(" ")
          .toLowerCase();
        if (!words.every((w) => hay.includes(w))) return false;
      }
      return true;
    });
  }, [items, search, tagFilter, showTrash]);

  const tags = useMemo(() => {
    const map = new Map<string, number>();
    for (const item of items) {
      if (item.trashedAt) continue;
      for (const tag of item.tags) map.set(tag, (map.get(tag) ?? 0) + 1);
    }
    return [...map.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
  }, [items]);

  const handleSetup = async (ev: FormEvent) => {
    ev.preventDefault();
    if (passphrase.length < 6) {
      onToast("Passphrase must be at least 6 characters");
      return;
    }
    if (passphrase !== confirmPassphrase) {
      onToast("Passphrases don't match");
      return;
    }
    const ok = await vault.setup(passphrase);
    if (ok) {
      setPassphrase("");
      setConfirmPassphrase("");
      onToast("Encrypted vault created");
    }
  };

  const handleUnlock = async (ev: FormEvent) => {
    ev.preventDefault();
    const ok = await vault.unlock(passphrase);
    if (ok) {
      setPassphrase("");
      onToast("Vault unlocked");
    }
  };

  const handleLock = async () => {
    await vault.lock();
    setShowTrash(false);
    setSearch("");
    setTagFilter(null);
    setSettingsOpen(false);
    onToast("Vault locked");
  };

  const handleCreate = async (ev?: FormEvent) => {
    ev?.preventDefault();
    const raw = draft;
    const { cleanText, tags: inlineTags } = extractInlineTags(raw);
    const text = cleanText || raw.trim();
    if (!text) return;
    const item = await vault.createItem({
      text,
      kind: detectKindFromText(text),
      tags: inlineTags,
    });
    if (item) {
      setDraft("");
      setExpanded(false);
      onToast("Saved to vault");
    }
  };

  const openEdit = (item: VaultItem) => {
    setEditing(item);
    setEditTitle(item.title ?? "");
    setEditText(item.text);
    setEditNote(item.note ?? "");
    setEditTags(item.tags.join(", "));
  };

  const saveEdit = async () => {
    if (!editing) return;
    const parsedTags = [
      ...new Set(
        editTags
          .split(/[,\s]+/)
          .map(cleanTag)
          .filter(Boolean),
      ),
    ];
    const updated = await vault.updateItem(editing.id, {
      title: editTitle,
      text: editText,
      note: editNote,
      tags: parsedTags,
    });
    if (updated) {
      setEditing(null);
      onToast("Vault item updated");
    }
  };

  const copyItem = async (item: VaultItem, plain = false) => {
    const ok = await vault.pasteItem(item.id, plain, false);
    if (ok) onToast(plain ? "Copied as plain text" : "Copied from vault");
  };

  const handleChangePassphrase = async (ev: FormEvent) => {
    ev.preventDefault();
    if (newPass.length < 6) {
      onToast("New passphrase must be at least 6 characters");
      return;
    }
    if (newPass !== confirmNewPass) {
      onToast("New passphrases don't match");
      return;
    }
    const ok = await vault.changePassphrase(currentPass, newPass);
    if (ok) {
      setCurrentPass("");
      setNewPass("");
      setConfirmNewPass("");
      onToast("Passphrase changed");
    }
  };

  const handleDestroy = async (ev: FormEvent) => {
    ev.preventDefault();
    if (!window.confirm("Destroy the vault and permanently delete all vault items?")) {
      return;
    }
    const ok = await vault.destroy(destroyPass);
    if (ok) {
      setDestroyPass("");
      setSettingsOpen(false);
      onToast("Vault destroyed");
    }
  };

  return (
    <div className="vault-view">
      <div className="vault-head">
        <div className="row gap-8 wrap">
          <span className="vault-icon">
            <Lock size={20} />
          </span>
          <div>
            <h1>Encrypted Vault</h1>
            <p className="mut small">
              Argon2id + AES-256-GCM · local-only, zero-knowledge
            </p>
          </div>
          <span
            className={`vault-state${status.unlocked ? " on" : ""}`}
          >
            {!status.exists
              ? "Not set up"
              : status.unlocked
                ? "Unlocked"
                : "Locked"}
          </span>
        </div>
        {status.exists && status.unlocked && (
          <div className="row gap-6 wrap">
            <button
              type="button"
              className="btn tiny"
              onClick={() => setSettingsOpen(true)}
            >
              <Settings size={14} /> Vault settings
            </button>
            <button
              type="button"
              className="btn tiny pri"
              onClick={() => void handleLock()}
            >
              <Lock size={14} /> Lock vault
            </button>
          </div>
        )}
      </div>

      {error && (
        <div className="vault-error" role="alert">
          {error}
        </div>
      )}

      {!status.exists && (
        <form className="vault-gate card" onSubmit={(e) => void handleSetup(e)}>
          <div className="vault-gate-icon">
            <ShieldCheck size={30} />
          </div>
          <h2>Create your encrypted vault</h2>
          <p className="mut">
            A private space for sensitive clips and text. Everything is encrypted
            on this device with a key derived from your passphrase — the passphrase
            is never stored or sent anywhere.
          </p>
          <ul className="vault-points">
            <li>Argon2id key derivation + AES-256-GCM authenticated encryption</li>
            <li>Auto-locks after 5 minutes idle, when hidden, or on screen lock</li>
            <li>Vault items never appear in search, exports, OCR, or history</li>
            <li>
              <strong>No recovery:</strong> if you forget the passphrase, the vault
              cannot be decrypted
            </li>
          </ul>
          <label className="field-label">
            Passphrase (8+ characters recommended)
            <input
              className="fld"
              type="password"
              autoComplete="new-password"
              value={passphrase}
              onChange={(e) => setPassphrase(e.target.value)}
              placeholder="Choose a strong passphrase"
              autoFocus
            />
          </label>
          <label className="field-label">
            Confirm passphrase
            <input
              className="fld"
              type="password"
              autoComplete="new-password"
              value={confirmPassphrase}
              onChange={(e) => setConfirmPassphrase(e.target.value)}
              placeholder="Repeat passphrase"
            />
          </label>
          <div className="row gap-8">
            <span className="sp" />
            <button type="submit" className="btn pri" disabled={busy}>
              <ShieldCheck size={15} /> {busy ? "Creating…" : "Create vault"}
            </button>
          </div>
        </form>
      )}

      {status.exists && !status.unlocked && (
        <form className="vault-gate card" onSubmit={(e) => void handleUnlock(e)}>
          <div className="vault-gate-icon">
            <KeyRound size={28} />
          </div>
          <h2>Unlock your vault</h2>
          <p className="mut">
            Enter your passphrase to decrypt vault items. It stays in memory only
            while unlocked.
          </p>
          <label className="field-label">
            Passphrase
            <input
              className="fld"
              type="password"
              autoComplete="current-password"
              value={passphrase}
              onChange={(e) => setPassphrase(e.target.value)}
              placeholder="Enter passphrase"
              autoFocus
            />
          </label>
          <div className="row gap-8">
            <span className="mut small">
              Auto-locks after 5 min idle · hidden window · screen lock
            </span>
            <span className="sp" />
            <button type="submit" className="btn pri" disabled={busy}>
              <Unlock size={15} /> {busy ? "Unlocking…" : "Unlock"}
            </button>
          </div>
        </form>
      )}

      {status.exists && status.unlocked && (
        <>
          <div className="vault-toolbar">
            <div className="search-box vault-search">
              <Search size={16} className="search-ic" />
              <input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search unlocked vault items…"
                spellCheck={false}
              />
            </div>
            <div className="segmented">
              <button
                type="button"
                className={!showTrash ? "on" : ""}
                onClick={() => setShowTrash(false)}
              >
                Items ({status.itemCount})
              </button>
              <button
                type="button"
                className={showTrash ? "on" : ""}
                onClick={() => setShowTrash(true)}
              >
                Trash ({status.trashCount})
              </button>
            </div>
            {showTrash && status.trashCount > 0 && (
              <button
                type="button"
                className="btn tiny danger"
                onClick={() => {
                  if (!window.confirm("Permanently delete all vault trash?")) return;
                  void vault.emptyTrash().then((ok) => {
                    if (ok) onToast("Vault trash emptied");
                  });
                }}
              >
                <Trash2 size={13} /> Empty trash
              </button>
            )}
          </div>

          {!showTrash && (
            <form
              className="card vault-capture"
              onSubmit={(e) => void handleCreate(e)}
            >
              <Plus size={18} className="mut" />
              <textarea
                className="vault-capture-input"
                rows={expanded ? 3 : 1}
                value={draft}
                onChange={(e) => setDraft(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && !e.shiftKey) {
                    e.preventDefault();
                    void handleCreate();
                  } else if (e.key === "Enter" && e.shiftKey) {
                    setExpanded(true);
                  }
                }}
                placeholder="Add private text, a link, a color, or #tagged item to your vault…"
              />
              <button
                type="submit"
                className="btn pri"
                disabled={busy || !draft.trim()}
              >
                Add to Vault
              </button>
            </form>
          )}

          {!showTrash && tags.length > 0 && (
            <div className="row gap-6 wrap vault-tags">
              <button
                type="button"
                className={`chip${tagFilter === null ? " on" : ""}`}
                onClick={() => setTagFilter(null)}
              >
                All
              </button>
              {tags.map(([tag, count]) => (
                <button
                  key={tag}
                  type="button"
                  className={`chip${tagFilter === tag ? " on" : ""}`}
                  onClick={() => setTagFilter(tagFilter === tag ? null : tag)}
                >
                  #{tag} <span className="side-count">{count}</span>
                </button>
              ))}
            </div>
          )}

          <div className="vault-meta-note">
            <Lock size={12} /> Vault items are encrypted at rest and excluded from
            clipboard history, search, exports, and OCR.
            {showTrash && " Trash items are permanently deleted after 30 days."}
          </div>

          {visibleItems.length === 0 ? (
            <EmptyState
              title={showTrash ? "Vault trash is empty" : "Your vault is empty"}
              body={
                showTrash
                  ? "Trashed vault items stay here for 30 days before auto-purge."
                  : "Add private text above, or use “Move to Vault” on any clip in your library or Quick Panel."
              }
            />
          ) : (
            <div className="vault-list">
              {visibleItems.map((item) => (
                <article className="card vault-card" key={item.id}>
                  <div className="vault-card-top">
                    <KindBadge clip={vaultItemToClip(item)} />
                    {item.pinned && (
                      <span className="pill" style={{ background: "#ffd93d" }}>
                        <Pin size={11} /> Pinned
                      </span>
                    )}
                    <span className="sp" />
                    <span className="mut small">
                      {timeAgo(item.updatedAt)}
                    </span>
                  </div>
                  <div className="vault-card-preview">
                    <ClipPreview clip={vaultItemToClip(item)} compact />
                  </div>
                  {item.note && (
                    <div className="card-note">
                      <span className="note-mark">
                        <Pencil size={12} color="#7a4a00" />
                      </span>{" "}
                      {item.note}
                    </div>
                  )}
                  {item.tags.length > 0 && (
                    <div className="clip-card-meta">
                      {item.tags.map((t) => (
                        <TagPill key={t} tag={t} onClick={() => setTagFilter(t)} />
                      ))}
                    </div>
                  )}
                  <div className="clip-card-actions">
                    {item.trashedAt ? (
                      <>
                        <button
                          type="button"
                          className="btn tiny pri"
                          onClick={() =>
                            void vault.restore(item.id).then((ok) => {
                              if (ok) onToast("Restored from vault trash");
                            })
                          }
                        >
                          <RotateCcw size={13} /> Restore
                        </button>
                        <span className="sp" />
                        <button
                          type="button"
                          className="btn tiny danger"
                          onClick={() => {
                            if (!window.confirm("Delete this vault item forever?")) return;
                            void vault.purge(item.id).then((ok) => {
                              if (ok) onToast("Deleted forever");
                            });
                          }}
                        >
                          <Trash2 size={13} /> Delete forever
                        </button>
                      </>
                    ) : (
                      <>
                        <button
                          type="button"
                          className="btn tiny pri"
                          onClick={() => void copyItem(item)}
                        >
                          <Copy size={13} /> Copy
                        </button>
                        <button
                          type="button"
                          className="btn tiny"
                          onClick={() => void copyItem(item, true)}
                          title="Copy as plain text"
                        >
                          <Clipboard size={13} /> Plain
                        </button>
                        <span className="sp" />
                        <button
                          type="button"
                          className={`icon-btn${item.pinned ? " on" : ""}`}
                          title={item.pinned ? "Unpin" : "Pin"}
                          onClick={() =>
                            void vault.setPinned(item.id, !item.pinned).then((ok) => {
                              if (ok) onToast(item.pinned ? "Unpinned" : "Pinned");
                            })
                          }
                        >
                          <Pin size={14} />
                        </button>
                        <button
                          type="button"
                          className="icon-btn"
                          title="Edit vault item"
                          onClick={() => openEdit(item)}
                        >
                          <Pencil size={14} />
                        </button>
                        <button
                          type="button"
                          className="icon-btn danger"
                          title="Move to vault trash"
                          onClick={() =>
                            void vault.trash(item.id).then((ok) => {
                              if (ok) onToast("Moved to vault trash");
                            })
                          }
                        >
                          <Trash2 size={14} />
                        </button>
                      </>
                    )}
                  </div>
                </article>
              ))}
            </div>
          )}
        </>
      )}

      <Sheet
        open={editing !== null}
        onClose={() => setEditing(null)}
        title="Edit vault item"
        wide
      >
        {editing && (
          <div className="form-grid">
            <label className="field-label">
              Title
              <input
                className="fld"
                value={editTitle}
                onChange={(e) => setEditTitle(e.target.value)}
                placeholder="Optional title"
              />
            </label>
            <label className="field-label">
              Content
              <textarea
                className="fld"
                rows={7}
                value={editText}
                onChange={(e) => setEditText(e.target.value)}
              />
            </label>
            <label className="field-label">
              Annotation
              <textarea
                className="fld"
                rows={3}
                value={editNote}
                onChange={(e) => setEditNote(e.target.value)}
                placeholder="Add context or a reminder…"
              />
            </label>
            <label className="field-label">
              Tags (comma or space separated)
              <input
                className="fld"
                value={editTags}
                onChange={(e) => setEditTags(e.target.value)}
              />
            </label>
            <div className="row gap-8">
              <span className="sp" />
              <button
                type="button"
                className="btn"
                onClick={() => setEditing(null)}
              >
                Cancel
              </button>
              <button
                type="button"
                className="btn pri"
                disabled={busy}
                onClick={() => void saveEdit()}
              >
                Save changes
              </button>
            </div>
          </div>
        )}
      </Sheet>

      <Sheet
        open={settingsOpen}
        onClose={() => setSettingsOpen(false)}
        title="Vault settings"
        wide
      >
        <div className="set-wrap">
          <section className="set-sec">
            <div className="set-sec-ttl">Change passphrase</div>
            <p className="mut small" style={{ marginTop: 0 }}>
              Re-wraps the vault data key with a new Argon2id-derived key. Existing
              vault items remain encrypted with the same data key.
            </p>
            <form className="form-grid" onSubmit={(e) => void handleChangePassphrase(e)}>
              <label className="field-label">
                Current passphrase
                <input
                  className="fld"
                  type="password"
                  autoComplete="current-password"
                  value={currentPass}
                  onChange={(e) => setCurrentPass(e.target.value)}
                />
              </label>
              <div className="row gap-8 wrap">
                <label className="field-label grow">
                  New passphrase
                  <input
                    className="fld"
                    type="password"
                    autoComplete="new-password"
                    value={newPass}
                    onChange={(e) => setNewPass(e.target.value)}
                  />
                </label>
                <label className="field-label grow">
                  Confirm new passphrase
                  <input
                    className="fld"
                    type="password"
                    autoComplete="new-password"
                    value={confirmNewPass}
                    onChange={(e) => setConfirmNewPass(e.target.value)}
                  />
                </label>
              </div>
              <div className="row">
                <span className="sp" />
                <button type="submit" className="btn pri" disabled={busy}>
                  Change passphrase
                </button>
              </div>
            </form>
          </section>

          <section className="set-sec vault-danger">
            <div className="set-sec-ttl">Destroy vault</div>
            <p className="mut small" style={{ marginTop: 0 }}>
              Permanently deletes the vault key material and every encrypted vault
              item. Clipboard history and saved clips are not affected.
            </p>
            <form className="row gap-8 wrap" onSubmit={(e) => void handleDestroy(e)}>
              <input
                className="fld"
                style={{ maxWidth: 260 }}
                type="password"
                autoComplete="current-password"
                value={destroyPass}
                onChange={(e) => setDestroyPass(e.target.value)}
                placeholder="Confirm passphrase"
              />
              <button
                type="submit"
                className="btn danger"
                disabled={busy || !destroyPass}
              >
                <Trash2 size={14} /> Destroy vault
              </button>
            </form>
          </section>
        </div>
      </Sheet>
    </div>
  );
}
