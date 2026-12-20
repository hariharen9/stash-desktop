import { useState } from "react";
import {
  ArrowUpDown,
  ChevronDown,
  ChevronRight,
  FolderKanban,
  HelpCircle,
  Lock,
  Pencil,
  Settings,
  Sparkles,
  X,
} from "lucide-react";
import pkg from "../../../package.json";
import { openUrl } from "../../lib/api";
import type { SmartSourceGroup } from "../../lib/sources";
import {
  FILTER_LIST,
  type VaultStatus,
  type ViewFilter,
  type Workspace,
} from "../../lib/types";
import { FilterIcon, SourceIcon } from "../icons";
import { TagPill } from "../ui";

export type SpecialView = "snippets" | "vault" | null;

export function LibrarySidebar({
  specialView,
  filter,
  tag,
  source,
  subSource,
  workspace,
  filterCounts,
  snippetsCount,
  tagCounts,
  sourceGroups,
  workspaces,
  workspaceCounts,
  vaultStatus,
  onSelectFilter,
  onSelectSpecialView,
  onSelectTag,
  onRenameTag,
  onDeleteTag,
  onSelectSource,
  onSelectWorkspace,
  onNewWorkspace,
  onRenameWorkspace,
  onDeleteWorkspace,
  onOpenSettings,
  onOpenHelp,
  onOpenImportExport,
}: {
  specialView: SpecialView;
  filter: ViewFilter;
  tag: string | null;
  source: string | null;
  subSource: string | null;
  workspace: string | null;
  filterCounts: Partial<Record<ViewFilter, number>>;
  snippetsCount: number;
  tagCounts: Array<{ tag: string; count: number }>;
  sourceGroups: SmartSourceGroup[];
  workspaces: Workspace[];
  workspaceCounts: Map<string, number>;
  vaultStatus: VaultStatus;
  onSelectFilter: (f: ViewFilter) => void;
  onSelectSpecialView: (view: SpecialView) => void;
  onSelectTag: (t: string) => void;
  onRenameTag: (tag: string) => void;
  onDeleteTag: (tag: string) => void;
  onSelectSource: (appKey: string, subKey?: string | null) => void;
  onSelectWorkspace: (id: string) => void;
  onNewWorkspace: () => void;
  onRenameWorkspace: (w: Workspace) => void;
  onDeleteWorkspace: (w: Workspace) => void;
  onOpenSettings: () => void;
  onOpenHelp: () => void;
  onOpenImportExport: () => void;
}) {
  return (
    <aside className="sidebar">
      <div className="side-brand">
        <span className="logo">Stash</span>
        <span className="side-badge">DESKTOP</span>
      </div>
      <p className="side-tag">save it, find it.</p>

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
              onClick={() => onSelectFilter(f.id)}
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
          onClick={() => onSelectSpecialView("snippets")}
        >
          <span className="side-item-label">
            <Sparkles size={15} color="#f08c00" />
            Snippets
          </span>
          <span className="side-count">{snippetsCount}</span>
        </button>
      </nav>

      {tagCounts.length > 0 && (
        <TagSection
          tagCounts={tagCounts}
          activeTag={tag}
          onSelectTag={onSelectTag}
          onRenameTag={onRenameTag}
          onDeleteTag={onDeleteTag}
        />
      )}

      {sourceGroups.length > 0 && (
        <SourceSection
          sourceGroups={sourceGroups}
          activeSource={source}
          activeSubSource={subSource}
          onSelectSource={onSelectSource}
        />
      )}

      <div className="side-sec">
        <div className="side-sec-head">
          <span>Workspaces</span>
          <button
            type="button"
            className="side-add"
            onClick={onNewWorkspace}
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
                  onClick={() => onSelectWorkspace(w.id)}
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
                    onRenameWorkspace(w);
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
                    onDeleteWorkspace(w);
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
          onClick={() => onSelectSpecialView("vault")}
          title="Encrypted Vault"
        >
          <span className="row gap-6">
            <Lock size={14} />
            <span>Encrypted Vault</span>
          </span>
          <span className="side-count">
            {!vaultStatus.exists
              ? "Set up"
              : vaultStatus.unlocked
                ? `${vaultStatus.itemCount} items`
                : "Locked"}
          </span>
        </button>
      </div>

      <div className="side-foot">
        <button type="button" className="btn tiny" onClick={onOpenSettings}>
          <Settings size={14} /> Settings
        </button>
        <button type="button" className="btn tiny" onClick={onOpenHelp}>
          <HelpCircle size={14} /> Shortcuts
        </button>
        <button type="button" className="btn tiny" onClick={onOpenImportExport}>
          <ArrowUpDown size={14} /> Import / Export
        </button>
      </div>
      <div className="side-credit">
        <span>v{pkg.version}</span>
        <span>·</span>
        <button
          type="button"
          className="side-credit-link"
          onClick={() => void openUrl("https://hariharen.space")}
          title="Visit hariharen.space"
        >
          <span className="side-credit-by">by</span>{" "}
          <span className="creator-mark">Hariharen</span>
        </button>
      </div>
    </aside>
  );
}

