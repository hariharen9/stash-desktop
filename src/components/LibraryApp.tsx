import {
  lazy,
  Suspense,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type FormEvent,
} from "react";
import {
  ArrowUp,
  FolderKanban,
  Pin,
  Plus,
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
} from "../lib/api";
import {
  cleanTag,
  detectKindFromText,
  extractInlineTags,
  isUrl,
  normalizeUrl,
} from "../lib/detect";
import { dayLabel } from "../lib/format";
import { type SortMode } from "../lib/search";
import { collectSmartSourcesFromCounts, parseClipSource } from "../lib/sources";
import {
  FILTER_LIST,
  type Clip,
  type ClipPatch,
  type ViewFilter,
  type Workspace,
} from "../lib/types";
import { useClipFacets, useClipPage, useStashData, useStashSettings, useToast } from "../hooks/useStash";
import { useVault } from "../hooks/useVault";
import { CommandPalette } from "./CommandPalette";
import { HelpSheet } from "./HelpSheet";
import { BulkActionBar } from "./library/BulkActionBar";
import { ClipCard } from "./library/ClipCard";
import { SourceIcon } from "./icons";
import { LibraryHeader } from "./library/LibraryHeader";
import { LibrarySidebar, type SpecialView } from "./library/LibrarySidebar";
import { LibraryTable } from "./library/LibraryTable";
import { MasonryGrid } from "./library/MasonryGrid";
import { TypeCollections } from "./library/TypeCollections";
import { QuickPanel } from "./QuickPanel";
import { SnippetsView } from "./SnippetsView";
import { EmptyState, Sheet, Toast } from "./ui";

const DetailSheet = lazy(() =>
  import("./DetailSheet").then((m) => ({ default: m.DetailSheet })),
);
const ImportExportSheet = lazy(() =>
  import("./ImportExportSheet").then((m) => ({ default: m.ImportExportSheet })),
);
const SettingsSheet = lazy(() =>
  import("./SettingsSheet").then((m) => ({ default: m.SettingsSheet })),
);
const VaultView = lazy(() =>
  import("./VaultView").then((m) => ({ default: m.VaultView })),
);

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

