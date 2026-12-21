import { memo } from "react";
import { Pin, Sparkles, Star } from "lucide-react";
import { highlightCodeToHtml } from "../../lib/codeHighlight";
import {
  clipTitle,
  detectLanguage,
  detectLinkInfo,
  effectiveKind,
  fallbackTitleFromUrl,
  normalizeUrl,
  parseTableRows,
} from "../../lib/detect";
import { timeAgo } from "../../lib/format";
import { splitHighlight } from "../../lib/search";
import { snippetPreview } from "../../lib/snippet";
import { parseClipSource } from "../../lib/sources";
import type { Clip, Snippet } from "../../lib/types";
import { SourceIcon } from "../icons";
import { LazyClipImage } from "../LazyClipImage";
import { KindBadge } from "../ui";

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
        <span className="swatch-dot" style={{ background: clip.text.trim() }} />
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

export const ClipRow = memo(function ClipRow({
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
  const parsedSource = parseClipSource(clip.sourceApp, clip.sourceWindow);
  return (
    <button
      type="button"
      className={`panel-row${active ? " active" : ""}${clip.pinned ? " pinned" : ""}`}
      onClick={() => onSelect(index)}
      onDoubleClick={() => onPaste(index)}
    >
      <div className="panel-row-top">
        {index < 9 && <span className="slot-kbd">{index + 1}</span>}
        <KindBadge clip={clip} />
        <span className="panel-row-title">
          <Highlighted text={clipTitle(clip)} query={query} />
        </span>
        <span className="panel-row-time">{timeAgo(clip.lastUsedAt)}</span>
      </div>
      <ClipRowPreview clip={clip} query={query} />
      <div className="panel-row-meta">
        {parsedSource && (
          <span className="meta-chip" title={parsedSource.tooltip}>
            <SourceIcon category={parsedSource.category} size={11} />{" "}
            {parsedSource.chipLabel}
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

export const SnippetRow = memo(function SnippetRow({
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
        {index < 9 && <span className="slot-kbd">{index + 1}</span>}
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