function TagSection({
  tagCounts,
  activeTag,
  onSelectTag,
  onRenameTag,
  onDeleteTag,
}: {
  tagCounts: Array<{ tag: string; count: number }>;
  activeTag: string | null;
  onSelectTag: (t: string) => void;
  onRenameTag: (t: string) => void;
  onDeleteTag: (t: string) => void;
}) {
  const [expanded, setExpanded] = useState(false);
  const visible = expanded ? tagCounts : tagCounts.slice(0, 14);
  return (
    <div className="side-sec">
      <div className="side-sec-head">
        <span>Tags</span>
        <span className="row gap-6">
          <span className="mut small">{tagCounts.length}</span>
          {tagCounts.length > 14 && (
            <button
              type="button"
              className="side-add"
              onClick={() => setExpanded((v) => !v)}
            >
              {expanded ? "Less" : "All"}
            </button>
          )}
        </span>
      </div>
      <div className="side-tags">
        {visible.map(({ tag: t, count }) => (
          <div key={t} className={`side-ws-row${activeTag === t ? " on" : ""}`}>
            <button
              type="button"
              className={`side-tag${activeTag === t ? " on" : ""}`}
              onClick={() => onSelectTag(t)}
            >
              <TagPill tag={t} active={activeTag === t} />
              <span className="side-count">{count}</span>
            </button>
            <button
              type="button"
              className="side-mini"
              title={`Rename #${t}`}
              onClick={(e) => {
                e.stopPropagation();
                onRenameTag(t);
              }}
            >
              <Pencil size={12} />
            </button>
            <button
              type="button"
              className="side-mini"
              title={`Delete #${t} from all clips`}
              onClick={(e) => {
                e.stopPropagation();
                onDeleteTag(t);
              }}
            >
              <X size={12} />
            </button>
          </div>
        ))}
      </div>
    </div>
  );
}

function SourceSection({
  sourceGroups,
  activeSource,
  activeSubSource,
  onSelectSource,
}: {
  sourceGroups: SmartSourceGroup[];
  activeSource: string | null;
  activeSubSource: string | null;
  onSelectSource: (appKey: string, subKey?: string | null) => void;
}) {
  const [expandedApps, setExpandedApps] = useState<Set<string>>(() => new Set());
  const [showAll, setShowAll] = useState(false);

  const toggleExpand = (appKey: string) => {
    setExpandedApps((prev) => {
      const next = new Set(prev);
      if (next.has(appKey)) next.delete(appKey);
      else next.add(appKey);
      return next;
    });
  };

  const visible = showAll ? sourceGroups : sourceGroups.slice(0, 10);

  return (
    <div className="side-sec">
      <div className="side-sec-head">
        <span>Sources</span>
        <span className="row gap-6">
          <span className="mut small">{sourceGroups.length}</span>
          {sourceGroups.length > 10 && (
            <button
              type="button"
              className="side-add"
              onClick={() => setShowAll((v) => !v)}
            >
              {showAll ? "Less" : "All"}
            </button>
          )}
        </span>
      </div>
      <div className="side-tags">
        {visible.map((group) => {
          const isAppActive = activeSource === group.appKey && !activeSubSource;
          const isExpanded =
            group.subs.length > 0 &&
            (expandedApps.has(group.appKey) || activeSource === group.appKey);
          return (
            <div key={group.appKey} className="side-source-group">
              <div className={`side-ws-row${isAppActive ? " on" : ""}`}>
                <button
                  type="button"
                  className={`side-source${isAppActive ? " on" : ""}`}
                  onClick={() => onSelectSource(group.appKey, null)}
                >
                  <span className="truncate side-item-label">
                    <SourceIcon category={group.category} size={13} />
                    {group.appName}
                  </span>
                  <span className="side-count">{group.count}</span>
                </button>
                {group.subs.length > 0 ? (
                  <button
                    type="button"
                    className="side-mini side-chevron-slot"
                    title={isExpanded ? "Hide sub-sources" : "Show sub-sources"}
                    onClick={(e) => {
                      e.stopPropagation();
                      toggleExpand(group.appKey);
                    }}
                  >
                    {isExpanded ? <ChevronDown size={12} /> : <ChevronRight size={12} />}
                  </button>
                ) : (
                  <span className="side-chevron-slot" aria-hidden="true" />
                )}
              </div>
              {isExpanded && (
                <div className="side-subsources">
                  {group.subs.map((sub) => {
                    const isSubActive =
                      activeSource === group.appKey && activeSubSource === sub.key;
                    return (
                      <button
                        key={sub.key}
                        type="button"
                        className={`side-subsource${isSubActive ? " on" : ""}`}
                        onClick={() => onSelectSource(group.appKey, sub.key)}
                        title={`${group.appName} · ${sub.label}`}
                      >
                        <span className="truncate side-item-label">
                          <SourceIcon category={sub.category} size={11} />
                          {sub.label}
                        </span>
                        <span className="side-count">{sub.count}</span>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
