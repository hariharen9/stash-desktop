import { useEffect, useMemo, useState } from "react";
import {
  ArrowUpRight,
  Check,
  Eye,
  EyeOff,
  FileText,
  Folder,
  FolderOpen,
  Loader2,
  Lock,
  Timer,
} from "lucide-react";
import { api, openFilePath, revealFilePath } from "../lib/api";
import { useInView } from "../hooks/useInView";
import { highlightCodeToHtml } from "../lib/codeHighlight";
import { getClipThumbnail } from "../lib/thumbnails";
import {
  detectLanguage,
  detectLinkInfo,
  effectiveKind,
  fallbackTitleFromUrl,
  formatDuration,
  normalizeUrl,
  parseTableRows,
} from "../lib/detect";
import { colorToHex } from "../lib/format";
import { splitHighlight } from "../lib/search";
import { analyzeSmartClip, type SmartClipAnalysis } from "../lib/smartClip";
import type { Clip } from "../lib/types";
import { LinkKindIcon } from "./icons";
import { SmartClipCardPreview } from "./SmartClipCardPreview";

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

function ChecklistText({
  text,
  query,
  onToggleCheckbox,
}: {
  text: string;
  query: string;
  onToggleCheckbox?: (lineIndex: number) => void;
}) {
  const lines = text.split("\n");
  const hasChecklist = lines.some((l) => /^- \[[ xX]\]/.test(l));
  if (!hasChecklist) {
    return (
      <div className="clip-text">
        <Highlighted text={text} query={query} />
      </div>
    );
  }
  return (
    <div className="checklist">
      {lines.map((line, i) => {
        const m = line.match(/^- \[([ xX])\]\s?(.*)$/);
        if (!m) {
          return (
            <div key={i} className="checklist-line plain">
              <Highlighted text={line} query={query} />
            </div>
          );
        }
        const checked = m[1].toLowerCase() === "x";
        return (
          <button
            key={i}
            type="button"
            className={`checklist-line${checked ? " done" : ""}`}
            onClick={(e) => {
              e.stopPropagation();
              onToggleCheckbox?.(i);
            }}
            disabled={!onToggleCheckbox}
          >
            <span className={`checkbox${checked ? " checked" : ""}`}>
              {checked && <Check size={12} strokeWidth={3.2} color="#161616" />}
            </span>
            <span className="checklist-label">
              <Highlighted text={m[2]} query={query} />
            </span>
          </button>
        );
      })}
    </div>
  );
}

