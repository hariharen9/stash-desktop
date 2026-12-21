import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { Search, X } from "lucide-react";
import {
  api,
  isTauri,
  mockGetClipboard,
  onClipboardSkipped,
  onPanelHidden,
  onPanelShown,
} from "../lib/api";
import { cleanTag, effectiveKind } from "../lib/detect";
import {
  orderTransformsForTarget,
  prefersPlainText,
} from "../lib/smartPaste";
import { expandSnippet } from "../lib/snippet";
import { runTransform, suggestedTransforms, TRANSFORMS } from "../lib/transform";
import type { Clip, TargetApp, ViewFilter } from "../lib/types";
import { useClipPage, useStashData, useStashSettings, useToast } from "../hooks/useStash";
import { useVault } from "../hooks/useVault";
import { FilterIcon } from "./icons";
import { PanelHeader } from "./panel/PanelHeader";
import { PanelPreview } from "./panel/PanelPreview";
import { ClipRow, SnippetRow } from "./panel/PanelRows";
import { PanelStackBar } from "./panel/PanelStackBar";
import { VaultPanel } from "./VaultPanel";
import { EmptyState, Kbd, Toast } from "./ui";

type PanelFilter = ViewFilter | "snippets";

const PANEL_FILTERS: Array<{ id: PanelFilter; label: string }> = [
  { id: "all", label: "All" },
  { id: "saved", label: "Saved" },
  { id: "pinned", label: "Pinned" },
  { id: "link", label: "Links" },
  { id: "image", label: "Images" },
  { id: "code", label: "Code" },
  { id: "color", label: "Colors" },
  { id: "text", label: "Text" },
  { id: "table", label: "Tables" },
  { id: "files", label: "Files" },
  { id: "snoozed", label: "Snoozed" },
  { id: "snippets", label: "Snippets" },
];

