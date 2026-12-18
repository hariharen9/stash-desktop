import {
  memo,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
} from "react";
import {
  ArrowRight,
  ArrowUpRight,
  Clipboard,
  Command,
  Copy,
  CornerDownLeft,
  Layers,
  Library,
  Lock,
  Monitor,
  Pin,
  Scissors,
  Search,
  Settings,
  Sparkles,
  Star,
  Trash2,
  X,
} from "lucide-react";
import {
  api,
  hideCurrentWindow,
  isTauri,
  mockGetClipboard,
  onClipboardSkipped,
  onPanelHidden,
  onPanelShown,
  onSnipSaved,
  openUrl,
  startWindowDrag,
} from "../lib/api";
import {
  cleanTag,
  clipTitle,
  detectLanguage,
  detectLinkInfo,
  effectiveKind,
  fallbackTitleFromUrl,
  normalizeUrl,
  parseTableRows,
} from "../lib/detect";
import { formatDateTime, formatHotkey, timeAgo } from "../lib/format";
import { filterClips, splitHighlight } from "../lib/search";
import {
  orderTransformsForTarget,
  prefersPlainText,
  smartPasteLabel,
  targetAppLabel,
} from "../lib/smartPaste";
import { expandSnippet, snippetPreview } from "../lib/snippet";
import { runTransform, suggestedTransforms, TRANSFORMS } from "../lib/transform";
import type { Clip, Snippet, TargetApp, ViewFilter } from "../lib/types";
import { useStashData, useStashSettings, useToast } from "../hooks/useStash";
import { useVault } from "../hooks/useVault";
import { highlightCodeToHtml } from "../lib/codeHighlight";
import { ClipPreview } from "./ClipPreview";
import { FilterIcon } from "./icons";
import { LazyClipImage } from "./LazyClipImage";
import { VaultPanel } from "./VaultPanel";
import { EmptyState, KindBadge, Kbd, TagPill, Toast } from "./ui";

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

function ClipRowPreview({
  clip,
  query,
}: {
  clip: Clip;
  query: string;
}) {
  const kind = effectiveKind(clip);
  if (clip.sensitive) {
    return <div className="row-preview muted">•••••••••• sensitive content</div>;
  }
  if (kind === "image") {
    return (
      <div className="row-image">
        <LazyClipImage clipId={clip.id} thumbData={clip.thumbData} />
      </div>
    );
  }
  if (kind === "color") {
    return (
      <div className="row-color">
        <span
          className="swatch-dot"
          style={{ background: clip.text.trim() }}
        />
        <span className="mono">{clip.text.trim()}</span>
      </div>
    );
  }
  if (kind === "link") {
    const url = normalizeUrl(clip.text.trim());
    const info = detectLinkInfo(url);
    return (
      <div className="row-preview">
        <span className="row-link-kind" style={{ background: info.color }}>
          {info.label}
        </span>
        <span className="mono muted">
          <Highlighted text={info.host} query={query} />
        </span>
        <span className="row-link-title">
          <Highlighted
            text={clip.title || fallbackTitleFromUrl(url)}
            query={query}
          />
        </span>
      </div>
    );
  }
  if (kind === "code") {
    const firstLine = (clip.text.split("\n").find((l) => l.trim()) ?? "").slice(0, 110);
    const lang = detectLanguage(clip.text);
    return (
      <div className="row-preview">
        {lang && <span className="lang-pill">{lang}</span>}
        <span
          className="mono row-code-line"
          dangerouslySetInnerHTML={{
            __html: highlightCodeToHtml(firstLine, lang, query),
          }}
        />
      </div>
    );
  }
  if (kind === "table") {
    const rows = parseTableRows(clip.text);
    const cols = rows[0]?.length ?? 0;
    return (
      <div className="row-preview">
        <span className="lang-pill" style={{ background: "#ffa94d" }}>
          table
        </span>
        <span className="mono muted">
          {Math.max(0, rows.length - 1)} rows × {cols} cols
        </span>
        <span className="row-link-title">
          <Highlighted text={rows[0]?.join(" | ") ?? ""} query={query} />
        </span>
      </div>
    );
  }
  if (kind === "files") {
    const files = clip.files ?? [];
    const first = files[0]?.split(/[\\/]/).pop() ?? "files";
    return (
      <div className="row-preview">
        <span className="lang-pill" style={{ background: "#c0eb75" }}>
          files
        </span>
        <span className="row-link-title">
          <Highlighted text={first} query={query} />
        </span>
        {files.length > 1 && <span className="muted">+{files.length - 1} more</span>}
      </div>
    );
  }
  const lines = clip.text.split("\n").filter((l) => l.trim());
  const preview = lines.slice(0, 2).join(" · ").slice(0, 140);
  return (
    <div className="row-preview">
      <Highlighted text={preview || "Empty text"} query={query} />
    </div>
  );
}

