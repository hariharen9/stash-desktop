import { memo, useMemo, useState } from "react";
import { api } from "../../lib/api";
import {
  AlarmClock,
  ArrowUpRight,
  CheckSquare,
  Copy,
  FolderKanban,
  Pencil,
  Pin,
  RotateCcw,
  Star,
  Trash2,
} from "lucide-react";
import { effectiveKind } from "../../lib/detect";
import {
  colorToHex,
  colorToHsl,
  colorToRgb,
  isLightHex,
  timeAgo,
} from "../../lib/format";
import { parseClipSource } from "../../lib/sources";
import { analyzeSmartClip, type SmartClipAnalysis } from "../../lib/smartClip";
import { STATUS_LIST, type Clip } from "../../lib/types";
import { ClipPreview } from "../ClipPreview";
import { SourceIcon, StatusIcon } from "../icons";
import { KindBadge, TagPill } from "../ui";

const CHECKBOX_RE = /^- \[( |x|X)\]\s+/gm;

function getChecklistProgress(text: string): { done: number; total: number } | null {
  const matches = [...text.matchAll(CHECKBOX_RE)];
  if (matches.length < 2) return null;
  const done = matches.filter((m) => m[1].toLowerCase() === "x").length;
  return { done, total: matches.length };
}

function getBentoClasses(clip: Clip, kind: string, smart: SmartClipAnalysis | null): string {
  const classes = [`bento-kind-${kind}`];

  if (smart) {
    classes.push(`bento-smart-${smart.type}`);
    if (
      ["uuid", "ip", "cron", "email", "phone", "datetime", "coords", "regex", "semver"].includes(
        smart.type,
      )
    ) {
      classes.push("bento-compact", "bento-span-3");
      return classes.join(" ");
    }
    if (smart.type === "env") {
      classes.push(smart.data.length >= 4 ? "bento-span-6" : "bento-span-4");
      return classes.join(" ");
    }
    if (smart.type === "command") {
      classes.push(smart.data.command.length > 52 ? "bento-span-6" : "bento-span-4");
      return classes.join(" ");
    }
    if (smart.type === "jwt") {
      classes.push("bento-span-6");
      return classes.join(" ");
    }
    if (smart.type === "markdown") {
      const len = clip.text.trim().length;
      classes.push(len > 360 ? "bento-span-6" : "bento-span-4");
      return classes.join(" ");
    }
  }

  if (kind === "color") {
    classes.push("bento-compact", "bento-span-3");
  } else if (kind === "files") {
    classes.push("bento-compact", "bento-span-4");
  } else if (kind === "table") {
    const firstRowCols = (clip.text.split("\n")[0] ?? "").split(/\t|,/).length;
    classes.push("bento-wide", firstRowCols >= 5 ? "bento-span-8" : "bento-span-6");
  } else if (kind === "image") {
    const w = clip.imageWidth ?? 0;
    const h = clip.imageHeight ?? 0;
    if (w > 0 && h > 0 && w / h >= 1.45) {
      classes.push("bento-featured", "bento-span-6");
    } else if (w > 0 && h > 0 && w / h >= 1.15) {
      classes.push("bento-featured", "bento-span-5");
    } else {
      classes.push("bento-span-4");
    }
  } else if (kind === "code") {
    const lines = clip.text.split("\n");
    const maxLine = lines.reduce((m, l) => Math.max(m, l.length), 0);
    if (lines.length >= 6 || maxLine > 48) {
      classes.push("bento-wide", "bento-span-6");
    } else {
      classes.push("bento-span-4");
    }
  } else if (kind === "link") {
    const hasThumb = Boolean(clip.thumbnailUrl);
    const hasDesc = Boolean(clip.description && clip.description.trim().length > 0);
    if (hasThumb && hasDesc) {
      classes.push("bento-featured", "bento-span-4");
    } else if (hasDesc || hasThumb) {
      classes.push("bento-rich", "bento-span-4");
    } else {
      classes.push("bento-compact", "bento-span-3");
    }
  } else {
    const checklist = getChecklistProgress(clip.text);
    if (checklist) {
      classes.push("bento-todo", "bento-span-4");
    } else {
      const len = clip.text.trim().length;
      const lines = clip.text.split("\n").length;
      if (len <= 140 && lines <= 3) {
        classes.push("bento-compact", "bento-span-3");
      } else if (len > 360 || lines > 9) {
        classes.push("bento-wide", "bento-span-6");
      } else {
        classes.push("bento-span-4");
      }
    }
  }

  return classes.join(" ");
}

