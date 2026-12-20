import {
  ArrowUpDown,
  Layers,
  LayoutGrid,
  Lock,
  Search,
  Settings,
  SunMoon,
  Table2,
  X,
  Zap,
} from "lucide-react";
import { formatHotkey } from "../../lib/format";
import type { SortMode } from "../../lib/search";
import type { SpecialView } from "./LibrarySidebar";

export function LibraryHeader({
  hotkey,
  specialView,
  query,
  sort,
  layout,
  groupByType,
  onQueryChange,
  onSortChange,
  onLayoutChange,
  onToggleGroupByType,
  onOpenQuickPanel,
  onCycleTheme,
  onOpenImportExport,
  onOpenSettings,
}: {
  hotkey: string;
  specialView: SpecialView;
  query: string;
  sort: SortMode;
  layout: "cards" | "table";
  groupByType: boolean;
  onQueryChange: (q: string) => void;
  onSortChange: (s: SortMode) => void;
  onLayoutChange: (l: "cards" | "table") => void;
  onToggleGroupByType: () => void;
  onOpenQuickPanel: () => void;
  onCycleTheme: () => void;
  onOpenImportExport: () => void;
  onOpenSettings: () => void;
}) {
  return (
    <header className="lib-head">
      {specialView !== "vault" ? (
        <>
          <div className="search-box">
            <Search size={17} className="search-ic" />
            <input
              value={query}
              onChange={(e) => onQueryChange(e.target.value)}
              placeholder="Search clips, text, tags, apps…"
              spellCheck={false}
              autoComplete="off"
            />
            {query && (
              <button
                type="button"
                className="icon-btn tiny"
                onClick={() => onQueryChange("")}
                aria-label="Clear search"
              >
                <X size={14} />
              </button>
            )}
          </div>

          <select
            className="mini-select sort-select"
            value={sort}
            onChange={(e) => onSortChange(e.target.value as SortMode)}
            title="Sort clips"
          >
            <option value="recent">Recent</option>
            <option value="oldest">Oldest</option>
            <option value="used">Most used</option>
            <option value="az">A → Z</option>
          </select>

          <button
            type="button"
            className={`group-toggle${groupByType ? " on" : ""}`}
            onClick={onToggleGroupByType}
            title="Group clips by type (Clips board, Links deck, Media bin…)"
            aria-pressed={groupByType}
          >
            <Layers size={14} />
            <span>By type</span>
          </button>

          <div className="segmented">
            <button
              type="button"
              className={layout === "cards" ? "on" : ""}
              onClick={() => onLayoutChange("cards")}
              title="Card view"
            >
              <LayoutGrid size={15} />
            </button>
            <button
              type="button"
              className={layout === "table" ? "on" : ""}
              onClick={() => onLayoutChange("table")}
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

      <button
        type="button"
        className="btn pri"
        onClick={onOpenQuickPanel}
        title={`Open Quick Panel (${formatHotkey(hotkey)})`}
      >
        <Zap size={15} /> Quick Panel
      </button>
      <button type="button" className="icon-btn" onClick={onCycleTheme} title="Cycle theme">
        <SunMoon size={16} />
      </button>
      <button
        type="button"
        className="icon-btn"
        onClick={onOpenImportExport}
        title="Import & Export"
      >
        <ArrowUpDown size={16} />
      </button>
      <button
        type="button"
        className="icon-btn"
        onClick={onOpenSettings}
        title="Settings"
      >
        <Settings size={16} />
      </button>
    </header>
  );
}