const ClipRow = memo(function ClipRow({
  clip,
  active,
  query,
  index,
  onSelect,
  onPaste,
}: {
  clip: Clip;
  active: boolean;
  query: string;
  index: number;
  onSelect: (index: number) => void;
  onPaste: (index: number) => void;
}) {
  return (
    <button
      type="button"
      className={`panel-row${active ? " active" : ""}${clip.pinned ? " pinned" : ""}`}
      onClick={() => onSelect(index)}
      onDoubleClick={() => onPaste(index)}
    >
      <div className="panel-row-top">
        <KindBadge clip={clip} />
        <span className="panel-row-title">
          <Highlighted text={clipTitle(clip)} query={query} />
        </span>
        <span className="panel-row-time">{timeAgo(clip.lastUsedAt)}</span>
      </div>
      <ClipRowPreview clip={clip} query={query} />
      <div className="panel-row-meta">
        {clip.sourceApp && (
          <span className="meta-chip" title={clip.sourceWindow ?? undefined}>
            <Monitor size={11} color="#1c7ed6" /> {clip.sourceApp}
          </span>
        )}
        {clip.tags.slice(0, 3).map((t) => (
          <span key={t} className="meta-tag">
            #{t}
          </span>
        ))}
        {clip.tags.length > 3 && <span className="muted">+{clip.tags.length - 3}</span>}
        <span className="sp" />
        {clip.pinned && <Pin size={12} className="meta-ic" />}
        {clip.saved && <Star size={12} className="meta-ic" />}
        {clip.useCount > 1 && <span className="muted mono">×{clip.useCount}</span>}
      </div>
    </button>
  );
});

const SnippetRow = memo(function SnippetRow({
  snippet,
  active,
  query,
  index,
  onSelect,
  onPaste,
}: {
  snippet: Snippet;
  active: boolean;
  query: string;
  index: number;
  onSelect: (index: number) => void;
  onPaste: (index: number) => void;
}) {
  return (
    <button
      type="button"
      className={`panel-row${active ? " active" : ""}`}
      onClick={() => onSelect(index)}
      onDoubleClick={() => onPaste(index)}
    >
      <div className="panel-row-top">
        <span className="kind-badge" style={{ background: "#ffd93d" }}>
          <Sparkles size={11} color="#7a4a00" /> snippet
        </span>
        <span className="panel-row-title">
          <Highlighted text={snippet.title} query={query} />
        </span>
        <span className="panel-row-time">{timeAgo(snippet.updatedAt)}</span>
      </div>
      <div className="row-preview">
        <Highlighted text={snippetPreview(snippet.body)} query={query} />
      </div>
    </button>
  );
});

