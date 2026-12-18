import {
  memo,
  useCallback,
  useEffect,
  useMemo,
  useState,
  type FormEvent,
  type MouseEvent,
} from "react";
import {
  AlarmClock,
  ArrowUpDown,
  ArrowUpRight,
  Copy,
  FolderKanban,
  HelpCircle,
  LayoutGrid,
  Lock,
  Monitor,
  Pencil,
  Pin,
  Plus,
  RotateCcw,
  Scissors,
  Search,
  Settings,
  Sparkles,
  Star,
  SunMoon,
  Table2,
  Trash2,
  X,
  Zap,
} from "lucide-react";
import {
  api,
  isTauri,
  openUrl,
  onClipboardSkipped,
  onOpenVault,
  onPanelShown,
  onSnipSaved,
} from "../lib/api";
import {
  cleanTag,
  detectKindFromText,
  effectiveKind,
  extractInlineTags,
  isUrl,
  normalizeUrl,
} from "../lib/detect";
import { dayLabel, formatHotkey, timeAgo } from "../lib/format";
import {
  collectSources,
  collectTags,
  countForFilter,
  filterClips,
  type SortMode,
} from "../lib/search";
import {
  FILTER_LIST,
  STATUS_LIST,
  type Clip,
  type ClipPatch,
  type ViewFilter,
  type Workspace,
} from "../lib/types";
import { useStashData, useStashSettings, useToast } from "../hooks/useStash";
import { useVault } from "../hooks/useVault";
import { ClipPreview } from "./ClipPreview";
import { DetailSheet } from "./DetailSheet";
import { HelpSheet } from "./HelpSheet";
import { FilterIcon, StatusIcon } from "./icons";
import { ImportExportSheet } from "./ImportExportSheet";
import { QuickPanel } from "./QuickPanel";
import { SettingsSheet } from "./SettingsSheet";
import { SnippetsView } from "./SnippetsView";
import { VaultView } from "./VaultView";
import { EmptyState, Kbd, KindBadge, Sheet, TagPill, Toast } from "./ui";

type SpecialView = "snippets" | "vault" | null;

interface ConfirmState {
  title: string;
  message: string;
  confirmLabel: string;
  onConfirm: () => void;
}

function groupClips(
  clips: Clip[],
  sort: SortMode,
): Array<{ label: string; items: Clip[] }> {
  const map = new Map<string, Clip[]>();
  for (const clip of clips) {
    const key = clip.pinned
      ? "Pinned"
      : sort === "az"
        ? "A to Z"
        : dayLabel(clip.lastUsedAt);
    const list = map.get(key);
    if (list) list.push(clip);
    else map.set(key, [clip]);
  }
  return [...map.entries()].map(([label, items]) => ({ label, items }));
}