export function LibraryApp() {
  const { clips, snippets, workspaces } = useStashData(true, true);
  const { facets } = useClipFacets(true);
  const { settings, loaded: settingsLoaded, update: updateSettings } = useStashSettings();
  const { toast, showToast, dismissToast } = useToast();
  const vault = useVault();

  const [filter, setFilter] = useState<ViewFilter>("all");
  const [specialView, setSpecialView] = useState<SpecialView>(null);
  const [tag, setTag] = useState<string | null>(null);
  const [source, setSource] = useState<string | null>(null);
  const [subSource, setSubSource] = useState<string | null>(null);
  const [workspace, setWorkspace] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [sort, setSort] = useState<SortMode>("recent");
  const [layout, setLayout] = useState<"cards" | "table">("cards");
  const contentRef = useRef<HTMLElement>(null);
  const [showBackToTop, setShowBackToTop] = useState(false);
  const [groupByType, setGroupByType] = useState<boolean>(() => {
    try {
      return localStorage.getItem("stash:groupByType") === "1";
    } catch {
      return false;
    }
  });
  const toggleGroupByType = useCallback(() => {
    setGroupByType((prev) => {
      const next = !prev;
      try {
        localStorage.setItem("stash:groupByType", next ? "1" : "0");
      } catch {
        // ignore storage failures
      }
      if (next) setLayout("cards");
      return next;
    });
  }, []);
  const appliedDefaultsRef = useRef(false);

  useEffect(() => {
    if (!settingsLoaded || appliedDefaultsRef.current) return;
    appliedDefaultsRef.current = true;
    setSort(settings.defaultSort);
    setLayout(settings.defaultLayout);
  }, [settingsLoaded, settings.defaultSort, settings.defaultLayout]);
  const [detailId, setDetailId] = useState<string | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [helpOpen, setHelpOpen] = useState(false);
  const [cmdkOpen, setCmdkOpen] = useState(false);
  const [confirmState, setConfirmState] = useState<ConfirmState | null>(null);
  const [captureValue, setCaptureValue] = useState("");
  const [panelPreview, setPanelPreview] = useState(false);
  const [workspaceModal, setWorkspaceModal] = useState<{
    id: string | null;
    name: string;
  } | null>(null);
  const [tagModal, setTagModal] = useState<{
    oldTag: string;
    name: string;
  } | null>(null);
  const [importExport, setImportExport] = useState<{
    open: boolean;
    tab: "import" | "export";
  }>({ open: false, tab: "import" });
  const [selectedIds, setSelectedIds] = useState<Set<string>>(() => new Set());
  const [bulkBusy, setBulkBusy] = useState(false);

  const sourceGroups = useMemo(
    () => (facets ? collectSmartSourcesFromCounts(facets.sources) : []),
    [facets],
  );
  const activeSourceGroup = useMemo(
    () => (source ? sourceGroups.find((g) => g.appKey === source) ?? null : null),
    [sourceGroups, source],
  );
  const activeSubSourceObj = useMemo(
    () =>
      activeSourceGroup && subSource
        ? activeSourceGroup.subs.find((s) => s.key === subSource) ?? null
        : null,
    [activeSourceGroup, subSource],
  );
  const sqlSourceArg = useMemo(() => {
    if (!source) return undefined;
    // Pass the raw name when available (case-insensitive SQL match merges casings like explorer/Explorer).
    return activeSourceGroup?.rawNames[0] ?? source;
  }, [source, activeSourceGroup]);

  const {
    items: pagedClips,
    total: pagedTotal,
    hasMore,
    loading,
    loadingMore,
    loadMore,
  } = useClipPage(
    {
      filter,
      tag: tag ?? undefined,
      source: sqlSourceArg,
      workspace: workspace ?? undefined,
      query,
      sort,
    },
    subSource ? 500 : 200,
    specialView === null,
  );

  const filteredClips = useMemo(() => {
    if (!subSource) return pagedClips;
    return pagedClips.filter(
      (c) => parseClipSource(c.sourceApp, c.sourceWindow)?.subKey === subSource,
    );
  }, [pagedClips, subSource]);
  const filteredTotal = subSource ? filteredClips.length : pagedTotal;

  const workspaceNames = useMemo(() => {
    const map = new Map<string, string>();
    for (const w of workspaces) map.set(w.id, w.name);
    return map;
  }, [workspaces]);

  const filterCounts = useMemo<Partial<Record<ViewFilter, number>>>(() => {
    if (!facets) return {};
    return {
      all: facets.all,
      saved: facets.saved,
      pinned: facets.pinned,
      unsaved: facets.unsaved,
      snoozed: facets.snoozed,
      resurface: facets.resurface,
      link: facets.link,
      image: facets.image,
      code: facets.code,
      color: facets.color,
      text: facets.text,
      table: facets.table,
      files: facets.files,
      archived: facets.archived,
      trash: facets.trash,
    };
  }, [facets]);

  const workspaceCounts = useMemo(() => {
    const map = new Map<string, number>();
    if (facets) {
      for (const w of facets.workspaces) map.set(w.workspaceId, w.count);
    }
    return map;
  }, [facets]);

  const sampleCount = facets?.sampleCount ?? 0;

  const groups = useMemo(
    () => groupClips(filteredClips, sort),
    [filteredClips, sort],
  );

  const tagCounts = useMemo(
    () => (facets ? facets.tags : []),
    [facets],
  );
  const detailClip = useMemo(
    () =>
      detailId
        ? filteredClips.find((c) => c.id === detailId) ??
          clips.find((c) => c.id === detailId) ??
          null
        : null,
    [filteredClips, clips, detailId],
  );

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setCmdkOpen((v) => !v);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const checkUpdatesWithToast = useCallback(async () => {
    try {
      const info = await api.checkForUpdates();
      if (info.updateAvailable) {
        showToast(
          `Update available: v${info.latestVersion}`,
          "Download",
          () => void openUrl(info.releaseUrl),
        );
      } else {
        showToast(`You're on the latest version (v${info.currentVersion})`);
      }
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Could not check for updates");
    }
  }, [showToast]);

  useEffect(() => {
    if (!isTauri()) return;
    const t = window.setTimeout(() => {
      void api
        .checkForUpdates()
        .then((info) => {
          if (info.updateAvailable) {
            showToast(
              `Stash Desktop v${info.latestVersion} is available`,
              "Download",
              () => void openUrl(info.releaseUrl),
            );
          }
        })
        .catch(() => {
          // silent background check
        });
    }, 2500);
    return () => window.clearTimeout(t);
  }, [showToast]);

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
    return onPanelShown(() => setPanelPreview(false));
  }, []);

  useEffect(() => {
    if (detailId && !detailClip) setDetailId(null);
  }, [detailId, detailClip]);

  // Clear selection when navigating across filters, workspaces, or special views.
  useEffect(() => {
    setSelectedIds(new Set());
  }, [filter, tag, source, subSource, workspace, specialView]);

  const toggleSelect = useCallback((clip: Clip) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(clip.id)) next.delete(clip.id);
      else next.add(clip.id);
      return next;
    });
  }, []);

  const selectAllVisible = useCallback(() => {
    setSelectedIds(new Set(filteredClips.map((c) => c.id)));
  }, [filteredClips]);

  const toggleSelectAllVisible = useCallback(() => {
    setSelectedIds((prev) => {
      const allSelected =
        filteredClips.length > 0 && filteredClips.every((c) => prev.has(c.id));
      return allSelected ? new Set() : new Set(filteredClips.map((c) => c.id));
    });
  }, [filteredClips]);

  const clearSelection = useCallback(() => setSelectedIds(new Set()), []);

  const selectedClips = useMemo(
    () =>
      filteredClips.filter((c) => selectedIds.has(c.id)),
    [filteredClips, selectedIds],
  );

  const runBulk = useCallback(
    async (action: () => Promise<string | void>) => {
      setBulkBusy(true);
      try {
        const msg = await action();
        if (msg) showToast(msg);
        setSelectedIds(new Set());
      } catch (err) {
        showToast(err instanceof Error ? err.message : "Bulk action failed");
      } finally {
        setBulkBusy(false);
      }
    },
    [showToast],
  );

  const handleBulkAddTag = useCallback(
    (rawTag: string) => {
      const cleaned = cleanTag(rawTag);
      if (!cleaned || selectedClips.length === 0) return;
      void runBulk(async () => {
        await Promise.all(
          selectedClips.map((c) => {
            if (c.tags.includes(cleaned)) return Promise.resolve(null);
            return api.updateClip(c.id, { tags: [...c.tags, cleaned] });
          }),
        );
        return `Tagged ${selectedClips.length} clip${selectedClips.length === 1 ? "" : "s"} with #${cleaned}`;
      });
    },
    [selectedClips, runBulk],
  );

  const handleBulkMoveWorkspace = useCallback(
    (workspaceId: string) => {
      if (selectedClips.length === 0) return;
      const wsLabel = workspaceId
        ? workspaceNames.get(workspaceId) ?? "workspace"
        : "Unassigned";
      void runBulk(async () => {
        await Promise.all(
          selectedClips.map((c) => api.updateClip(c.id, { workspaceId })),
        );
        return `Moved ${selectedClips.length} clip${selectedClips.length === 1 ? "" : "s"} to ${wsLabel}`;
      });
    },
    [selectedClips, workspaceNames, runBulk],
  );

  const handleBulkToggleArchive = useCallback(() => {
    if (selectedClips.length === 0) return;
    const archiving = filter !== "archived";
    void runBulk(async () => {
      await Promise.all(
        selectedClips.map((c) => api.updateClip(c.id, { archived: archiving })),
      );
      return `${archiving ? "Archived" : "Unarchived"} ${selectedClips.length} clip${selectedClips.length === 1 ? "" : "s"}`;
    });
  }, [selectedClips, filter, runBulk]);

  const handleBulkTrashOrRestore = useCallback(() => {
    if (selectedClips.length === 0) return;
    const ids = selectedClips.map((c) => c.id);
    if (filter === "trash") {
      void runBulk(async () => {
        await Promise.all(ids.map((id) => api.restoreClip(id)));
        return `Restored ${ids.length} clip${ids.length === 1 ? "" : "s"}`;
      });
    } else {
      void runBulk(async () => {
        await Promise.all(ids.map((id) => api.trashClip(id)));
        showToast(
          `Moved ${ids.length} clip${ids.length === 1 ? "" : "s"} to trash`,
          "Undo",
          () => {
            void Promise.all(ids.map((id) => api.restoreClip(id)));
          },
        );
      });
    }
  }, [selectedClips, filter, runBulk, showToast]);

  const handleBulkMoveToVault = useCallback(() => {
    if (selectedClips.length === 0) return;
    void runBulk(async () => {
      let moved = 0;
      for (const c of selectedClips) {
        await api.vaultMoveClip(c.id);
        moved++;
      }
      return `Moved ${moved} clip${moved === 1 ? "" : "s"} to Vault`;
    });
  }, [selectedClips, runBulk]);

  useEffect(() => {
    const off = onClipboardSkipped((reason) => showToast(reason));
    const offVault = onOpenVault(() => {
      setSpecialView("vault");
      setDetailId(null);
    });
    return () => {
      off();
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
    setSubSource(null);
    setWorkspace(null);
  };

  const selectSpecialView = (view: SpecialView) => {
    setSpecialView(view);
    if (view === "vault") setDetailId(null);
  };

  const selectTag = useCallback((t: string) => {
    setSpecialView(null);
    setFilter("all");
    setSource(null);
    setSubSource(null);
    setWorkspace(null);
    setTag((cur) => (cur === t ? null : t));
  }, []);

  const selectSource = useCallback((appKey: string, subKey?: string | null) => {
    setSpecialView(null);
    setFilter("all");
    setTag(null);
    setWorkspace(null);
    const nextSub = subKey ?? null;
    if (source === appKey && subSource === nextSub) {
      setSource(null);
      setSubSource(null);
    } else {
      setSource(appKey);
      setSubSource(nextSub);
    }
  }, [source, subSource]);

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
    setSubSource(null);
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
      showToast(
        workspaceModal.id ? "Workspace renamed" : `Workspace “${name}” created`,
      );
      setWorkspaceModal(null);
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Couldn't save workspace");
    }
  };

  const saveTagModal = async () => {
    if (!tagModal) return;
    const next = cleanTag(tagModal.name);
    if (!next) {
      showToast("Tag name is required");
      return;
    }
    try {
      const count = await api.renameTag(tagModal.oldTag, next);
      if (tag === tagModal.oldTag) setTag(next);
      showToast(
        count > 0
          ? `Renamed #${tagModal.oldTag} → #${next} (${count} clip${count === 1 ? "" : "s"})`
          : `Renamed #${tagModal.oldTag} → #${next}`,
      );
      setTagModal(null);
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Couldn't rename tag");
    }
  };

  const deleteTagGlobal = (t: string) => {
    setConfirmState({
      title: `Delete tag #${t}?`,
      message: "This removes the tag from every clip. The clips themselves are kept.",
      confirmLabel: "Delete tag",
      onConfirm: () => {
        void api
          .deleteTag(t)
          .then((count) => {
            if (tag === t) setTag(null);
            showToast(`Removed #${t} from ${count} clip${count === 1 ? "" : "s"}`);
          })
          .catch(() => showToast("Couldn't delete tag"));
      },
    });
  };

  const deleteWorkspace = (ws: Workspace) => {
    setConfirmState({
      title: `Delete workspace “${ws.name}”?`,
      message: "Clips in this workspace are kept — they just become unassigned.",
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
  const activeWorkspaceName = workspace
    ? workspaceNames.get(workspace) ?? "Workspace"
    : null;

  return (
    <div className="lib-shell">
      <LibrarySidebar
        specialView={specialView}
        filter={filter}
        tag={tag}
        source={source}
        subSource={subSource}
        workspace={workspace}
        filterCounts={filterCounts}
        snippetsCount={snippets.length}
        tagCounts={tagCounts}
        sourceGroups={sourceGroups}
        workspaces={workspaces}
        workspaceCounts={workspaceCounts}
        vaultStatus={vault.status}
        onSelectFilter={selectFilter}
        onSelectSpecialView={selectSpecialView}
        onSelectTag={selectTag}
        onRenameTag={(t) => setTagModal({ oldTag: t, name: t })}
        onDeleteTag={deleteTagGlobal}
        onSelectSource={selectSource}
        onSelectWorkspace={selectWorkspace}
        onNewWorkspace={() => setWorkspaceModal({ id: null, name: "" })}
        onRenameWorkspace={(w) => setWorkspaceModal({ id: w.id, name: w.name })}
        onDeleteWorkspace={deleteWorkspace}
        onOpenSettings={() => setSettingsOpen(true)}
        onOpenHelp={() => setHelpOpen(true)}
        onOpenImportExport={() => setImportExport({ open: true, tab: "import" })}
      />

      <div className="lib-main">
        <LibraryHeader
          hotkey={settings.hotkey}
          specialView={specialView}
          query={query}
          sort={sort}
          layout={layout}
          groupByType={groupByType}
          onQueryChange={setQuery}
          onSortChange={setSort}
          onLayoutChange={(l) => {
            setLayout(l);
            if (l === "table" && groupByType) {
              setGroupByType(false);
              try {
                localStorage.setItem("stash:groupByType", "0");
              } catch {
                // ignore
              }
            }
          }}
          onToggleGroupByType={toggleGroupByType}
          onOpenQuickPanel={openQuickPanel}
          onCycleTheme={cycleTheme}
          onOpenImportExport={() => setImportExport({ open: true, tab: "import" })}
          onOpenSettings={() => setSettingsOpen(true)}
        />

        <main
          ref={contentRef}
          className="lib-content"
          onScroll={(e) => {
            const top = e.currentTarget.scrollTop;
            setShowBackToTop((prev) => (top > 320) !== prev ? top > 320 : prev);
          }}
        >
          {specialView === "snippets" ? (
            <SnippetsView snippets={snippets} onToast={showToast} />
          ) : specialView === "vault" ? (
            <Suspense fallback={<div className="empty-state"><p className="mut">Loading Vault…</p></div>}>
              <VaultView vault={vault} onToast={showToast} />
            </Suspense>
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
                        <SourceIcon
                          category={
                            activeSubSourceObj?.category ??
                            activeSourceGroup?.category ??
                            "other"
                          }
                          size={19}
                        />
                        {activeSubSourceObj
                          ? `${activeSourceGroup?.appName ?? source} · ${activeSubSourceObj.label}`
                          : activeSourceGroup?.appName ?? source}
                      </>
                    ) : query ? (
                      `Search: “${query}”`
                    ) : (
                      activeFilterLabel
                    )}
                  </h1>
                  <span className="count-badge">{filteredTotal}</span>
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
                    <button
                      type="button"
                      className="chip on"
                      onClick={() => {
                        setSource(null);
                        setSubSource(null);
                      }}
                    >
                      <SourceIcon
                        category={
                          activeSubSourceObj?.category ??
                          activeSourceGroup?.category ??
                          "other"
                        }
                        size={12}
                      />{" "}
                      {activeSubSourceObj
                        ? activeSubSourceObj.label
                        : activeSourceGroup?.appName ?? source}{" "}
                      <X size={12} />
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
                  <div className="card">
                    <div className="skel" />
                    <div className="skel" style={{ width: "60%" }} />
                  </div>
                  <div className="card">
                    <div className="skel" />
                    <div className="skel" style={{ width: "72%" }} />
                  </div>
                  <div className="card">
                    <div className="skel" />
                    <div className="skel" style={{ width: "54%" }} />
                  </div>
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
                <LibraryTable
                  clips={filteredClips}
                  query={query}
                  selectedIds={selectedIds}
                  onToggleSelect={toggleSelect}
                  onToggleSelectAll={toggleSelectAllVisible}
                  onOpen={openDetail}
                  onCopy={(c) => void copyClip(c)}
                  onSave={handleSaveClip}
                  onRestore={(c) => void restoreClip(c)}
                  onTrash={(c) => void trashClip(c)}
                />
              ) : groupByType ? (
                <TypeCollections
                  clips={filteredClips}
                  onOpen={openDetail}
                  onCopy={(c) => void copyClip(c)}
                  onOpenUrl={handleOpenUrl}
                />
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
                      <MasonryGrid
                        items={group.items}
                        renderItem={(clip) => (
                          <ClipCard
                            clip={clip}
                            query={query}
                            workspaceName={
                              clip.workspaceId
                                ? workspaceNames.get(clip.workspaceId)
                                : undefined
                            }
                            selected={selectedIds.has(clip.id)}
                            selectionMode={selectedIds.size > 0}
                            onToggleSelect={toggleSelect}
                            onOpen={openDetail}
                            onCopy={(c) => void copyClip(c)}
                            onPin={handlePinClip}
                            onSave={handleSaveClip}
                            onTrash={handleTrashClip}
                            onOpenUrl={handleOpenUrl}
                            onTagClick={selectTag}
                            onSourceClick={selectSource}
                            onToggleCheckbox={toggleCheckbox}
                          />
                        )}
                      />
                    </section>
                  ))}
                </div>
              )}
              {hasMore && !loading && (
                <div className="row" style={{ justifyContent: "center", marginTop: 18 }}>
                  <button
                    type="button"
                    className="btn"
                    disabled={loadingMore}
                    onClick={loadMore}
                  >
                    {loadingMore
                      ? "Loading…"
                      : `Load more (${filteredClips.length} of ${filteredTotal})`}
                  </button>
                </div>
              )}
            </>
          )}
        </main>
        <button
          type="button"
          className={`back-to-top${showBackToTop ? " show" : ""}`}
          onClick={() =>
            contentRef.current?.scrollTo({ top: 0, behavior: "smooth" })
          }
          title="Back to top"
          aria-label="Back to top"
          tabIndex={showBackToTop ? 0 : -1}
        >
          <ArrowUp size={17} strokeWidth={2.5} />
        </button>
      </div>

      {detailClip && (
        <Suspense fallback={null}>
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
        </Suspense>
      )}

      {tagModal && (
        <Sheet
          open
          onClose={() => setTagModal(null)}
          title={`Rename #${tagModal.oldTag}`}
        >
          <form
            className="form-grid"
            onSubmit={(e) => {
              e.preventDefault();
              void saveTagModal();
            }}
          >
            <label className="field-label">
              New tag name
              <input
                className="fld"
                autoFocus
                value={tagModal.name}
                onChange={(e) => setTagModal({ ...tagModal, name: e.target.value })}
                placeholder="e.g. reading, dev, design"
              />
            </label>
            <div className="row gap-8">
              <span className="sp" />
              <button type="button" className="btn" onClick={() => setTagModal(null)}>
                Cancel
              </button>
              <button type="submit" className="btn pri">
                Rename tag
              </button>
            </div>
          </form>
        </Sheet>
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
        <Suspense fallback={null}>
          <ImportExportSheet
            open
            initialTab={importExport.tab}
            clips={clips}
            onToast={showToast}
            onClose={() => setImportExport((cur) => ({ ...cur, open: false }))}
          />
        </Suspense>
      )}

      {settingsOpen && (
        <Suspense fallback={null}>
          <SettingsSheet
            open
            onClose={() => setSettingsOpen(false)}
            settings={settings}
            update={updateSettings}
            clips={clips}
            sampleCount={sampleCount}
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
        </Suspense>
      )}

      <HelpSheet open={helpOpen} onClose={() => setHelpOpen(false)} />

      <CommandPalette
        open={cmdkOpen}
        onClose={() => setCmdkOpen(false)}
        workspaces={workspaces}
        tags={tagCounts}
        snippets={snippets}
        clips={filteredClips}
        groupByType={groupByType}
        layout={layout}
        onSelectFilter={(f) => {
          setSpecialView(null);
          setFilter(f);
          setTag(null);
          setSource(null);
          setSubSource(null);
          setWorkspace(null);
        }}
        onSelectWorkspace={(id) => {
          setSpecialView(null);
          setWorkspace(id);
          setFilter("all");
          setTag(null);
          setSource(null);
          setSubSource(null);
        }}
        onSelectTag={(t) => selectTag(t)}
        onSelectClip={(c) => openDetail(c)}
        onCopySnippet={(s) => {
          void api.copyText(s.body);
          showToast(`Copied snippet “${s.title}”`);
        }}
        onOpenQuickPanel={openQuickPanel}
        onToggleGroupByType={toggleGroupByType}
        onSetLayout={(l) => setLayout(l)}
        onCycleTheme={cycleTheme}
        onOpenSettings={() => setSettingsOpen(true)}
        onOpenImportExport={() => setImportExport({ open: true, tab: "import" })}
        onOpenVault={() => setSpecialView("vault")}
        onOpenSnippets={() => setSpecialView("snippets")}
        onCheckUpdates={() => void checkUpdatesWithToast()}
      />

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

      <BulkActionBar
        count={selectedIds.size}
        totalVisible={filteredClips.length}
        isTrash={filter === "trash"}
        isArchived={filter === "archived"}
        workspaces={workspaces}
        busy={bulkBusy}
        onSelectAll={selectAllVisible}
        onClear={clearSelection}
        onAddTag={handleBulkAddTag}
        onMoveWorkspace={handleBulkMoveWorkspace}
        onToggleArchive={handleBulkToggleArchive}
        onTrashOrRestore={handleBulkTrashOrRestore}
        onMoveToVault={handleBulkMoveToVault}
      />

      <Toast toast={toast} onDismiss={dismissToast} />
    </div>
  );
}