export function QuickPanel({
  embedded = false,
  onClose,
}: {
  embedded?: boolean;
  onClose?: () => void;
}) {
  const isMac =
    typeof navigator !== "undefined" &&
    /mac/i.test(navigator.platform || navigator.userAgent);
  // The panel window is created lazily on demand, so it is active on mount and
  // goes dormant only when hidden (while kept warm behind the main window).
  const [active, setActive] = useState(true);
  const { clips, snippets, loading, reload } = useStashData(active);
  const { settings } = useStashSettings();
  const { toast, showToast, dismissToast } = useToast();
  const vault = useVault(active);
  const [vaultMode, setVaultMode] = useState(false);

  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<PanelFilter>("all");
  const [selectedIndex, setSelectedIndex] = useState(0);
  const [stackIds, setStackIds] = useState<string[]>(() => {
    try {
      const raw = localStorage.getItem("stash-paste-stack");
      return raw ? (JSON.parse(raw) as string[]) : [];
    } catch {
      return [];
    }
  });
  const [tagInput, setTagInput] = useState("");
  const [transformId, setTransformId] = useState("");
  const [targetApp, setTargetApp] = useState<TargetApp | null>(null);

  const searchRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);

  const isSnippetsMode = filter === "snippets";

  const {
    items: filteredClips,
    loading: clipsLoading,
  } = useClipPage(
    {
      filter: isSnippetsMode ? "all" : filter,
      query: isSnippetsMode ? "" : query,
      sort: "recent",
    },
    150,
    active && !isSnippetsMode,
  );

  const filteredSnippets = useMemo(() => {
    const words = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
    return snippets.filter((s) => {
      if (!words.length) return true;
      const hay = `${s.title} ${s.body}`.toLowerCase();
      return words.every((w) => hay.includes(w));
    });
  }, [snippets, query]);

  const resultsCount = isSnippetsMode ? filteredSnippets.length : filteredClips.length;
  const selectedClip = !isSnippetsMode ? filteredClips[selectedIndex] : undefined;
  const selectedSnippet = isSnippetsMode ? filteredSnippets[selectedIndex] : undefined;

  useEffect(() => {
    setSelectedIndex(0);
  }, [query, filter]);

  useEffect(() => {
    setSelectedIndex((i) => Math.max(0, Math.min(i, Math.max(0, resultsCount - 1))));
  }, [resultsCount]);

  useEffect(() => {
    try {
      localStorage.setItem("stash-paste-stack", JSON.stringify(stackIds));
    } catch {
      // ignore
    }
  }, [stackIds]);

  const focusSearch = useCallback(() => {
    const el = searchRef.current;
    if (!el) return;
    el.focus();
    el.select();
  }, []);

  useEffect(() => {
    const refreshTarget = () => {
      void api
        .getTargetApp()
        .then(setTargetApp)
        .catch(() => setTargetApp(null));
    };
    refreshTarget();
    const off = onPanelShown(() => {
      setActive(true);
      if (active) void reload();
      refreshTarget();
      setVaultMode(false);
      setQuery("");
      setFilter("all");
      setSelectedIndex(0);
      focusSearch();
      window.requestAnimationFrame(focusSearch);
    });
    const offHidden = onPanelHidden(() => {
      setActive(false);
      setVaultMode(false);
      setQuery("");
    });
    return () => {
      off();
      offHidden();
    };
  }, [reload, focusSearch, active]);

  useEffect(() => {
    focusSearch();
  }, [focusSearch]);

  useEffect(() => {
    const off = onClipboardSkipped((reason) => showToast(reason));
    return () => {
      off();
    };
  }, [showToast]);

  useEffect(() => {
    const el = listRef.current?.querySelector<HTMLElement>(".panel-row.active");
    el?.scrollIntoView({ block: "nearest" });
  }, [selectedIndex, filter, query]);

  const transformsForClip = useMemo(() => {
    if (!selectedClip || selectedClip.kind === "image") return [];
    return suggestedTransforms(selectedClip.text, effectiveKind(selectedClip));
  }, [selectedClip]);

  const orderedSuggestedTransforms = useMemo(
    () => orderTransformsForTarget(transformsForClip, targetApp?.app),
    [transformsForClip, targetApp?.app],
  );

  const transformOptions = useMemo(() => {
    const suggestedIds = new Set(orderedSuggestedTransforms.map((t) => t.id));
    return [
      ...orderedSuggestedTransforms,
      ...TRANSFORMS.filter((t) => !suggestedIds.has(t.id)),
    ];
  }, [orderedSuggestedTransforms]);

  useEffect(() => {
    if (!selectedClip || selectedClip.kind === "image" || selectedClip.kind === "files") {
      setTransformId("");
      return;
    }
    setTransformId(orderedSuggestedTransforms[0]?.id ?? TRANSFORMS[0].id);
  }, [selectedClip?.id, selectedClip?.kind, targetApp?.app]);

  const transformedResult = useMemo(() => {
    if (!selectedClip || !transformId) return null;
    try {
      return runTransform(transformId, selectedClip.text);
    } catch (err) {
      return `Error: ${err instanceof Error ? err.message : "Transform failed"}`;
    }
  }, [selectedClip, transformId]);

  const updateClip = useCallback(
    async (id: string, patch: Parameters<typeof api.updateClip>[1], msg?: string) => {
      try {
        await api.updateClip(id, patch);
        if (msg) showToast(msg);
      } catch (err) {
        showToast(err instanceof Error ? err.message : "Update failed");
      }
    },
    [showToast],
  );

  const pasteClipItem = useCallback(
    async (clip: Clip, opts?: { plain?: boolean; keepOpen?: boolean }) => {
      const keepOpen = opts?.keepOpen ?? false;
      const auto = settings.autoPaste && !keepOpen;
      try {
        const smartPlain = prefersPlainText(targetApp?.app);
        const plain = Boolean(opts?.plain) || smartPlain || settings.defaultPastePlain;
        await api.pasteClip(clip.id, plain, auto);
        showToast(
          keepOpen || !isTauri()
            ? "Copied to clipboard"
            : auto
              ? plain
                ? smartPlain && !opts?.plain && !settings.defaultPastePlain
                  ? `Pasted plain (smart for ${targetApp?.app})`
                  : "Pasted as plain text"
                : "Pasted"
              : "Copied — press Ctrl/Cmd+V",
        );
        if (keepOpen && settings.panelCloseOnCopy) {
          if (isTauri()) void api.hidePanel();
          else onClose?.();
        }
      } catch (err) {
        showToast(err instanceof Error ? err.message : "Couldn't paste");
      }
    },
    [settings.autoPaste, settings.defaultPastePlain, settings.panelCloseOnCopy, targetApp?.app, showToast, onClose],
  );

  const handlePasteSelected = useCallback(
    async (opts?: { plain?: boolean; keepOpen?: boolean }) => {
      const keepOpen = opts?.keepOpen ?? false;
      const auto = settings.autoPaste && !keepOpen;
      if (selectedSnippet) {
        try {
          const expanded = expandSnippet(selectedSnippet.body, {
            clipboard: mockGetClipboard(),
          });
          await api.pasteText(expanded, auto);
          showToast(keepOpen || !isTauri() ? "Copied snippet" : "Pasted snippet");
          if (isTauri() && auto) setQuery("");
        } catch (err) {
          showToast(err instanceof Error ? err.message : "Couldn't paste");
        }
        return;
      }
      if (selectedClip) await pasteClipItem(selectedClip, opts);
    },
    [selectedClip, selectedSnippet, settings.autoPaste, showToast, pasteClipItem],
  );

  const handleSelectRow = useCallback((index: number) => {
    setSelectedIndex(index);
  }, []);

  const handlePasteClipAt = useCallback(
    (index: number) => {
      setSelectedIndex(index);
      const clip = filteredClips[index];
      if (clip) void pasteClipItem(clip);
    },
    [filteredClips, pasteClipItem],
  );

  const handlePasteSnippetAt = useCallback(
    (index: number) => {
      setSelectedIndex(index);
      const snippet = filteredSnippets[index];
      if (!snippet) return;
      const expanded = expandSnippet(snippet.body, { clipboard: mockGetClipboard() });
      const auto = settings.autoPaste;
      void api
        .pasteText(expanded, auto)
        .then(() => {
          showToast(
            isTauri() ? (auto ? "Pasted snippet" : "Copied snippet") : "Copied snippet",
          );
          if (isTauri() && auto) setQuery("");
        })
        .catch((err) => showToast(err instanceof Error ? err.message : "Couldn't paste"));
    },
    [filteredSnippets, settings.autoPaste, showToast],
  );

  const handleCopySelected = useCallback(async () => {
    try {
      if (selectedSnippet) {
        const expanded = expandSnippet(selectedSnippet.body, {
          clipboard: mockGetClipboard(),
        });
        await api.pasteText(expanded, false);
        showToast("Copied snippet");
        return;
      }
      if (!selectedClip) return;
      await api.pasteClip(selectedClip.id, false, false);
      showToast("Copied to clipboard");
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Copy failed");
    }
  }, [selectedClip, selectedSnippet, showToast]);

  const handleTrashSelected = useCallback(async () => {
    if (!selectedClip) return;
    const id = selectedClip.id;
    try {
      await api.trashClip(id);
      showToast("Moved to trash", "Undo", () => {
        void api.restoreClip(id);
      });
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Trash failed");
    }
  }, [selectedClip, showToast]);

  const addToStack = useCallback(() => {
    if (!selectedClip) return;
    setStackIds((prev) =>
      prev.includes(selectedClip.id) ? prev : [...prev, selectedClip.id],
    );
    showToast("Queued in paste stack");
  }, [selectedClip, showToast]);

  const stackClips = useMemo(
    () =>
      stackIds
        .map((id) => clips.find((c) => c.id === id))
        .filter((c): c is Clip => Boolean(c)),
    [stackIds, clips],
  );

  const pasteStackAll = useCallback(async () => {
    const text = stackClips
      .filter((c) => c.kind !== "image")
      .map((c) => c.text)
      .filter(Boolean)
      .join("\n");
    if (!text) {
      showToast("Paste stack has no text clips");
      return;
    }
    try {
      await api.pasteText(text, settings.autoPaste);
      showToast(
        `Pasted ${stackClips.length} queued clip${stackClips.length === 1 ? "" : "s"}`,
      );
      setStackIds([]);
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Paste failed");
    }
  }, [stackClips, settings.autoPaste, showToast]);

  const addTag = useCallback(async () => {
    if (!selectedClip) return;
    const tag = cleanTag(tagInput);
    if (!tag) return;
    if (selectedClip.tags.includes(tag)) {
      setTagInput("");
      return;
    }
    setTagInput("");
    await updateClip(
      selectedClip.id,
      { tags: [...selectedClip.tags, tag] },
      `Tagged #${tag}`,
    );
  }, [selectedClip, tagInput, updateClip]);

  const removeTag = useCallback(
    async (tag: string) => {
      if (!selectedClip) return;
      await updateClip(selectedClip.id, {
        tags: selectedClip.tags.filter((t) => t !== tag),
      });
    },
    [selectedClip, updateClip],
  );

  const toggleCheckbox = useCallback(
    (lineIndex: number) => {
      if (!selectedClip) return;
      const lines = selectedClip.text.split("\n");
      if (!lines[lineIndex]) return;
      lines[lineIndex] = lines[lineIndex].replace(/^- \[( |x|X)\]/, (_, c: string) =>
        c === " " ? "- [x]" : "- [ ]",
      );
      void updateClip(selectedClip.id, { text: lines.join("\n") });
    },
    [selectedClip, updateClip],
  );

  const pasteTransformed = useCallback(async () => {
    if (!transformedResult || transformedResult.startsWith("Error: ")) return;
    try {
      await api.pasteText(transformedResult, settings.autoPaste);
      showToast("Pasted transformed text");
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Paste failed");
    }
  }, [transformedResult, settings.autoPaste, showToast]);

  const copyTransformed = useCallback(async () => {
    if (!transformedResult || transformedResult.startsWith("Error: ")) return;
    await api.copyText(transformedResult);
    showToast("Copied transformed text");
  }, [transformedResult, showToast]);

  const moveClipToVault = useCallback(
    (clip: Clip) => {
      void api
        .vaultMoveClip(clip.id)
        .then(() => showToast("Moved to Vault"))
        .catch((err) =>
          showToast(
            err instanceof Error
              ? err.message
              : "Unlock or set up the Vault first",
          ),
        );
    },
    [showToast],
  );

  const closePanel = useCallback(() => {
    setActive(false);
    if (embedded) {
      onClose?.();
      return;
    }
    if (isTauri()) void api.hidePanel();
    else onClose?.();
  }, [embedded, onClose]);

  useEffect(() => {
    const handler = (ev: KeyboardEvent) => {
      if (vaultMode) return;
      const target = ev.target as HTMLElement | null;
      const inField = Boolean(target?.closest("input, textarea, select"));
      const mod = ev.metaKey || ev.ctrlKey;

      if (ev.key === "Escape") {
        ev.preventDefault();
        if (query) {
          setQuery("");
          focusSearch();
        } else if (stackIds.length > 0) {
          setStackIds([]);
        } else {
          closePanel();
        }
        return;
      }

      if (ev.key === "ArrowDown") {
        ev.preventDefault();
        setSelectedIndex((i) => Math.min(Math.max(0, resultsCount - 1), i + 1));
        return;
      }
      if (ev.key === "ArrowUp") {
        ev.preventDefault();
        setSelectedIndex((i) => Math.max(0, i - 1));
        return;
      }
      if (ev.key === "Enter") {
        ev.preventDefault();
        if (mod) {
          void handlePasteSelected({ keepOpen: true });
        } else {
          void handlePasteSelected({ plain: ev.shiftKey, keepOpen: ev.altKey });
        }
        return;
      }
      if (ev.key === "Tab") {
        ev.preventDefault();
        addToStack();
        return;
      }

      if (mod && /^[1-9]$/.test(ev.key)) {
        const slot = Number(ev.key) - 1;
        if (slot < resultsCount) {
          ev.preventDefault();
          if (filter === "snippets") void handlePasteSnippetAt(slot);
          else void handlePasteClipAt(slot);
        }
        return;
      }
      if (mod && ev.key.toLowerCase() === "s") {
        ev.preventDefault();
        if (selectedClip) {
          void updateClip(
            selectedClip.id,
            { saved: !selectedClip.saved },
            selectedClip.saved ? "Removed from Saved" : "Saved to library",
          );
        }
        return;
      }
      if (mod && ev.key.toLowerCase() === "p") {
        ev.preventDefault();
        if (selectedClip) {
          void updateClip(
            selectedClip.id,
            { pinned: !selectedClip.pinned },
            selectedClip.pinned ? "Unpinned" : "Pinned",
          );
        }
        return;
      }

      if (inField) return;

      if (ev.key === "Delete" || ev.key === "Backspace") {
        ev.preventDefault();
        void handleTrashSelected();
        return;
      }
      if (ev.key.toLowerCase() === "p" && !mod) {
        if (selectedClip) {
          void updateClip(
            selectedClip.id,
            { pinned: !selectedClip.pinned },
            selectedClip.pinned ? "Unpinned" : "Pinned",
          );
        }
      }
      if (ev.key.toLowerCase() === "s" && !mod) {
        if (selectedClip) {
          void updateClip(
            selectedClip.id,
            { saved: !selectedClip.saved },
            selectedClip.saved ? "Removed from Saved" : "Saved to library",
          );
        }
      }
    };
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  }, [
    query,
    stackIds.length,
    resultsCount,
    selectedClip,
    filter,
    handlePasteClipAt,
    handlePasteSnippetAt,
    handlePasteSelected,
    handleTrashSelected,
    addToStack,
    closePanel,
    focusSearch,
    updateClip,
    vaultMode,
  ]);

  return (
    <div className={`panel-shell${embedded ? " embedded" : ""}`}>
      <PanelHeader
        hotkey={settings.hotkey}
        targetApp={targetApp}
        vaultMode={vaultMode}
        embedded={embedded}
        onToggleVault={() => setVaultMode((v) => !v)}
        onClose={closePanel}
      />

      {vaultMode ? (
        <VaultPanel
          vault={vault}
          onExit={() => setVaultMode(false)}
          onToast={showToast}
          targetApp={targetApp}
        />
      ) : (
        <>
          <div className="panel-search-wrap">
            <Search size={18} className="search-ic" />
            <input
              ref={searchRef}
              className="panel-search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search everything you've copied…"
              spellCheck={false}
              autoComplete="off"
            />
            {query && (
              <button
                type="button"
                className="icon-btn tiny"
                onClick={() => {
                  setQuery("");
                  focusSearch();
                }}
                aria-label="Clear search"
              >
                <X size={14} />
              </button>
            )}
          </div>

          <div className="panel-chips">
            {PANEL_FILTERS.map((f) => (
              <button
                key={f.id}
                type="button"
                className={`chip${filter === f.id ? " on" : ""}`}
                onClick={() => setFilter(f.id)}
              >
                <FilterIcon id={f.id} size={13} />
                {f.label}
              </button>
            ))}
          </div>

          <div className="panel-body">
            <div className="panel-list" ref={listRef}>
              {loading || (!isSnippetsMode && clipsLoading) ? (
                <div className="panel-loading">
                  <div className="skel" />
                  <div className="skel" />
                  <div className="skel" />
                </div>
              ) : resultsCount === 0 ? (
                isSnippetsMode ? (
                  <EmptyState
                    title="No snippets yet"
                    body="Create reusable snippets with placeholders in Stash."
                  />
                ) : (
                  <EmptyState
                    title={query ? "Nothing matches" : "Nothing here yet"}
                    body={
                      query
                        ? "Try a different word, or clear the filters."
                        : "Copy something — Stash captures it automatically."
                    }
                  />
                )
              ) : isSnippetsMode ? (
                filteredSnippets.map((s, i) => (
                  <SnippetRow
                    key={s.id}
                    snippet={s}
                    active={i === selectedIndex}
                    query={query}
                    index={i}
                    onSelect={handleSelectRow}
                    onPaste={handlePasteSnippetAt}
                  />
                ))
              ) : (
                filteredClips.map((clip, i) => (
                  <ClipRow
                    key={clip.id}
                    clip={clip}
                    active={i === selectedIndex}
                    query={query}
                    index={i}
                    onSelect={handleSelectRow}
                    onPaste={handlePasteClipAt}
                  />
                ))
              )}
            </div>

            <PanelPreview
              selectedSnippet={selectedSnippet}
              selectedClip={selectedClip}
              query={query}
              targetApp={targetApp}
              tagInput={tagInput}
              transformId={transformId}
              transformOptions={transformOptions}
              transformedResult={transformedResult}
              onTagInputChange={setTagInput}
              onAddTag={() => void addTag()}
              onRemoveTag={(t) => void removeTag(t)}
              onTransformChange={setTransformId}
              onCopyTransformed={() => void copyTransformed()}
              onPasteTransformed={() => void pasteTransformed()}
              onToggleCheckbox={toggleCheckbox}
              onUpdateClip={(id, patch, msg) => void updateClip(id, patch, msg)}
              onPasteSelected={(opts) => void handlePasteSelected(opts)}
              onCopySelected={() => void handleCopySelected()}
              onAddToStack={addToStack}
              onMoveToVault={moveClipToVault}
              onTrashSelected={() => void handleTrashSelected()}
            />
          </div>

          <PanelStackBar
            stackClips={stackClips}
            onRemove={(id) => setStackIds((prev) => prev.filter((x) => x !== id))}
            onClear={() => setStackIds([])}
            onPasteAll={() => void pasteStackAll()}
          />

          <div className="panel-footer">
            <span>
              <Kbd>↑↓</Kbd> nav
            </span>
            <span>
              <Kbd>↵</Kbd> paste
            </span>
            <span>
              <Kbd>⇧↵</Kbd> plain
            </span>
            <span>
              <Kbd>Tab</Kbd> queue
            </span>
            <span>
              <Kbd>{isMac ? "⌘" : "Ctrl+"}1–9</Kbd> slot
            </span>
            <span>
              <Kbd>{isMac ? "⌘" : "Ctrl+"}S</Kbd> save
            </span>
            <span>
              <Kbd>{isMac ? "⌘" : "Ctrl+"}P</Kbd> pin
            </span>
            <span>
              <Kbd>Esc</Kbd> close
            </span>
            <span className="sp" />
            <span className="mut">Stash Desktop</span>
          </div>
        </>
      )}

      <Toast toast={toast} onDismiss={dismissToast} />
    </div>
  );
}