const ClipCard = memo(function ClipCard({
  clip,
  query,
  workspaceName,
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
  onOpen: (clip: Clip) => void;
  onCopy: (clip: Clip) => void;
  onPin: (clip: Clip) => void;
  onSave: (clip: Clip) => void;
  onTrash: (clip: Clip) => void;
  onOpenUrl: (clip: Clip) => void;
  onTagClick: (tag: string) => void;
  onSourceClick: (source: string) => void;
  onToggleCheckbox: (clip: Clip, lineIndex: number) => void;
}) {
  const kind = effectiveKind(clip);
  const statusInfo = STATUS_LIST.find((s) => s.value === clip.status);
  const snoozedFuture =
    clip.snoozedUntil !== undefined && clip.snoozedUntil > Date.now();
  const snoozeDue =
    clip.snoozedUntil !== undefined && clip.snoozedUntil <= Date.now();
  return (
    <article
      className={`card clip-card${clip.pinned ? " pinned" : ""}${clip.sensitive ? " sensitive" : ""}`}
      tabIndex={0}
      onClick={() => onOpen(clip)}
      onKeyDown={(e) => {
        if (e.key === "Enter") onOpen(clip);
      }}
    >
      <div className="clip-card-top">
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
        {clip.sourceApp && (
          <button
            type="button"
            className="meta-chip clickable"
            title={clip.sourceWindow ?? undefined}
            onClick={(e) => {
              e.stopPropagation();
              onSourceClick(clip.sourceApp!);
            }}
          >
            <Monitor size={11} color="#1c7ed6" /> {clip.sourceApp}
          </button>
        )}
        {clip.tags.slice(0, 5).map((t) => (
          <TagPill key={t} tag={t} onClick={() => onTagClick(t)} />
        ))}
        {clip.tags.length > 5 && <span className="mut small">+{clip.tags.length - 5}</span>}
      </div>

      <div className="clip-card-actions">
        {clip.trashedAt ? (
          <>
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
          </>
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

export function LibraryApp() {
  const { clips, snippets, workspaces, loading } = useStashData();
  const { settings, update: updateSettings } = useStashSettings();
  const { toast, showToast, dismissToast } = useToast();
  const vault = useVault();

  const [filter, setFilter] = useState<ViewFilter>("all");
  const [specialView, setSpecialView] = useState<SpecialView>(null);
  const [tag, setTag] = useState<string | null>(null);
  const [source, setSource] = useState<string | null>(null);
  const [workspace, setWorkspace] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [sort, setSort] = useState<SortMode>("recent");
  const [layout, setLayout] = useState<"cards" | "table">("cards");
  const [detailId, setDetailId] = useState<string | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [helpOpen, setHelpOpen] = useState(false);
  const [confirmState, setConfirmState] = useState<ConfirmState | null>(null);
  const [captureValue, setCaptureValue] = useState("");
  const [panelPreview, setPanelPreview] = useState(false);
  const [workspaceModal, setWorkspaceModal] = useState<{
    id: string | null;
    name: string;
  } | null>(null);
  const [importExport, setImportExport] = useState<{
    open: boolean;
    tab: "import" | "export";
  }>({ open: false, tab: "import" });

  const filteredClips = useMemo(
    () => filterClips(clips, { filter, tag, source, workspace, query, sort }),
    [clips, filter, tag, source, workspace, query, sort],
  );

  const workspaceNames = useMemo(() => {
    const map = new Map<string, string>();
    for (const w of workspaces) map.set(w.id, w.name);
    return map;
  }, [workspaces]);

  const filterCounts = useMemo(() => {
    const counts: Partial<Record<ViewFilter, number>> = {};
    for (const f of FILTER_LIST) counts[f.id] = countForFilter(clips, f.id);
    return counts;
  }, [clips]);

  const workspaceCounts = useMemo(() => {
    const map = new Map<string, number>();
    for (const c of clips) {
      if (!c.trashedAt && !c.archived && c.workspaceId) {
        map.set(c.workspaceId, (map.get(c.workspaceId) ?? 0) + 1);
      }
    }
    return map;
  }, [clips]);

  const filteredSampleCount = useMemo(
    () => clips.reduce((n, c) => n + (c.isSeed ? 1 : 0), 0),
    [clips],
  );

  const groups = useMemo(
    () => groupClips(filteredClips, sort),
    [filteredClips, sort],
  );

  const tagCounts = useMemo(() => collectTags(clips), [clips]);
  const sourceCounts = useMemo(() => collectSources(clips), [clips]);
  const detailClip = useMemo(
    () => (detailId ? clips.find((c) => c.id === detailId) ?? null : null),
    [clips, detailId],
  );

  useEffect(() => {
    if (!isTauri()) {
      const onPanel = () => setPanelPreview(true);
      const onMain = () => setPanelPreview(false);
      window.addEventListener("stash-open-panel", onPanel);
      window.addEventListener("stash-show-main", onMain);
      return () => {
        window.removeEventListener("stash-open-panel", onPanel);
        window.removeEventListener("stash-show-main", onMain);
      };
    }
    const off = onPanelShown(() => setPanelPreview(false));
    return off;
  }, []);

  useEffect(() => {
    if (detailId && !detailClip) setDetailId(null);
  }, [detailId, detailClip]);

  useEffect(() => {
    const off = onClipboardSkipped((reason) => showToast(reason));
    const offSnip = onSnipSaved(() =>
      showToast("Snip saved to clipboard & library"),
    );
    const offVault = onOpenVault(() => {
      setSpecialView("vault");
      setDetailId(null);
    });
    return () => {
      off();
      offSnip();
      offVault();
    };
  }, [showToast]);

  const updateClip = useCallback(
    async (id: string, patch: ClipPatch, msg?: string) => {
      try {
        await api.updateClip(id, patch);
        if (msg) showToast(msg);
      } catch (err) {
        showToast(err instanceof Error ? err.message : "Update failed");
      }
    },
    [showToast],
  );

  const copyClip = useCallback(
    async (clip: Clip) => {
      try {
        await api.pasteClip(clip.id, false, false);
        showToast("Copied to clipboard");
      } catch (err) {
        showToast(err instanceof Error ? err.message : "Copy failed");
      }
    },
    [showToast],
  );

  const trashClip = useCallback(
    async (clip: Clip) => {
      const id = clip.id;
      try {
        await api.trashClip(id);
        showToast("Moved to trash", "Undo", () => {
          void api.restoreClip(id);
        });
      } catch (err) {
        showToast(err instanceof Error ? err.message : "Trash failed");
      }
    },
    [showToast],
  );

  const restoreClip = useCallback(
    async (clip: Clip) => {
      try {
        await api.restoreClip(clip.id);
        showToast("Restored");
      } catch (err) {
        showToast(err instanceof Error ? err.message : "Restore failed");
      }
    },
    [showToast],
  );

  const purgeClip = useCallback(
    (clip: Clip) => {
      setConfirmState({
        title: "Delete forever?",
        message: "This clip will be permanently deleted and cannot be undone.",
        confirmLabel: "Delete forever",
        onConfirm: () => {
          void api
            .purgeClip(clip.id)
            .then(() => {
              setDetailId(null);
              showToast("Deleted forever");
            })
            .catch(() => showToast("Couldn't delete clip"));
        },
      });
    },
    [showToast],
  );

  const toggleCheckbox = useCallback(
    (clip: Clip, lineIndex: number) => {
      const lines = clip.text.split("\n");
      if (!lines[lineIndex]) return;
      lines[lineIndex] = lines[lineIndex].replace(/^- \[( |x|X)\]/, (_, c: string) =>
        c === " " ? "- [x]" : "- [ ]",
      );
      void updateClip(clip.id, { text: lines.join("\n") });
    },
    [updateClip],
  );

  const handleCapture = async (ev: FormEvent) => {
    ev.preventDefault();
    const { cleanText, tags } = extractInlineTags(captureValue);
    if (!cleanText && tags.length === 0) return;
    try {
      await api.createClip({
        text: cleanText,
        tags,
        kind: detectKindFromText(cleanText),
        saved: true,
      });
      setCaptureValue("");
      showToast("Saved to library");
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Couldn't save");
    }
  };

  const openQuickPanel = () => {
    void api.showPanel();
  };

  const selectFilter = (f: ViewFilter) => {
    setSpecialView(null);
    setFilter(f);
    setTag(null);
    setSource(null);
    setWorkspace(null);
  };

  const selectTag = useCallback((t: string) => {
    setSpecialView(null);
    setFilter("all");
    setSource(null);
    setWorkspace(null);
    setTag((cur) => (cur === t ? null : t));
  }, []);

  const selectSource = useCallback((s: string) => {
    setSpecialView(null);
    setFilter("all");
    setTag(null);
    setWorkspace(null);
    setSource((cur) => (cur === s ? null : s));
  }, []);

  const openDetail = useCallback((clip: Clip) => {
    setDetailId(clip.id);
  }, []);

  const handlePinClip = useCallback(
    (clip: Clip) => {
      void updateClip(
        clip.id,
        { pinned: !clip.pinned },
        clip.pinned ? "Unpinned" : "Pinned",
      );
    },
    [updateClip],
  );

  const handleSaveClip = useCallback(
    (clip: Clip) => {
      void updateClip(
        clip.id,
        { saved: !clip.saved },
        clip.saved ? "Removed from Saved" : "Saved",
      );
    },
    [updateClip],
  );

  const handleTrashClip = useCallback(
    (clip: Clip) => {
      if (clip.trashedAt) void restoreClip(clip);
      else void trashClip(clip);
    },
    [restoreClip, trashClip],
  );

  const handleOpenUrl = useCallback((clip: Clip) => {
    if (isUrl(clip.text.trim())) {
      void openUrl(normalizeUrl(clip.text.trim()));
    }
  }, []);

  const selectWorkspace = (id: string) => {
    setSpecialView(null);
    setFilter("all");
    setTag(null);
    setSource(null);
    setWorkspace((cur) => (cur === id ? null : id));
  };

  const saveWorkspaceModal = async () => {
    if (!workspaceModal) return;
    const name = workspaceModal.name.trim();
    if (!name) {
      showToast("Workspace name is required");
      return;
    }
    try {
      await api.saveWorkspace(workspaceModal.id, name);
      showToast(workspaceModal.id ? "Workspace renamed" : `Workspace “${name}” created`);
      setWorkspaceModal(null);
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Couldn't save workspace");
    }
  };

  const deleteWorkspace = (ws: Workspace) => {
    setConfirmState({
      title: `Delete workspace “${ws.name}”?`,
      message:
        "Clips in this workspace are kept — they just become unassigned.",
      confirmLabel: "Delete workspace",
      onConfirm: () => {
        void api
          .deleteWorkspace(ws.id)
          .then(() => {
            if (workspace === ws.id) setWorkspace(null);
            showToast("Workspace deleted");
          })
          .catch(() => showToast("Couldn't delete workspace"));
      },
    });
  };

  const clearHistory = () => {
    setConfirmState({
      title: "Clear unsaved history?",
      message:
        "This removes every clip that isn't Saved or Pinned. Saved items stay untouched.",
      confirmLabel: "Clear history",
      onConfirm: () => {
        void api
          .clearHistory()
          .then(() => showToast("Unsaved history cleared"))
          .catch(() => showToast("Couldn't clear history"));
      },
    });
  };

  const emptyTrash = () => {
    const count = clips.filter((c) => c.trashedAt).length;
    setConfirmState({
      title: "Empty trash?",
      message: `Permanently delete ${count} trashed clip${count === 1 ? "" : "s"}? This cannot be undone.`,
      confirmLabel: "Empty trash",
      onConfirm: () => {
        void api
          .emptyTrash()
          .then(() => showToast("Trash emptied"))
          .catch(() => showToast("Couldn't empty trash"));
      },
    });
  };

  const cycleTheme = () => {
    const order = ["light", "dark", "auto"] as const;
    const next = order[(order.indexOf(settings.theme) + 1) % order.length];
    void updateSettings({ theme: next });
    showToast(`Theme: ${next}`);
  };

  const activeFilterLabel =
    FILTER_LIST.find((f) => f.id === filter)?.label ?? "All clips";
  const activeWorkspaceName = workspace ? workspaceNames.get(workspace) ?? "Workspace" : null;

  return (
    <div className="lib-shell">
      <aside className="sidebar">
        <div className="side-brand">
          <span className="logo">Stash</span>
          <span className="side-badge">DESKTOP</span>
        </div>
        <p className="side-tag">save it, find it.</p>

        <button type="button" className="btn pri side-quick" onClick={openQuickPanel}>
          <Zap size={16} /> Quick Panel
          <span className="sp" />
          <Kbd>{formatHotkey(settings.hotkey)}</Kbd>
        </button>

        <nav className="side-nav">
          {FILTER_LIST.map((f) => {
            const count = filterCounts[f.id] ?? 0;
            const active =
              specialView === null && filter === f.id && !tag && !source && !workspace;
            return (
              <button
                key={f.id}
                type="button"
                className={`side-item${active ? " active" : ""}`}
                onClick={() => selectFilter(f.id)}
              >
                <span className="side-item-label">
                  <FilterIcon id={f.id} size={15} />
                  {f.label}
                </span>
                <span className="side-count">{count}</span>
              </button>
            );
          })}
          <button
            type="button"
            className={`side-item${specialView === "snippets" ? " active" : ""}`}
            onClick={() => setSpecialView("snippets")}
          >
            <span className="side-item-label">
              <Sparkles size={15} color="#f08c00" />
              Snippets
            </span>
            <span className="side-count">{snippets.length}</span>
          </button>
        </nav>

        {tagCounts.length > 0 && (
          <div className="side-sec">
            <div className="side-sec-head">
              <span>Tags</span>
              <span className="mut small">{tagCounts.length}</span>
            </div>
            <div className="side-tags">
              {tagCounts.slice(0, 14).map(({ tag: t, count }) => (
                <button
                  key={t}
                  type="button"
                  className={`side-tag${tag === t ? " on" : ""}`}
                  onClick={() => selectTag(t)}
                >
                  <TagPill tag={t} active={tag === t} />
                  <span className="side-count">{count}</span>
                </button>
              ))}
            </div>
          </div>
        )}

        {sourceCounts.length > 0 && (
          <div className="side-sec">
            <div className="side-sec-head">
              <span>Sources</span>
              <span className="mut small">{sourceCounts.length}</span>
            </div>
            <div className="side-tags">
              {sourceCounts.slice(0, 10).map(({ source: s, count }) => (
                <button
                  key={s}
                  type="button"
                  className={`side-source${source === s ? " on" : ""}`}
                  onClick={() => selectSource(s)}
                >
                  <span className="truncate side-item-label">
                    <Monitor size={13} color="#1c7ed6" /> {s}
                  </span>
                  <span className="side-count">{count}</span>
                </button>
              ))}
            </div>
          </div>
        )}

        <div className="side-sec">
          <div className="side-sec-head">
            <span>Workspaces</span>
            <button
              type="button"
              className="side-add"
              onClick={() => setWorkspaceModal({ id: null, name: "" })}
              title="New workspace"
            >
              + New
            </button>
          </div>
          <div className="side-tags">
            {workspaces.map((w) => {
              const count = workspaceCounts.get(w.id) ?? 0;
              return (
                <div
                  key={w.id}
                  className={`side-ws-row${workspace === w.id ? " on" : ""}`}
                >
                  <button
                    type="button"
                    className={`side-source${workspace === w.id ? " on" : ""}`}
                    onClick={() => selectWorkspace(w.id)}
                  >
                    <span className="truncate side-item-label">
                      <FolderKanban size={13} color="#5c940d" /> {w.name}
                    </span>
                    <span className="side-count">{count}</span>
                  </button>
                  <button
                    type="button"
                    className="side-mini"
                    title="Rename workspace"
                    onClick={(e) => {
                      e.stopPropagation();
                      setWorkspaceModal({ id: w.id, name: w.name });
                    }}
                  >
                    <Pencil size={12} />
                  </button>
                  <button
                    type="button"
                    className="side-mini"
                    title="Delete workspace"
                    onClick={(e) => {
                      e.stopPropagation();
                      deleteWorkspace(w);
                    }}
                  >
                    <X size={12} />
                  </button>
                </div>
              );
            })}
            {workspaces.length === 0 && (
              <div className="mut small">No workspaces yet</div>
            )}
          </div>
        </div>

        <div className="side-sec">
          <div className="side-sec-head">
            <span>Privacy</span>
          </div>
          <button
            type="button"
            className={`side-vault${specialView === "vault" ? " active" : ""}`}
            onClick={() => {
              setSpecialView("vault");
              setDetailId(null);
            }}
            title="Encrypted Vault"
          >
            <span className="row gap-6">
              <Lock size={14} />
              <span>Encrypted Vault</span>
            </span>
            <span className="side-count">
              {!vault.status.exists
                ? "Set up"
                : vault.status.unlocked
                  ? `${vault.status.itemCount} items`
                  : "Locked"}
            </span>
          </button>
        </div>

        <div className="side-foot">
          <button type="button" className="btn tiny" onClick={() => setSettingsOpen(true)}>
            <Settings size={14} /> Settings
          </button>
          <button type="button" className="btn tiny" onClick={() => setHelpOpen(true)}>
            <HelpCircle size={14} /> Shortcuts
          </button>
          <button
            type="button"
            className="btn tiny"
            onClick={() => setImportExport({ open: true, tab: "import" })}
          >
            <ArrowUpDown size={14} /> Import / Export
          </button>
        </div>
      </aside>

      <div className="lib-main">
        <header className="lib-head">
          {specialView !== "vault" ? (
            <>
              <div className="search-box">
                <Search size={17} className="search-ic" />
                <input
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="Search clips, text, tags, apps…"
                  spellCheck={false}
                  autoComplete="off"
                />
                {query && (
                  <button
                    type="button"
                    className="icon-btn tiny"
                    onClick={() => setQuery("")}
                    aria-label="Clear search"
                  >
                    <X size={14} />
                  </button>
                )}
              </div>

              <select
                className="mini-select sort-select"
                value={sort}
                onChange={(e) => setSort(e.target.value as SortMode)}
                title="Sort clips"
              >
                <option value="recent">Recent</option>
                <option value="oldest">Oldest</option>
                <option value="used">Most used</option>
                <option value="az">A → Z</option>
              </select>

              <div className="segmented">
                <button
                  type="button"
                  className={layout === "cards" ? "on" : ""}
                  onClick={() => setLayout("cards")}
                  title="Card view"
                >
                  <LayoutGrid size={15} />
                </button>
                <button
                  type="button"
                  className={layout === "table" ? "on" : ""}
                  onClick={() => setLayout("table")}
                  title="Table view"
                >
                  <Table2 size={15} />
                </button>
              </div>
            </>
          ) : (
            <div className="vault-head-hint">
              <Lock size={14} /> Vault is encrypted and isolated from clip search
            </div>
          )}
          <span className="sp" />

          <button type="button" className="btn pri" onClick={openQuickPanel}>
            <Zap size={15} /> Quick Panel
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
            <Scissors size={16} />
          </button>
          <button type="button" className="icon-btn" onClick={cycleTheme} title="Cycle theme">
            <SunMoon size={16} />
          </button>
          <button
            type="button"
            className="icon-btn"
            onClick={() => setImportExport({ open: true, tab: "import" })}
            title="Import & Export"
          >
            <ArrowUpDown size={16} />
          </button>
          <button
            type="button"
            className="icon-btn"
            onClick={() => setSettingsOpen(true)}
            title="Settings"
          >
            <Settings size={16} />
          </button>
        </header>

        <main className="lib-content">
          {specialView === "snippets" ? (
            <SnippetsView snippets={snippets} onToast={showToast} />
          ) : specialView === "vault" ? (
            <VaultView vault={vault} onToast={showToast} />
          ) : (
            <>
              {filter !== "trash" && filter !== "archived" && (
                <form className="capture-bar card" onSubmit={(e) => void handleCapture(e)}>
                  <Plus size={18} className="mut" />
                  <input
                    value={captureValue}
                    onChange={(e) => setCaptureValue(e.target.value)}
                    placeholder="Type or paste text, a link, a color, or #tagged thought…"
                  />
                  <button
                    type="submit"
                    className="btn pri"
                    disabled={!captureValue.trim()}
                  >
                    Capture
                  </button>
                </form>
              )}

              <div className="list-head">
                <div className="row gap-8 wrap">
                  <h1 className="list-title list-title-icon">
                    {activeWorkspaceName ? (
                      <>
                        <FolderKanban size={19} color="#5c940d" />
                        {activeWorkspaceName}
                      </>
                    ) : tag ? (
                      `#${tag}`
                    ) : source ? (
                      <>
                        <Monitor size={19} color="#1c7ed6" />
                        {source}
                      </>
                    ) : query ? (
                      `Search: “${query}”`
                    ) : (
                      activeFilterLabel
                    )}
                  </h1>
                  <span className="count-badge">{filteredClips.length}</span>
                  {activeWorkspaceName && (
                    <button
                      type="button"
                      className="chip on"
                      onClick={() => setWorkspace(null)}
                    >
                      <FolderKanban size={12} /> {activeWorkspaceName}{" "}
                      <X size={12} />
                    </button>
                  )}
                  {tag && (
                    <button type="button" className="chip on" onClick={() => setTag(null)}>
                      #{tag} <X size={12} />
                    </button>
                  )}
                  {source && (
                    <button type="button" className="chip on" onClick={() => setSource(null)}>
                      <Monitor size={12} /> {source} <X size={12} />
                    </button>
                  )}
                  {query && (
                    <button type="button" className="chip on" onClick={() => setQuery("")}>
                      “{query}” <X size={12} />
                    </button>
                  )}
                </div>
                {filter === "trash" && filteredClips.length > 0 && (
                  <button type="button" className="btn tiny danger" onClick={emptyTrash}>
                    <Trash2 size={13} /> Empty trash
                  </button>
                )}
              </div>

              {loading ? (
                <div className="bento-grid">
                  <div className="card"><div className="skel" /><div className="skel" style={{ width: "60%" }} /></div>
                  <div className="card"><div className="skel" /><div className="skel" style={{ width: "72%" }} /></div>
                  <div className="card"><div className="skel" /><div className="skel" style={{ width: "54%" }} /></div>
                </div>
              ) : filteredClips.length === 0 ? (
                <EmptyState
                  title={
                    query
                      ? "No clips match that search"
                      : filter === "trash"
                        ? "Trash is empty"
                        : "Nothing here yet"
                  }
                  body={
                    query
                      ? "Try another word, or clear the search and filters."
                      : "Copy anything from any app — Stash Desktop captures it automatically. Or add a clip above."
                  }
                  action={
                    !query && filter === "all" ? (
                      <button type="button" className="btn pri" onClick={openQuickPanel}>
                        <Zap size={15} /> Open Quick Panel
                      </button>
                    ) : undefined
                  }
                />
              ) : layout === "table" ? (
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
                      {filteredClips.map((clip) => (
                        <tr key={clip.id} onClick={() => setDetailId(clip.id)}>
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
                                  void copyClip(clip);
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
                                  void updateClip(
                                    clip.id,
                                    { saved: !clip.saved },
                                    clip.saved ? "Removed from Saved" : "Saved",
                                  );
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
                                    void restoreClip(clip);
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
                                    void trashClip(clip);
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
              ) : (
                <div className="timeline">
                  {groups.map((group) => (
                    <section key={group.label} className="day-group">
                      <div className="day-head">
                        <h2>
                          {group.label === "Pinned" && (
                            <Pin size={12} color="#e64980" />
                          )}
                          {group.label}
                        </h2>
                        <span className="mut small">{group.items.length}</span>
                      </div>
                      <div className="bento-grid">
                        {group.items.map((clip) => (
                          <ClipCard
                            key={clip.id}
                            clip={clip}
                            query={query}
                            workspaceName={
                              clip.workspaceId
                                ? workspaceNames.get(clip.workspaceId)
                                : undefined
                            }
                            onOpen={openDetail}
                            onCopy={copyClip}
                            onPin={handlePinClip}
                            onSave={handleSaveClip}
                            onTrash={handleTrashClip}
                            onOpenUrl={handleOpenUrl}
                            onTagClick={selectTag}
                            onSourceClick={selectSource}
                            onToggleCheckbox={toggleCheckbox}
                          />
                        ))}
                      </div>
                    </section>
                  ))}
                </div>
              )}
            </>
          )}
        </main>
      </div>

      {detailClip && (
        <DetailSheet
          clip={detailClip}
          workspaces={workspaces}
          onClose={() => setDetailId(null)}
          onUpdate={updateClip}
          onTrash={(c) => void trashClip(c)}
          onRestore={(c) => void restoreClip(c)}
          onPurge={purgeClip}
          onMoveToVault={async (c) => {
            try {
              await api.vaultMoveClip(c.id);
              setDetailId(null);
              showToast("Moved to Vault");
            } catch (err) {
              showToast(
                err instanceof Error
                  ? err.message
                  : "Unlock or set up the Vault first",
              );
            }
          }}
          onToast={showToast}
        />
      )}

      {workspaceModal && (
        <Sheet
          open
          onClose={() => setWorkspaceModal(null)}
          title={workspaceModal.id ? "Rename workspace" : "New workspace"}
        >
          <form
            className="form-grid"
            onSubmit={(e) => {
              e.preventDefault();
              void saveWorkspaceModal();
            }}
          >
            <label className="field-label">
              Workspace name
              <input
                className="fld"
                autoFocus
                value={workspaceModal.name}
                onChange={(e) =>
                  setWorkspaceModal({ ...workspaceModal, name: e.target.value })
                }
                placeholder="e.g. Client A, House hunt, Thesis"
              />
            </label>
            <div className="row gap-8">
              <span className="sp" />
              <button
                type="button"
                className="btn"
                onClick={() => setWorkspaceModal(null)}
              >
                Cancel
              </button>
              <button type="submit" className="btn pri">
                {workspaceModal.id ? "Save" : "Create workspace"}
              </button>
            </div>
          </form>
        </Sheet>
      )}

      {importExport.open && (
        <ImportExportSheet
          open
          initialTab={importExport.tab}
          clips={clips}
          onToast={showToast}
          onClose={() => setImportExport((cur) => ({ ...cur, open: false }))}
        />
      )}

      <SettingsSheet
        open={settingsOpen}
        onClose={() => setSettingsOpen(false)}
        settings={settings}
        update={updateSettings}
        clips={clips}
        sampleCount={filteredSampleCount}
        onLoadSamples={async () => {
          try {
            const count = await api.loadSamples();
            showToast(`Loaded ${count} sample clips`);
          } catch (err) {
            showToast(err instanceof Error ? err.message : "Couldn't load samples");
          }
        }}
        onUnloadSamples={async () => {
          try {
            const count = await api.unloadSamples();
            showToast(`Removed ${count} sample clip${count === 1 ? "" : "s"}`);
          } catch (err) {
            showToast(err instanceof Error ? err.message : "Couldn't unload samples");
          }
        }}
        onClearHistory={clearHistory}
        onEmptyTrash={emptyTrash}
        onToast={showToast}
      />

      <HelpSheet open={helpOpen} onClose={() => setHelpOpen(false)} />

      <Sheet
        open={confirmState !== null}
        onClose={() => setConfirmState(null)}
        title={confirmState?.title ?? ""}
      >
        {confirmState && (
          <div className="form-grid">
            <p className="mut" style={{ margin: 0 }}>
              {confirmState.message}
            </p>
            <div className="row gap-8">
              <span className="sp" />
              <button
                type="button"
                className="btn"
                onClick={() => setConfirmState(null)}
              >
                Cancel
              </button>
              <button
                type="button"
                className="btn danger"
                onClick={() => {
                  const fn = confirmState.onConfirm;
                  setConfirmState(null);
                  fn();
                }}
              >
                {confirmState.confirmLabel}
              </button>
            </div>
          </div>
        )}
      </Sheet>

      {panelPreview && !isTauri() && (
        <div
          className="panel-overlay"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) setPanelPreview(false);
          }}
        >
          <div className="panel-overlay-inner">
            <QuickPanel embedded onClose={() => setPanelPreview(false)} />
          </div>
        </div>
      )}

      <Toast toast={toast} onDismiss={dismissToast} />
    </div>
  );
}