function TablePreview({
  text,
  query,
  compact,
}: {
  text: string;
  query: string;
  compact?: boolean;
}) {
  const rows = parseTableRows(text);
  if (rows.length === 0) {
    return <div className="clip-text">{text}</div>;
  }
  const [head, ...body] = rows;
  return (
    <div className={`table-preview${compact ? " compact" : ""}`}>
      <table>
        <thead>
          <tr>
            {head.map((cell, i) => (
              <th key={i}>
                <Highlighted text={cell || " "} query={query} />
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {body.map((row, r) => (
            <tr key={r}>
              {row.map((cell, c) => (
                <td key={c}>
                  <Highlighted text={cell} query={query} />
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
      <div className="table-caption">
        {body.length} row{body.length === 1 ? "" : "s"} · {head.length} col
        {head.length === 1 ? "" : "s"}
      </div>
    </div>
  );
}

function FilesPreview({
  files,
  compact,
}: {
  files: string[];
  compact?: boolean;
}) {
  const list = files ?? [];
  const [err, setErr] = useState<string | null>(null);
  if (list.length === 0) {
    return <div className="clip-text">No files</div>;
  }
  const runFileAction = async (fn: () => Promise<void>) => {
    setErr(null);
    try {
      await fn();
    } catch (e) {
      setErr(String(e));
    }
  };
  return (
    <div className={`files-preview${compact ? " compact" : ""}`}>
      {list.map((path, i) => {
        const parts = path.split(/[\\/]/);
        const name = parts[parts.length - 1] || path;
        const dir = parts.slice(0, -1).join("\\");
        const isDir = !/\.[a-z0-9]{1,8}$/i.test(name);
        return (
          <div className="file-row" key={`${path}-${i}`}>
            {isDir ? <Folder size={15} /> : <FileText size={15} />}
            <div className="file-info">
              <span className="file-name">{name}</span>
              {dir && <span className="file-dir mono small">{dir}</span>}
            </div>
            <div className="file-actions">
              <button
                type="button"
                className="btn tiny"
                title="Open file"
                onClick={(e) => {
                  e.stopPropagation();
                  void runFileAction(() => openFilePath(path));
                }}
              >
                <ArrowUpRight size={12} /> {!compact && "Open"}
              </button>
              <button
                type="button"
                className="btn tiny"
                title="Show in folder"
                onClick={(e) => {
                  e.stopPropagation();
                  void runFileAction(() => revealFilePath(path));
                }}
              >
                <FolderOpen size={12} /> {!compact && "Reveal"}
              </button>
            </div>
          </div>
        );
      })}
      {err && <div className="file-err">{err}</div>}
      {list.length > 1 && (
        <div className="table-caption">{list.length} items copied together</div>
      )}
    </div>
  );
}

export function ClipPreview({
  clip,
  query = "",
  compact = false,
  ocrOpen: controlledOcrOpen,
  smart: precomputedSmart,
  onToggleCheckbox,
}: {
  clip: Clip;
  query?: string;
  compact?: boolean;
  ocrOpen?: boolean;
  smart?: SmartClipAnalysis | null;
  onToggleCheckbox?: (lineIndex: number) => void;
}) {
  const kind = effectiveKind(clip);
  const [revealed, setRevealed] = useState(false);
  const [ocrOpen, setOcrOpen] = useState(false);
  const [ocrCopied, setOcrCopied] = useState(false);
  const [thumbSrc, setThumbSrc] = useState<string | null>(clip.thumbData ?? null);
  const [fullImage, setFullImage] = useState<string | null>(null);
  const [jsonMode, setJsonMode] = useState<"raw" | "pretty" | "min">("raw");
  const [jsonCopied, setJsonCopied] = useState(false);
  const [setImgNode, imgInView] = useInView<HTMLDivElement>();

  const smart = useMemo(
    () => (precomputedSmart !== undefined ? precomputedSmart : analyzeSmartClip(clip)),
    [precomputedSmart, clip.id, clip.kind, clip.text, clip.sensitive],
  );

  const displayedCodeText = useMemo(() => {
    if (kind !== "code") return clip.text;
    if (smart?.type === "json" && jsonMode !== "raw") {
      try {
        const parsed = JSON.parse(clip.text);
        return jsonMode === "pretty"
          ? JSON.stringify(parsed, null, 2)
          : JSON.stringify(parsed);
      } catch {
        return clip.text;
      }
    }
    return clip.text;
  }, [kind, clip.text, smart?.type, jsonMode]);

  const highlightedCode = useMemo(() => {
    if (kind !== "code") return null;
    const lang = detectLanguage(displayedCodeText);
    return { lang, html: highlightCodeToHtml(displayedCodeText, lang, query) };
  }, [kind, displayedCodeText, query]);

  useEffect(() => {
    setRevealed(false);
    setOcrOpen(false);
    setOcrCopied(false);
    setThumbSrc(clip.thumbData ?? null);
    setFullImage(null);
    setJsonMode("raw");
    setJsonCopied(false);
  }, [clip.id]);

  // Thumbnails are omitted from list payloads and fetched only when visible.
  useEffect(() => {
    if (kind !== "image" || !imgInView || thumbSrc || fullImage) return;
    let cancelled = false;
    void getClipThumbnail(clip.id).then((url) => {
      if (cancelled) return;
      if (url) {
        setThumbSrc(url);
        return;
      }
      void api.getClipImage(clip.id).then((full) => {
        if (!cancelled) setFullImage(full);
      });
    });
    return () => {
      cancelled = true;
    };
  }, [kind, clip.id, imgInView, thumbSrc, fullImage]);

  if (clip.sensitive && !revealed) {
    return (
      <div className="sensitive-box">
        <div className="sensitive-label">
          <Lock size={14} /> Sensitive content hidden
        </div>
        <div className="sensitive-mask">
          ••••••••••••••••••••••••••••
        </div>
        <button
          type="button"
          className="btn tiny"
          onClick={(e) => {
            e.stopPropagation();
            setRevealed(true);
          }}
        >
          <Eye size={13} /> Reveal
        </button>
      </div>
    );
  }

  if (kind === "image") {
    const src = clip.thumbData ?? thumbSrc ?? fullImage;
    return (
      <div ref={setImgNode} className={`clip-image${compact ? " compact" : ""}`}>
        {src ? (
          <img
            src={src}
            alt={clip.title || clip.note || "Image clip"}
            loading="lazy"
            decoding="async"
          />
        ) : (
          <div className="image-placeholder">Loading image…</div>
        )}
        {clip.ocrText && (
          compact ? (
            controlledOcrOpen !== undefined ? (
              controlledOcrOpen && (
                <div className="ocr-collapsible">
                  <div className="ocr-caption">
                    <span>
                      <Highlighted text={clip.ocrText} query={query} />
                    </span>
                    <button
                      type="button"
                      className="ocr-copy-btn"
                      onClick={(e) => {
                        e.stopPropagation();
                        void api.copyText(clip.ocrText ?? "");
                        setOcrCopied(true);
                        window.setTimeout(() => setOcrCopied(false), 1200);
                      }}
                    >
                      {ocrCopied ? "Copied" : "Copy"}
                    </button>
                  </div>
                </div>
              )
            ) : (
              <div className="ocr-collapsible">
                <div className="ocr-toggle-bar">
                  <button
                    type="button"
                    className={`ocr-toggle${ocrOpen ? " on" : ""}`}
                    onClick={(e) => {
                      e.stopPropagation();
                      setOcrOpen((v) => !v);
                    }}
                  >
                    <span className="ocr-label">OCR</span>
                    <span>{ocrOpen ? "Hide text" : "Show text"}</span>
                  </button>
                  {ocrOpen && (
                    <button
                      type="button"
                      className="ocr-copy-btn"
                      onClick={(e) => {
                        e.stopPropagation();
                        void api.copyText(clip.ocrText ?? "");
                        setOcrCopied(true);
                        window.setTimeout(() => setOcrCopied(false), 1200);
                      }}
                    >
                      {ocrCopied ? "Copied" : "Copy"}
                    </button>
                  )}
                </div>
                {ocrOpen && (
                  <div className="ocr-caption">
                    <span>
                      <Highlighted text={clip.ocrText} query={query} />
                    </span>
                  </div>
                )}
              </div>
            )
          ) : (
            <div className="ocr-caption">
              <span className="ocr-label">OCR</span>
              <span>
                <Highlighted text={clip.ocrText} query={query} />
              </span>
            </div>
          )
        )}
        {clip.sensitive && (
          <button
            type="button"
            className="btn tiny reveal-again"
            onClick={(e) => {
              e.stopPropagation();
              setRevealed(false);
            }}
          >
            <EyeOff size={13} /> Hide
          </button>
        )}
      </div>
    );
  }

  if (kind === "files") {
    return <FilesPreview files={clip.files ?? []} compact={compact} />;
  }

  if (kind === "table") {
    return <TablePreview text={clip.text} query={query} compact={compact} />;
  }

  if (kind === "color") {
    const hex = colorToHex(clip.text) ?? "#ffd93d";
    return (
      <div className="clip-color">
        <div className="color-swatch" style={{ background: hex }} />
        <div className="color-info">
          <code className="color-hex">{clip.text.trim()}</code>
          <span className="mut small">{hex.toUpperCase()}</span>
        </div>
      </div>
    );
  }

  if (kind === "link") {
    const url = normalizeUrl(clip.text.trim());
    const info = detectLinkInfo(url);
    const title = clip.title || fallbackTitleFromUrl(url);
    const ytThumb =
      info.kind === "youtube" && info.ytId
        ? `https://i.ytimg.com/vi/${info.ytId}/hqdefault.jpg`
        : null;
    const thumb = clip.thumbnailUrl || ytThumb;
    return (
      <div className={`link-card${compact ? " compact" : ""}`}>
        {thumb && (
          <img
            className="link-thumb"
            src={thumb}
            alt=""
            loading="lazy"
            decoding="async"
            onError={(e) => {
              (e.currentTarget as HTMLImageElement).style.display = "none";
            }}
          />
        )}
        <div className="link-body">
          <div className="row gap-6 wrap">
            <span className="link-kind" style={{ background: info.color }}>
              <LinkKindIcon kind={info.kind} size={11} />
              {info.label}
            </span>
            {clip.faviconUrl && (
              <img
                className="link-favicon"
                src={clip.faviconUrl}
                alt=""
                loading="lazy"
                decoding="async"
                onError={(e) => {
                  (e.currentTarget as HTMLImageElement).style.display = "none";
                }}
              />
            )}
            <span className="mut small mono">
              {clip.siteName || info.host}
            </span>
            {info.ytStart ? (
              <span className="time-badge">
                <Timer size={11} /> {formatDuration(info.ytStart)}
              </span>
            ) : null}
            {clip.loading && (
              <span className="loading-pill">
                <Loader2 size={11} className="spin" /> enriching
              </span>
            )}
          </div>
          <div className="link-title">
            <Highlighted text={title} query={query} />
          </div>
          {clip.description && (
            <div className="link-desc">
              <Highlighted text={clip.description} query={query} />
            </div>
          )}
          <div className="link-url mono small">
            <Highlighted text={url} query={query} />
          </div>
        </div>
      </div>
    );
  }

  if (smart?.type === "markdown") {
    return (
      <SmartClipCardPreview
        analysis={smart}
        compact={compact}
        rawText={clip.text}
      />
    );
  }

  if (kind === "code") {
    const lang = highlightedCode?.lang ?? null;
    const jsonStats =
      smart?.type === "json"
        ? `${smart.data.count} ${smart.data.rootType === "array" ? "items" : "keys"} · depth ${smart.data.depth}${smart.data.minified ? " · minified" : ""}`
        : null;
    return (
      <div className={`code-preview${compact ? " compact" : ""}`}>
        {(lang || jsonStats) && (
          <div className="row gap-6 wrap" style={{ marginBottom: 6 }}>
            {lang && <span className="lang-pill">{lang}</span>}
            {jsonStats && <span className="sc-json-meta mono">{jsonStats}</span>}
            {smart?.type === "json" && (
              <>
                <span className="sp" />
                <button
                  type="button"
                  className="sc-json-btn"
                  title={jsonMode === "pretty" ? "Minify JSON" : "Prettify JSON"}
                  onClick={(e) => {
                    e.stopPropagation();
                    setJsonMode((m) => (m === "pretty" ? "min" : "pretty"));
                  }}
                >
                  {jsonMode === "pretty" ? "Minify" : "Prettify"}
                </button>
                <button
                  type="button"
                  className="sc-json-btn"
                  title="Copy formatted JSON"
                  onClick={(e) => {
                    e.stopPropagation();
                    void api.copyText(displayedCodeText);
                    setJsonCopied(true);
                    window.setTimeout(() => setJsonCopied(false), 1300);
                  }}
                >
                  {jsonCopied ? "Copied" : "Copy"}
                </button>
              </>
            )}
          </div>
        )}
        <pre>
          <code
            className={`hljs${lang ? ` language-${lang}` : ""}`}
            dangerouslySetInnerHTML={{ __html: highlightedCode?.html ?? "" }}
          />
        </pre>
      </div>
    );
  }

  if (smart && smart.type !== "json") {
    return (
      <SmartClipCardPreview
        analysis={smart}
        compact={compact}
        rawText={clip.text}
      />
    );
  }

  return (
    <div className={`clip-text-wrap${compact ? " compact" : ""}`}>
      <ChecklistText
        text={clip.text || clip.note || ""}
        query={query}
        onToggleCheckbox={onToggleCheckbox}
      />
    </div>
  );
}