export function QuickPanel({
  embedded = false,
  onClose,
}: {
  embedded?: boolean;
  onClose?: () => void;
}) {
  // In Tauri the panel starts hidden; stay dormant (no data loads/subscriptions)
  // until it is actually shown so background RAM stays minimal.
  const [active, setActive] = useState(() => !isTauri());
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

  const filteredClips = useMemo(
    () =>
      filterClips(clips, {
        filter: isSnippetsMode ? "all" : filter,
        query: isSnippetsMode ? "" : query,
        sort: "recent",
      }),
    [clips, filter, query, isSnippetsMode],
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
    const offSnip = onSnipSaved(() => showToast("Snip saved to clipboard & library"));
    return () => {
      off();
      offSnip();
    };
  }, [showToast]);

  useEffect(() => {
    const el = listRef.current?.querySelector<HTMLElement>(".panel-row.active");
    el?.scrollIntoView({ block: "nearest" });
  }, [selectedIndex, filter, query]);

  // Transform selection
  const transformsForClip = useMemo(() => {
    if (!selectedClip || selectedClip.kind === "image") return [];
    return suggestedTransforms(selectedClip.text, effectiveKind(selectedClip));
  }, [selectedClip]);

  const orderedSuggestedTransforms = useMemo(
    () => orderTransformsForTarget(transformsForClip, targetApp?.app),
    [transformsForClip, targetApp?.app],
  );

  const transformOptions = useMemo(() => {
    const suggested = orderedSuggestedTransforms;
    const suggestedIds = new Set(suggested.map((t) => t.id));
    return [
      ...suggested,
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
        const plain = Boolean(opts?.plain) || smartPlain;
        await api.pasteClip(clip.id, plain, auto);
        showToast(
          keepOpen || !isTauri()
            ? "Copied to clipboard"
            : auto
              ? plain
                ? smartPlain && !opts?.plain
                  ? `Pasted plain (smart for ${targetApp?.app})`
                  : "Pasted as plain text"
                : "Pasted"
              : "Copied — press Ctrl/Cmd+V",
        );
      } catch (err) {
        showToast(err instanceof Error ? err.message : "Couldn't paste");
      }
    },
    [settings.autoPaste, targetApp?.app, showToast],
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
          showToast(isTauri() ? (auto ? "Pasted snippet" : "Copied snippet") : "Copied snippet");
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
    setStackIds((prev) => (prev.includes(selectedClip.id) ? prev : [...prev, selectedClip.id]));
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
      showToast(`Pasted ${stackClips.length} queued clip${stackClips.length === 1 ? "" : "s"}`);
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
    await updateClip(selectedClip.id, { tags: [...selectedClip.tags, tag] }, `Tagged #${tag}`);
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

  const closePanel = useCallback(() => {
    setActive(false);
    if (embedded) {
      onClose?.();
      return;
    }
    if (isTauri()) void hideCurrentWindow();
    else onClose?.();
  }, [embedded, onClose]);

  // Keyboard handling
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
    handlePasteSelected,
    handleTrashSelected,
    addToStack,
    closePanel,
    focusSearch,
    updateClip,
    vaultMode,
  ]);

  const handleSearchKeyDown = (ev: ReactKeyboardEvent<HTMLInputElement>) => {
    if (ev.key === "Enter" && ev.metaKey) {
      // handled globally too
    }
  };

  const panelHeader = (
    <div
      className="panel-drag"
      data-tauri-drag-region
      onMouseDown={(e) => {
        if ((e.target as HTMLElement).closest("button, input")) return;
        void startWindowDrag();
      }}
    >
      <div className="row gap-8">
        <span className="logo small">Stash</span>
        <span className="panel-sub">Quick Panel</span>
        {targetApp?.app && (
          <span className="target-chip" title={targetAppLabel(targetApp) ?? undefined}>
            <ArrowRight size={11} /> {targetApp.app}
          </span>
        )}
      </div>
      <div className="row gap-6">
        <span className="hotkey-hint">
          <Kbd>{formatHotkey(settings.hotkey)}</Kbd>
        </span>
        <button
          type="button"
          className={`icon-btn${vaultMode ? " on" : ""}`}
          title="Encrypted Vault"
          onClick={() => setVaultMode((v) => !v)}
        >
          <Lock size={15} />
        </button>
        <button
          type="button"
          className="icon-btn"
          title="Snip & Stash (Ctrl/⌘ + Shift + Alt + S)"
          onClick={() =>
            void api.startSnip().catch((err) => {
              showToast(err instanceof Error ? err.message : "Couldn't start snip");
            })
          }
        >
          <Scissors size={15} />
        </button>
        {!embedded && (
          <button
            type="button"
            className="icon-btn"
            title="Open Stash"
            onClick={() => {
              void api.showMain();
              if (isTauri()) void hideCurrentWindow();
            }}
          >
            <Library size={16} />
          </button>
        )}
        <button
          type="button"
          className="icon-btn"
          title="Close"
          onClick={closePanel}
        >
          <X size={17} />
        </button>
      </div>
    </div>
  );

  return (
    <div className={`panel-shell${embedded ? " embedded" : ""}`}>
      {panelHeader}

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
          onKeyDown={handleSearchKeyDown}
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
          {loading ? (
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

        <div className="panel-preview">
          {selectedSnippet ? (
            <div className="preview-inner">
              <div className="row gap-8">
                <span className="kind-badge" style={{ background: "#ffd93d" }}>
                  <Sparkles size={11} color="#7a4a00" /> snippet
                </span>
                <span className="mut small">updated {timeAgo(selectedSnippet.updatedAt)}</span>
              </div>
              <h2 className="preview-title">{selectedSnippet.title}</h2>
              <div className="snippet-expanded">
                <div className="set-sec-ttl">Expanded preview</div>
                <pre>{expandSnippet(selectedSnippet.body, { clipboard: mockGetClipboard() })}</pre>
              </div>
              <div className="preview-actions">
                <button
                  type="button"
                  className="btn pri"
                  onClick={() => void handlePasteSelected()}
                >
                  <CornerDownLeft size={15} /> Paste snippet
                </button>
                <button type="button" className="btn" onClick={() => void handleCopySelected()}>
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
                  {formatDateTime(selectedClip.lastUsedAt)} · used {selectedClip.useCount}×
                </span>
                <span className="sp" />
                <button
                  type="button"
                  className={`icon-btn${selectedClip.pinned ? " on" : ""}`}
                  title={selectedClip.pinned ? "Unpin" : "Pin"}
                  onClick={() =>
                    void updateClip(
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
                    void updateClip(
                      selectedClip.id,
                      { saved: !selectedClip.saved },
                      selectedClip.saved ? "Removed from Saved" : "Saved to library",
                    )
                  }
                >
                  <Star size={15} />
                </button>
              </div>

              {targetApp?.app && (
                <div className="smart-paste-banner">
                  {smartPasteLabel(targetApp) ?? `Pasting into ${targetApp.app}`}
                  {prefersPlainText(targetApp.app) && (
                    <span className="smart-badge">plain-first</span>
                  )}
                </div>
              )}

              {selectedClip.title && selectedClip.kind !== "link" && (
                <h2 className="preview-title">{selectedClip.title}</h2>
              )}

              <div className="preview-content">
                <ClipPreview
                  clip={selectedClip}
                  query={query}
                  onToggleCheckbox={toggleCheckbox}
                />
              </div>

              {selectedClip.note && (
                <div className="preview-note">
                  <div className="set-sec-ttl">Annotation</div>
                  <p>{selectedClip.note}</p>
                </div>
              )}

              <div className="preview-tags">
                {selectedClip.tags.map((t) => (
                  <TagPill key={t} tag={t} onRemove={() => void removeTag(t)} />
                ))}
                <input
                  className="tag-input"
                  placeholder="+ tag"
                  value={tagInput}
                  onChange={(e) => setTagInput(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      e.preventDefault();
                      void addTag();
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
                  <div className="row gap-6 wrap">
                    <Sparkles size={14} />
                    <span className="set-sec-ttl">Paste as</span>
                    <select
                      className="mini-select"
                      value={transformId}
                      onChange={(e) => setTransformId(e.target.value)}
                    >
                      {transformOptions.map((t) => (
                        <option key={t.id} value={t.id}>
                          {t.group} · {t.label}
                        </option>
                      ))}
                    </select>
                    <span className="sp" />
                    <button
                      type="button"
                      className="btn tiny"
                      onClick={() => void copyTransformed()}
                    >
                      <Copy size={12} /> Copy
                    </button>
                    <button
                      type="button"
                      className="btn tiny pri"
                      onClick={() => void pasteTransformed()}
                    >
                      <CornerDownLeft size={12} /> Paste
                    </button>
                  </div>
                  {transformedResult !== null && (
                    <pre className="transform-preview">
                      {transformedResult.startsWith("Error: ")
                        ? transformedResult
                        : transformedResult.slice(0, 600)}
                    </pre>
                  )}
                </div>
              )}

              <div className="preview-actions">
                <button
                  type="button"
                  className="btn pri"
                  onClick={() => void handlePasteSelected()}
                >
                  <CornerDownLeft size={15} /> Paste
                </button>
                <button
                  type="button"
                  className="btn"
                  onClick={() => void handlePasteSelected({ plain: true })}
                  title="Paste as plain text"
                >
                  Paste plain
                </button>
                <button type="button" className="btn" onClick={() => void handleCopySelected()}>
                  <Copy size={15} /> Copy
                </button>
                {effectiveKind(selectedClip) === "link" && (
                  <button
                    type="button"
                    className="btn"
                    onClick={() => void openUrl(selectedClip.text.trim())}
                  >
                    <ArrowUpRight size={15} /> Open
                  </button>
                )}
                <span className="sp" />
                <button
                  type="button"
                  className="btn"
                  title="Add to paste stack"
                  onClick={addToStack}
                >
                  <Layers size={15} />
                </button>
                <button
                  type="button"
                  className="btn"
                  title="Move to Vault (encrypted)"
                  onClick={() => {
                    const target = selectedClip;
                    void api
                      .vaultMoveClip(target.id)
                      .then(() => showToast("Moved to Vault"))
                      .catch((err) =>
                        showToast(
                          err instanceof Error
                            ? err.message
                            : "Unlock or set up the Vault first",
                        ),
                      );
                  }}
                >
                  <Lock size={15} />
                </button>
                <button
                  type="button"
                  className="btn danger"
                  title="Move to trash"
                  onClick={() => void handleTrashSelected()}
                >
                  <Trash2 size={15} />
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
      </div>

      {stackClips.length > 0 && (
        <div className="stack-bar">
          <div className="row gap-6 wrap">
            <Layers size={14} />
            <strong className="small">Paste stack ({stackClips.length})</strong>
            {stackClips.map((c) => (
              <span key={c.id} className="stack-chip">
                {clipTitle(c).slice(0, 24)}
                <button
                  type="button"
                  onClick={() => setStackIds((prev) => prev.filter((id) => id !== c.id))}
                  aria-label="Remove from stack"
                >
                  <X size={11} />
                </button>
              </span>
            ))}
          </div>
          <div className="row gap-6">
            <button
              type="button"
              className="btn tiny"
              onClick={() => setStackIds([])}
            >
              Clear
            </button>
            <button
              type="button"
              className="btn tiny pri"
              onClick={() => void pasteStackAll()}
            >
              <Clipboard size={12} /> Paste all
            </button>
          </div>
        </div>
      )}

      <div className="panel-footer">
        <span>
          <Kbd>↑↓</Kbd> navigate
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
          <Kbd>⌘S</Kbd> save
        </span>
        <span>
          <Kbd>⌘P</Kbd> pin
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
