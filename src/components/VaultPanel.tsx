import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { getCurrentWindow } from "@tauri-apps/api/window";
import {
  ArrowLeft,
  Copy,
  KeyRound,
  Lock,
  Pin,
  Search,
  ShieldCheck,
  Unlock,
} from "lucide-react";
import type { VaultApi } from "../hooks/useVault";
import { api, hideCurrentWindow, isTauri } from "../lib/api";
import { highlightCodeToHtml } from "../lib/codeHighlight";
import {
  clipTitle,
  detectLanguage,
  effectiveKind,
  parseTableRows,
} from "../lib/detect";
import { timeAgo } from "../lib/format";
import { splitHighlight } from "../lib/search";
import { prefersPlainText } from "../lib/smartPaste";
import type { TargetApp, VaultItem } from "../lib/types";
import { vaultItemToClip } from "../lib/vault";
import { ClipPreview } from "./ClipPreview";
import { EmptyState, KindBadge } from "./ui";

function Highlighted({ text, query }: { text: string; query: string }) {
  const parts = splitHighlight(text, query);
  return (
    <>
      {parts.map((p, i) =>
        p.match ? (
          <mark key={i} className="hl">
            {p.text}
          </mark>
        ) : (
          <span key={i}>{p.text}</span>
        ),
      )}
    </>
  );
}

function VaultRow({ item, active, query, onClick, onDoubleClick }: {
  item: VaultItem;
  active: boolean;
  query: string;
  onClick: () => void;
  onDoubleClick: () => void;
}) {
  const clip = vaultItemToClip(item);
  const kind = effectiveKind(clip);
  let preview: React.ReactNode = null;
  if (item.sensitive) {
    preview = <span className="muted">•••••••••• sensitive content</span>;
  } else if (kind === "image") {
    preview = (
      <div className="row-image">
        {item.thumbData ? <img src={item.thumbData} alt="" /> : <span>Image</span>}
      </div>
    );
  } else if (kind === "color") {
    preview = (
      <div className="row-color">
        <span className="swatch-dot" style={{ background: item.text.trim() }} />
        <span className="mono">{item.text.trim()}</span>
      </div>
    );
  } else if (kind === "code") {
    const lang = detectLanguage(item.text);
    const first = (item.text.split("\n").find((l) => l.trim()) ?? "").slice(0, 100);
    preview = (
      <div className="row-preview">
        {lang && <span className="lang-pill">{lang}</span>}
        <span
          className="mono row-code-line"
          dangerouslySetInnerHTML={{
            __html: highlightCodeToHtml(first, lang, query),
          }}
        />
      </div>
    );
  } else if (kind === "table") {
    const rows = parseTableRows(item.text);
    preview = (
      <div className="row-preview">
        <span className="lang-pill" style={{ background: "#ffa94d" }}>
          table
        </span>
        <span className="mono muted">
          {Math.max(0, rows.length - 1)} rows × {rows[0]?.length ?? 0} cols
        </span>
      </div>
    );
  } else if (kind === "files") {
    const files = item.files ?? [];
    preview = (
      <div className="row-preview">
        <span className="lang-pill" style={{ background: "#c0eb75" }}>
          files
        </span>
        <span className="row-link-title">{files.length} file(s)</span>
      </div>
    );
  } else {
    const first = item.text.split("\n").find((l) => l.trim()) ?? item.text;
    preview = (
      <div className="row-preview">
        <Highlighted text={first.slice(0, 120)} query={query} />
      </div>
    );
  }

  return (
    <button
      type="button"
      className={`panel-row${active ? " active" : ""}${item.pinned ? " pinned" : ""}`}
      onClick={onClick}
      onDoubleClick={onDoubleClick}
    >
      <div className="panel-row-top">
        <KindBadge clip={clip} />
        <span className="panel-row-title">
          <Highlighted text={clipTitle(clip)} query={query} />
        </span>
        <span className="panel-row-time">{timeAgo(item.updatedAt)}</span>
      </div>
      {preview}
      <div className="panel-row-meta">
        {item.tags.slice(0, 3).map((t) => (
          <span key={t} className="meta-tag">
            #{t}
          </span>
        ))}
        <span className="sp" />
        {item.pinned && <Pin size={12} className="meta-ic" />}
        <Lock size={11} className="meta-ic" />
      </div>
    </button>
  );
}