export const ClipCard = memo(function ClipCard({
  clip,
  query,
  workspaceName,
  selected = false,
  selectionMode = false,
  onToggleSelect,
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
  selected?: boolean;
  selectionMode?: boolean;
  onToggleSelect?: (clip: Clip) => void;
  onOpen: (clip: Clip) => void;
  onCopy: (clip: Clip) => void;
  onPin: (clip: Clip) => void;
  onSave: (clip: Clip) => void;
  onTrash: (clip: Clip) => void;
  onOpenUrl: (clip: Clip) => void;
  onTagClick: (tag: string) => void;
  onSourceClick: (appKey: string, subKey?: string | null) => void;
  onToggleCheckbox: (clip: Clip, lineIndex: number) => void;
}) {
  const kind = effectiveKind(clip);
  const parsedSource = parseClipSource(clip.sourceApp, clip.sourceWindow);
  const statusInfo = STATUS_LIST.find((s) => s.value === clip.status);
  const snoozedFuture =
    clip.snoozedUntil != null && clip.snoozedUntil > 0 && clip.snoozedUntil > Date.now();
  const snoozeDue =
    clip.snoozedUntil != null && clip.snoozedUntil > 0 && clip.snoozedUntil <= Date.now();
  const hasSecondaryPills = Boolean(
    statusInfo || clip.saved || snoozedFuture || snoozeDue || workspaceName,
  );

  const smart = useMemo(
    () => analyzeSmartClip(clip),
    [clip.kind, clip.text, clip.sensitive],
  );
  const bentoClasses = useMemo(() => getBentoClasses(clip, kind, smart), [clip, kind, smart]);
  const checklist = useMemo(
    () => (kind === "text" ? getChecklistProgress(clip.text) : null),
    [kind, clip.text],
  );

  const colorInfo = useMemo(() => {
    if (kind !== "color") return null;
    const raw = clip.text.trim();
    const hex = colorToHex(raw);
    if (!hex) return null;
    const rgb = colorToRgb(raw);
    const hsl = colorToHsl(raw);
    return {
      hex: hex.toUpperCase(),
      rgb,
      hsl,
      ink: isLightHex(hex) ? "#161616" : "#fffdf6",
    };
  }, [kind, clip.text]);

  const [copiedColor, setCopiedColor] = useState<string | null>(null);
  const [dragging, setDragging] = useState(false);
  const [ocrOpen, setOcrOpen] = useState(false);

  const copyColorValue = (label: string, val: string) => {
    void api.copyText(val);
    setCopiedColor(label);
    window.setTimeout(() => setCopiedColor((c) => (c === label ? null : c)), 1200);
  };

  const handleDragStart = (e: React.DragEvent<HTMLElement>) => {
    setDragging(true);
    const dt = e.dataTransfer;
    dt.effectAllowed = "copy";
    if (kind === "files" && clip.files?.length) {
      const uris = clip.files
        .map((p) => (p.startsWith("file://") ? p : `file:///${p.replace(/\\/g, "/").replace(/^\/+/, "")}`))
        .join("\n");
      dt.setData("text/uri-list", uris);
      dt.setData("text/plain", clip.files.join("\n"));
    } else if (kind === "link") {
      const url = clip.text.trim();
      dt.setData("text/uri-list", url);
      dt.setData("text/plain", url);
    } else if (kind === "image") {
      if (clip.thumbData) {
        const name = (clip.title || "stash-image").replace(/[^a-z0-9._-]+/gi, "-") + ".png";
        dt.setData("DownloadURL", `image/png:${name}:${clip.thumbData}`);
      }
      if (clip.ocrText) dt.setData("text/plain", clip.ocrText);
    } else {
      dt.setData("text/plain", clip.text);
      if (clip.html) dt.setData("text/html", clip.html);
    }
  };

  return (
    <article
      draggable
      onDragStart={handleDragStart}
      onDragEnd={() => setDragging(false)}
      className={`card clip-card ${bentoClasses}${clip.pinned ? " pinned" : ""}${clip.sensitive ? " sensitive" : ""}${selected ? " selected" : ""}${dragging ? " dragging" : ""}`}
      tabIndex={0}
      onClick={(e) => {
        if ((e.shiftKey || selectionMode) && onToggleSelect) {
          onToggleSelect(clip);
          return;
        }
        onOpen(clip);
      }}
      onKeyDown={(e) => {
        if (e.key === "Enter") onOpen(clip);
      }}
    >
      {/* Live full-bleed color banner for color clips */}
      {colorInfo && (
        <div
          className="bento-color-banner"
          style={{ background: colorInfo.hex, color: colorInfo.ink }}
        >
          <span className="bento-color-hex mono">{colorInfo.hex}</span>
          {onToggleSelect && (
            <input
              type="checkbox"
              className="select-check"
              checked={selected}
              aria-label={`Select color ${colorInfo.hex}`}
              onClick={(e) => e.stopPropagation()}
              onChange={() => onToggleSelect(clip)}
            />
          )}
        </div>
      )}

      {/* Primary single-line header (no awkward pill wrapping) */}
      <div className="clip-card-top">
        {!colorInfo && onToggleSelect && (
          <input
            type="checkbox"
            className="select-check"
            checked={selected}
            aria-label={`Select clip ${clip.title ?? clip.id}`}
            onClick={(e) => e.stopPropagation()}
            onChange={() => onToggleSelect(clip)}
          />
        )}
        <KindBadge clip={clip} />
        {smart && (
          <span
            className="sc-type-pill"
            style={{ background: smart.color, color: "#161616" }}
          >
            {smart.label}
          </span>
        )}
        {checklist && (
          <span className="bento-todo-badge">
            <CheckSquare size={10} /> {checklist.done}/{checklist.total}
          </span>
        )}
        <span className="sp" />
        <span className="mut small clip-card-time">{timeAgo(clip.lastUsedAt)}</span>
        {clip.useCount > 1 && (
          <span className="use-pill" title={`Copied ${clip.useCount} times`}>
            ×{clip.useCount}
          </span>
        )}
      </div>

      {/* Optional secondary badges row */}
      {hasSecondaryPills && (
        <div className="clip-card-badges">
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
        </div>
      )}

      {/* Checklist progress bar */}
      {checklist && (
        <div className="bento-todo-bar" aria-hidden="true">
          <div
            className="bento-todo-fill"
            style={{ width: `${Math.round((checklist.done / checklist.total) * 100)}%` }}
          />
        </div>
      )}

      {/* Dynamic content area */}
      <div className="clip-card-content">
        {colorInfo ? (
          <div className="bento-color-values">
            <button
              type="button"
              className="color-copy-chip mono"
              title="Copy HEX"
              onClick={(e) => {
                e.stopPropagation();
                copyColorValue("hex", colorInfo.hex);
              }}
            >
              <span>HEX</span>
              <strong>{copiedColor === "hex" ? "Copied!" : colorInfo.hex}</strong>
            </button>
            {colorInfo.rgb && (
              <button
                type="button"
                className="color-copy-chip mono"
                title="Copy RGB"
                onClick={(e) => {
                  e.stopPropagation();
                  copyColorValue("rgb", colorInfo.rgb!);
                }}
              >
                <span>RGB</span>
                <strong>{copiedColor === "rgb" ? "Copied!" : colorInfo.rgb}</strong>
              </button>
            )}
            {colorInfo.hsl && (
              <button
                type="button"
                className="color-copy-chip mono"
                title="Copy HSL"
                onClick={(e) => {
                  e.stopPropagation();
                  copyColorValue("hsl", colorInfo.hsl!);
                }}
              >
                <span>HSL</span>
                <strong>{copiedColor === "hsl" ? "Copied!" : colorInfo.hsl}</strong>
              </button>
            )}
          </div>
        ) : (
          <ClipPreview
            clip={clip}
            query={query}
            compact
            ocrOpen={kind === "image" ? ocrOpen : undefined}
            onToggleCheckbox={(idx) => onToggleCheckbox(clip, idx)}
          />
        )}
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
        {parsedSource && (
          <button
            type="button"
            className="meta-chip clickable"
            title={parsedSource.tooltip}
            onClick={(e) => {
              e.stopPropagation();
              onSourceClick(parsedSource.appKey, parsedSource.subKey ?? null);
            }}
          >
            <SourceIcon category={parsedSource.category} size={11} />{" "}
            {parsedSource.chipLabel}
          </button>
        )}
        {clip.tags.slice(0, colorInfo ? 3 : 5).map((t) => (
          <TagPill key={t} tag={t} onClick={() => onTagClick(t)} />
        ))}
        {kind === "image" && clip.ocrText && (
          <button
            type="button"
            className={`ocr-toggle ocr-meta-btn${ocrOpen ? " on" : ""}`}
            title={ocrOpen ? "Hide extracted OCR text" : "Show extracted OCR text"}
            onClick={(e) => {
              e.stopPropagation();
              setOcrOpen((v) => !v);
            }}
          >
            <span className="ocr-label">OCR</span>
            <span>{ocrOpen ? "Hide" : "Text"}</span>
          </button>
        )}
        {clip.tags.length > (colorInfo ? 3 : 5) && (
          <span className="mut small">+{clip.tags.length - (colorInfo ? 3 : 5)}</span>
        )}
      </div>

      <div className="clip-card-actions">
        {clip.trashedAt ? (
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
