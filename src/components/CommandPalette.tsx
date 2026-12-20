import { useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowUpDown,
  CornerDownLeft,
  FolderKanban,
  Hash,
  Layers,
  LayoutGrid,
  Lock,
  RefreshCw,
  Search,
  Settings,
  Sparkles,
  SunMoon,
  Table2,
  Zap,
} from "lucide-react";
import { FILTER_LIST, type Clip, type Snippet, type ViewFilter, type Workspace } from "../lib/types";
import { clipTitle } from "../lib/detect";

export interface CommandItem {
  id: string;
  group: string;
  label: string;
  hint?: string;
  icon: typeof Search;
  onSelect: () => void;
}

export function CommandPalette({
  open,
  onClose,
  workspaces,
  tags,
  snippets,
  clips,
  groupByType,
  layout,
  onSelectFilter,
  onSelectWorkspace,
  onSelectTag,
  onSelectClip,
  onCopySnippet,
  onOpenQuickPanel,
  onToggleGroupByType,
  onSetLayout,
  onCycleTheme,
  onOpenSettings,
  onOpenImportExport,
  onOpenVault,
  onOpenSnippets,
  onCheckUpdates,
}: {
  open: boolean;
  onClose: () => void;
  workspaces: Workspace[];
  tags: Array<{ tag: string; count: number }>;
  snippets: Snippet[];
  clips: Clip[];
  groupByType: boolean;
  layout: "cards" | "table";
  onSelectFilter: (f: ViewFilter) => void;
  onSelectWorkspace: (id: string) => void;
  onSelectTag: (tag: string) => void;
  onSelectClip: (clip: Clip) => void;
  onCopySnippet: (snippet: Snippet) => void;
  onOpenQuickPanel: () => void;
  onToggleGroupByType: () => void;
  onSetLayout: (l: "cards" | "table") => void;
  onCycleTheme: () => void;
  onOpenSettings: () => void;
  onOpenImportExport: () => void;
  onOpenVault: () => void;
  onOpenSnippets: () => void;
  onCheckUpdates: () => void;
}) {
  const [query, setQuery] = useState("");
  const [activeIdx, setActiveIdx] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (open) {
      setQuery("");
      setActiveIdx(0);
      requestAnimationFrame(() => inputRef.current?.focus());
    }
  }, [open]);

  const allItems = useMemo<CommandItem[]>(() => {
    const items: CommandItem[] = [
      {
        id: "act-panel",
        group: "Actions",
        label: "Open Quick Panel",
        hint: "Ctrl/⌘+Shift+Space",
        icon: Zap,
        onSelect: onOpenQuickPanel,
      },
      {
        id: "act-by-type",
        group: "Actions",
        label: groupByType ? "Switch to Timeline view" : "Group clips by type",
        hint: "By type",
        icon: Layers,
        onSelect: onToggleGroupByType,
      },
      {
        id: "act-layout",
        group: "Actions",
        label: layout === "cards" ? "Switch to Table view" : "Switch to Card view",
        icon: layout === "cards" ? Table2 : LayoutGrid,
        onSelect: () => onSetLayout(layout === "cards" ? "table" : "cards"),
      },
      {
        id: "act-theme",
        group: "Actions",
        label: "Cycle theme (Light / Dark / Auto)",
        icon: SunMoon,
        onSelect: onCycleTheme,
      },
      {
        id: "act-vault",
        group: "Actions",
        label: "Open Encrypted Vault",
        icon: Lock,
        onSelect: onOpenVault,
      },
      {
        id: "act-snippets",
        group: "Actions",
        label: "Open Snippets",
        icon: Sparkles,
        onSelect: onOpenSnippets,
      },
      {
        id: "act-io",
        group: "Actions",
        label: "Import / Export",
        icon: ArrowUpDown,
        onSelect: onOpenImportExport,
      },
      {
        id: "act-settings",
        group: "Actions",
        label: "Open Settings",
        icon: Settings,
        onSelect: onOpenSettings,
      },
      {
        id: "act-update",
        group: "Actions",
        label: "Check for updates",
        icon: RefreshCw,
        onSelect: onCheckUpdates,
      },
    ];

    for (const f of FILTER_LIST) {
      items.push({
        id: `view-${f.id}`,
        group: "Views",
        label: f.label,
        icon: LayoutGrid,
        onSelect: () => onSelectFilter(f.id),
      });
    }

    for (const ws of workspaces) {
      items.push({
        id: `ws-${ws.id}`,
        group: "Workspaces",
        label: ws.name,
        icon: FolderKanban,
        onSelect: () => onSelectWorkspace(ws.id),
      });
    }

    for (const { tag, count } of tags.slice(0, 40)) {
      items.push({
        id: `tag-${tag}`,
        group: "Tags",
        label: `#${tag}`,
        hint: String(count),
        icon: Hash,
        onSelect: () => onSelectTag(tag),
      });
    }

    for (const s of snippets.slice(0, 20)) {
      items.push({
        id: `snip-${s.id}`,
        group: "Snippets",
        label: s.title,
        hint: "Copy",
        icon: Sparkles,
        onSelect: () => onCopySnippet(s),
      });
    }

    for (const c of clips.slice(0, 30)) {
      items.push({
        id: `clip-${c.id}`,
        group: "Clips",
        label: clipTitle(c),
        hint: c.kind.toUpperCase(),
        icon: Search,
        onSelect: () => onSelectClip(c),
      });
    }

    return items;
  }, [
    workspaces,
    tags,
    snippets,
    clips,
    groupByType,
    layout,
    onOpenQuickPanel,
    onToggleGroupByType,
    onSetLayout,
    onCycleTheme,
    onOpenVault,
    onOpenSnippets,
    onOpenImportExport,
    onOpenSettings,
    onCheckUpdates,
    onSelectFilter,
    onSelectWorkspace,
    onSelectTag,
    onCopySnippet,
    onSelectClip,
  ]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return allItems.slice(0, 28);
    return allItems
      .filter(
        (it) =>
          it.label.toLowerCase().includes(q) ||
          it.group.toLowerCase().includes(q) ||
          (it.hint?.toLowerCase().includes(q) ?? false),
      )
      .slice(0, 30);
  }, [allItems, query]);

  useEffect(() => {
    setActiveIdx(0);
  }, [query]);

  if (!open) return null;

  const runItem = (item?: CommandItem) => {
    if (!item) return;
    onClose();
    item.onSelect();
  };

  return (
    <div className="cmdk-backdrop" onClick={onClose}>
      <div
        className="cmdk-shell"
        onClick={(e) => e.stopPropagation()}
        onKeyDown={(e) => {
          if (e.key === "Escape") {
            e.preventDefault();
            onClose();
          } else if (e.key === "ArrowDown") {
            e.preventDefault();
            setActiveIdx((i) => (filtered.length ? (i + 1) % filtered.length : 0));
          } else if (e.key === "ArrowUp") {
            e.preventDefault();
            setActiveIdx((i) =>
              filtered.length ? (i - 1 + filtered.length) % filtered.length : 0,
            );
          } else if (e.key === "Enter") {
            e.preventDefault();
            runItem(filtered[activeIdx]);
          }
        }}
      >
        <div className="cmdk-input-row">
          <Search size={17} className="mut" />
          <input
            ref={inputRef}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Jump to view, workspace, tag, snippet, or action…"
            spellCheck={false}
          />
          <kbd className="cmdk-kbd">Esc</kbd>
        </div>

        <div className="cmdk-list">
          {filtered.length === 0 ? (
            <div className="cmdk-empty">No matching commands</div>
          ) : (
            filtered.map((item, idx) => {
              const Icon = item.icon;
              const active = idx === activeIdx;
              const prevGroup = idx > 0 ? filtered[idx - 1].group : null;
              return (
                <div key={item.id}>
                  {item.group !== prevGroup && (
                    <div className="cmdk-group">{item.group}</div>
                  )}
                  <button
                    type="button"
                    className={`cmdk-item${active ? " active" : ""}`}
                    onMouseEnter={() => setActiveIdx(idx)}
                    onClick={() => runItem(item)}
                  >
                    <Icon size={14} className="cmdk-ic" />
                    <span className="truncate">{item.label}</span>
                    <span className="sp" />
                    {item.hint && <span className="cmdk-hint">{item.hint}</span>}
                    {active && <CornerDownLeft size={12} className="mut" />}
                  </button>
                </div>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
}