export function VaultPanel({
  vault,
  onExit,
  onToast,
  targetApp,
}: {
  vault: VaultApi;
  onExit: () => void;
  onToast: (msg: string) => void;
  targetApp: TargetApp | null;
}) {
  const { status, items, busy, error } = vault;
  const [passphrase, setPassphrase] = useState("");
  const [query, setQuery] = useState("");
  const [selectedIndex, setSelectedIndex] = useState(0);
  const searchRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);

  const activeItems = useMemo(() => {
    const words = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
    return items.filter((item) => {
      if (item.trashedAt) return false;
      if (words.length === 0) return true;
      const hay = [
        item.title ?? "",
        item.text,
        item.note ?? "",
        item.tags.join(" "),
        item.ocrText ?? "",
      ]
        .join(" ")
        .toLowerCase();
      return words.every((w) => hay.includes(w));
    });
  }, [items, query]);

  const selected = activeItems[selectedIndex];

  useEffect(() => {
    setSelectedIndex(0);
  }, [query, status.unlocked]);

  useEffect(() => {
    setSelectedIndex((i) => Math.max(0, Math.min(i, Math.max(0, activeItems.length - 1))));
  }, [activeItems.length]);

  useEffect(() => {
    if (status.unlocked) {
      const t = window.setTimeout(() => searchRef.current?.focus(), 40);
      return () => window.clearTimeout(t);
    }
  }, [status.unlocked]);

  useEffect(() => {
    const el = listRef.current?.querySelector<HTMLElement>(".panel-row.active");
    el?.scrollIntoView({ block: "nearest" });
  }, [selectedIndex, query]);

  // Privacy: lock when the Quick Panel loses focus while in Vault mode.
  const lockVault = vault.lock;
  useEffect(() => {
    if (!isTauri()) return;
    let unlisten: (() => void) | undefined;
    let cancelled = false;
    void getCurrentWindow()
      .onFocusChanged(({ payload: focused }) => {
        if (!focused) {
          void lockVault();
        }
      })
      .then((fn) => {
        if (cancelled) fn();
        else unlisten = fn;
      });
    return () => {
      cancelled = true;
      unlisten?.();
    };
  }, [lockVault]);

  const unlock = async (ev?: FormEvent) => {
    ev?.preventDefault();
    const ok = await vault.unlock(passphrase);
    if (ok) {
      setPassphrase("");
      onToast("Vault unlocked");
    }
  };

  const pasteSelected = useCallback(
    async (opts?: { plain?: boolean; keepOpen?: boolean }) => {
      if (!selected) return;
      const keepOpen = opts?.keepOpen ?? false;
      const smartPlain = prefersPlainText(targetApp?.app);
      const plain = Boolean(opts?.plain) || smartPlain;
      const auto = keepOpen ? false : true;
      const ok = await vault.pasteItem(selected.id, plain, auto);
      if (ok) {
        onToast(
          keepOpen
            ? "Copied from vault"
            : plain
              ? "Pasted plain from vault"
              : "Pasted from vault",
        );
      } else {
        onToast("Couldn't paste from vault — unlock again if it auto-locked");
      }
    },
    [selected, targetApp?.app, vault, onToast],
  );

  const copySelected = useCallback(async () => {
    if (!selected) return;
    const ok = await vault.pasteItem(selected.id, false, false);
    if (ok) onToast("Copied from vault");
    else onToast("Couldn't copy from vault — unlock again if it auto-locked");
  }, [selected, vault, onToast]);

  useEffect(() => {
    const handler = (ev: KeyboardEvent) => {
      if (ev.key === "Escape") {
        ev.preventDefault();
        if (query) setQuery("");
        else onExit();
        return;
      }
      if (!status.unlocked) return;
      const target = ev.target as HTMLElement | null;
      const inField = Boolean(target?.closest("input, textarea"));
      const mod = ev.metaKey || ev.ctrlKey;
      if (ev.key === "ArrowDown") {
        ev.preventDefault();
        setSelectedIndex((i) => Math.min(Math.max(0, activeItems.length - 1), i + 1));
        return;
      }
      if (ev.key === "ArrowUp") {
        ev.preventDefault();
        setSelectedIndex((i) => Math.max(0, i - 1));
        return;
      }
      if (ev.key === "Enter") {
        ev.preventDefault();
        if (mod) void pasteSelected({ keepOpen: true });
        else void pasteSelected({ plain: ev.shiftKey, keepOpen: ev.altKey });
        return;
      }
      if (inField) return;
      if (mod && ev.key.toLowerCase() === "p") {
        ev.preventDefault();
        if (selected) {
          void vault.setPinned(selected.id, !selected.pinned).then((ok) => {
            if (ok) onToast(selected.pinned ? "Unpinned" : "Pinned");
          });
        }
      }
    };
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  }, [query, status.unlocked, activeItems.length, selected, pasteSelected, vault, onToast, onExit]);

  const toggleCheckbox = useCallback(
    (lineIndex: number) => {
      if (!selected) return;
      const lines = selected.text.split("\n");
      if (!lines[lineIndex]) return;
      lines[lineIndex] = lines[lineIndex].replace(/^- \[( |x|X)\]/, (_, c: string) =>
        c === " " ? "- [x]" : "- [ ]",
      );
      void vault.updateItem(selected.id, { text: lines.join("\n") });
    },
    [selected, vault],
  );

  if (!status.exists) {
    return (
      <div className="vault-panel-gate">
        <div className="vault-gate-icon">
          <ShieldCheck size={28} />
        </div>
        <h3>Encrypted Vault isn't set up</h3>
        <p className="mut small">
          Create a passphrase-protected vault in the main window to keep sensitive
          clips encrypted on this device.
        </p>
        <div className="row gap-6">
          <button type="button" className="btn" onClick={onExit}>
            Back
          </button>
          <button
            type="button"
            className="btn pri"
            onClick={() => {
              void api.openVaultInMain();
              if (isTauri()) void hideCurrentWindow();
            }}
          >
            <ShieldCheck size={14} /> Set up in Stash
          </button>
        </div>
      </div>
    );
  }

  if (!status.unlocked) {
    return (
      <form className="vault-panel-gate" onSubmit={(e) => void unlock(e)}>
        <div className="vault-gate-icon">
          <KeyRound size={26} />
        </div>
        <h3>Unlock Vault</h3>
        <p className="mut small">
          Enter your passphrase to decrypt vault items. Auto-locks after 5 min idle,
          when hidden, or on screen lock.
        </p>
        {error && <div className="vault-error">{error}</div>}
        <input
          className="fld"
          type="password"
          autoComplete="current-password"
          value={passphrase}
          onChange={(e) => setPassphrase(e.target.value)}
          placeholder="Passphrase"
          autoFocus
        />
        <div className="row gap-6">
          <button type="button" className="btn" onClick={onExit}>
            Back
          </button>
          <button type="submit" className="btn pri" disabled={busy}>
            <Unlock size={14} /> {busy ? "Unlocking…" : "Unlock"}
          </button>
        </div>
      </form>
    );
  }

  return (
    <div className="vault-panel">
      <div className="vault-panel-head">
        <span className="row gap-6">
          <Lock size={14} /> <strong>Vault</strong>
          <span className="mut small">{status.itemCount} items</span>
        </span>
        <span className="row gap-6">
          <button
            type="button"
            className="btn tiny"
            onClick={() => void vault.lock().then(() => onToast("Vault locked"))}
          >
            <Lock size={12} /> Lock
          </button>
          <button type="button" className="btn tiny" onClick={onExit}>
            <ArrowLeft size={12} /> Back
          </button>
        </span>
      </div>
      <div className="panel-search-wrap">
        <Search size={17} className="search-ic" />
        <input
          ref={searchRef}
          className="panel-search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search unlocked vault items…"
          spellCheck={false}
          autoComplete="off"
        />
      </div>
      {error && <div className="vault-error">{error}</div>}
      <div className="panel-body">
        <div className="panel-list" ref={listRef}>
          {activeItems.length === 0 ? (
            <EmptyState
              title={query ? "Nothing matches" : "Vault is empty"}
              body={
                query
                  ? "Try a different search."
                  : "Add items in the Vault view or move clips to Vault from the library."
              }
            />
          ) : (
            activeItems.map((item, i) => (
              <VaultRow
                key={item.id}
                item={item}
                active={i === selectedIndex}
                query={query}
                onClick={() => setSelectedIndex(i)}
                onDoubleClick={() => {
                  setSelectedIndex(i);
                  void pasteSelected();
                }}
              />
            ))
          )}
        </div>
        <div className="panel-preview">
          {selected ? (
            <div className="preview-inner">
              <div className="row gap-8 wrap">
                <KindBadge clip={vaultItemToClip(selected)} />
                <span className="mut small">{timeAgo(selected.updatedAt)}</span>
                <span className="sp" />
                <button
                  type="button"
                  className={`icon-btn${selected.pinned ? " on" : ""}`}
                  title={selected.pinned ? "Unpin" : "Pin"}
                  onClick={() =>
                    void vault.setPinned(selected.id, !selected.pinned).then((ok) => {
                      if (ok) onToast(selected.pinned ? "Unpinned" : "Pinned");
                    })
                  }
                >
                  <Pin size={15} />
                </button>
              </div>
              {selected.title && (
                <h2 className="preview-title">{selected.title}</h2>
              )}
              <div className="preview-content">
                <ClipPreview
                  clip={vaultItemToClip(selected)}
                  query={query}
                  onToggleCheckbox={toggleCheckbox}
                />
              </div>
              {selected.note && (
                <div className="preview-note">
                  <div className="set-sec-ttl">Annotation</div>
                  <p>{selected.note}</p>
                </div>
              )}
              {selected.tags.length > 0 && (
                <div className="preview-tags">
                  {selected.tags.map((t) => (
                    <span key={t} className="tag-pill" style={{ background: "#d0bfff" }}>
                      #{t}
                    </span>
                  ))}
                </div>
              )}
              <div className="preview-actions">
                <button
                  type="button"
                  className="btn pri"
                  onClick={() => void pasteSelected()}
                >
                  Paste
                </button>
                <button
                  type="button"
                  className="btn"
                  onClick={() => void pasteSelected({ plain: true })}
                >
                  Paste plain
                </button>
                <button type="button" className="btn" onClick={() => void copySelected()}>
                  <Copy size={15} /> Copy
                </button>
              </div>
            </div>
          ) : (
            <div className="preview-empty">
              <div className="empty-mark">
                <Lock size={28} color="#f08c00" />
              </div>
              <p className="mut">Select a vault item to preview and paste.</p>
            </div>
          )}
        </div>
      </div>
      <div className="panel-footer">
        <span>
          <kbd>↑↓</kbd> navigate
        </span>
        <span>
          <kbd>↵</kbd> paste
        </span>
        <span>
          <kbd>⇧↵</kbd> plain
        </span>
        <span>
          <kbd>Esc</kbd> back
        </span>
        <span className="sp" />
        <span className="mut">Vault · encrypted</span>
      </div>
    </div>
  );
}
