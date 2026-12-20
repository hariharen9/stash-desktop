import { useEffect, useMemo, useState } from "react";
import {
  ArrowUpRight,
  ChevronDown,
  ChevronRight,
  Code2,
  Copy,
  FileText,
  Folder,
  FolderOpen,
  Globe,
  Image as ImageIcon,
  Palette,
  Pin,
  StickyNote,
  Table2,
} from "lucide-react";
import { api, openFilePath, revealFilePath } from "../../lib/api";
import { highlightCodeToHtml } from "../../lib/codeHighlight";
import {
  detectLanguage,
  detectLinkInfo,
  effectiveKind,
  fallbackTitleFromUrl,
  normalizeUrl,
  parseTableRows,
} from "../../lib/detect";
import {
  colorToHex,
  colorToRgb,
  isLightHex,
  timeAgo,
} from "../../lib/format";
import { useInView } from "../../hooks/useInView";
import { getClipThumbnail } from "../../lib/thumbnails";
import { analyzeSmartClip } from "../../lib/smartClip";
import type { Clip } from "../../lib/types";
import { LinkKindIcon } from "../icons";
import { SmartClipCardPreview } from "../SmartClipCardPreview";

const CHECKBOX_RE = /^- \[( |x|X)\]\s+/gm;

const KIND_ORDER = [
  "text",
  "link",
  "image",
  "color",
  "code",
  "table",
  "files",
] as const;

type BucketKind = (typeof KIND_ORDER)[number];

const BUCKET_META: Record<
  BucketKind,
  {
    title: string;
    subtitle: string;
    className: string;
    icon: typeof Globe;
  }
> = {
  link: {
    title: "Links Deck",
    subtitle: "Bookmarks & web captures",
    className: "tc-links",
    icon: Globe,
  },
  image: {
    title: "Media Bin",
    subtitle: "Screenshots, diagrams & visuals",
    className: "tc-images",
    icon: ImageIcon,
  },
  color: {
    title: "Palette Strip",
    subtitle: "Saved color swatches",
    className: "tc-colors",
    icon: Palette,
  },
  code: {
    title: "Code Shelf",
    subtitle: "Snippets, JSON & queries",
    className: "tc-code",
    icon: Code2,
  },
  text: {
    title: "Clips Board",
    subtitle: "Thoughts, checklists & smart clips",
    className: "tc-text",
    icon: StickyNote,
  },
  table: {
    title: "Data Ledger",
    subtitle: "Structured rows & spreadsheets",
    className: "tc-tables",
    icon: Table2,
  },
  files: {
    title: "File Crate",
    subtitle: "Copied files & folders",
    className: "tc-files",
    icon: Folder,
  },
};

function MediaBinTile({
  clip,
  onOpen,
  onCopy,
}: {
  clip: Clip;
  onOpen: (clip: Clip) => void;
  onCopy: (clip: Clip) => void;
}) {
  const [setRef, inView] = useInView<HTMLButtonElement>();
  const [src, setSrc] = useState<string | null>(clip.thumbData ?? null);

  useEffect(() => {
    setSrc(clip.thumbData ?? null);
  }, [clip.id, clip.thumbData]);

  useEffect(() => {
    if (!inView || src) return;
    let cancelled = false;
    void getClipThumbnail(clip.id).then((url) => {
      if (cancelled) return;
      if (url) {
        setSrc(url);
        return;
      }
      void api.getClipImage(clip.id).then((full) => {
        if (!cancelled && full) setSrc(full);
      });
    });
    return () => {
      cancelled = true;
    };
  }, [clip.id, inView, src]);

  return (
    <button
      ref={setRef}
      type="button"
      className="tc-img-tile"
      onClick={() => onOpen(clip)}
      title={clip.title || clip.ocrText || "Open image"}
    >
      <div className="tc-img-frame">
        {src ? (
          <img src={src} alt={clip.title || "Image clip"} loading="lazy" />
        ) : (
          <div className="tc-img-loading">Loading…</div>
        )}
        {clip.ocrText && <span className="tc-img-ocr">OCR</span>}
        <span
          className="tc-img-copy"
          role="button"
          tabIndex={0}
          title="Copy image"
          onClick={(e) => {
            e.stopPropagation();
            onCopy(clip);
          }}
          onKeyDown={(e) => {
            if (e.key === "Enter" || e.key === " ") {
              e.stopPropagation();
              onCopy(clip);
            }
          }}
        >
          <Copy size={12} />
        </span>
      </div>
      <div className="tc-img-cap">
        <span className="truncate">{clip.title || "Image"}</span>
        <span className="mut tiny">{timeAgo(clip.lastUsedAt)}</span>
      </div>
    </button>
  );
}

export function TypeCollections({
  clips,
  onOpen,
  onCopy,
  onOpenUrl,
}: {
  clips: Clip[];
  onOpen: (clip: Clip) => void;
  onCopy: (clip: Clip) => void;
  onOpenUrl: (clip: Clip) => void;
}) {
  const [activeType, setActiveType] = useState<BucketKind | "all">("all");
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>({});

  const buckets = useMemo(() => {
    const map = new Map<BucketKind, Clip[]>();
    for (const k of KIND_ORDER) map.set(k, []);
    for (const clip of clips) {
      const k = effectiveKind(clip);
      const bucketKey: BucketKind = (KIND_ORDER as readonly string[]).includes(k)
        ? (k as BucketKind)
        : "text";
      map.get(bucketKey)!.push(clip);
    }
    return KIND_ORDER.map((kind) => ({
      kind,
      meta: BUCKET_META[kind],
      items: map.get(kind)!,
    })).filter((b) => b.items.length > 0);
  }, [clips]);

  const visibleBuckets = useMemo(
    () =>
      activeType === "all"
        ? buckets
        : buckets.filter((b) => b.kind === activeType),
    [buckets, activeType],
  );

  useEffect(() => {
    if (activeType !== "all" && !buckets.some((b) => b.kind === activeType)) {
      setActiveType("all");
    }
  }, [activeType, buckets]);

  const toggleCollapse = (kind: string) => {
    setCollapsed((prev) => ({ ...prev, [kind]: !prev[kind] }));
  };

  return (
    <div className="tc-workspace">
      {buckets.length > 1 && (
        <nav className="tc-jump-bar" aria-label="Filter collection type">
          <button
            type="button"
            className={`tc-jump-pill${activeType === "all" ? " on" : ""}`}
            onClick={() => setActiveType("all")}
          >
            All <span className="tc-jump-n">{clips.length}</span>
          </button>
          {buckets.map(({ kind, meta, items }) => {
            const Icon = meta.icon;
            const on = activeType === kind;
            return (
              <button
                key={kind}
                type="button"
                className={`tc-jump-pill${on ? " on" : ""}`}
                onClick={() => setActiveType(on ? "all" : kind)}
              >
                <Icon size={13} />
                {meta.title.split(" ")[0]}
                <span className="tc-jump-n">{items.length}</span>
              </button>
            );
          })}
        </nav>
      )}

      <div className="tc-shelves">
        {visibleBuckets.map(({ kind, meta, items }) => {
          const Icon = meta.icon;
          const isClosed = activeType === "all" && Boolean(collapsed[kind]);
          return (
            <section
              key={kind}
              className={`tc-section ${meta.className}${activeType !== "all" ? " tc-focused" : ""}`}
            >
            <button
              type="button"
              className="tc-head"
              onClick={() => toggleCollapse(kind)}
              aria-expanded={!isClosed}
            >
              <span className="tc-head-icon">
                <Icon size={16} />
              </span>
              <span className="tc-head-title">{meta.title}</span>
              <span className="tc-head-sub">{meta.subtitle}</span>
              <span className="sp" />
              <span className="tc-count">{items.length}</span>
              {isClosed ? <ChevronRight size={15} /> : <ChevronDown size={15} />}
            </button>

            {!isClosed && (
              <div className="tc-body">
                {kind === "link" && (
                  <div className="tc-link-list">
                    {items.map((clip) => {
                      const url = normalizeUrl(clip.text.trim());
                      const info = detectLinkInfo(url);
                      const title = clip.title || fallbackTitleFromUrl(url);
                      const ytThumb =
                        info.kind === "youtube" && info.ytId
                          ? `https://i.ytimg.com/vi/${info.ytId}/hqdefault.jpg`
                          : null;
                      const thumb = clip.thumbnailUrl || ytThumb;
                      return (
                        <div
                          key={clip.id}
                          className="tc-link-row"
                          onClick={() => onOpen(clip)}
                          role="button"
                          tabIndex={0}
                          onKeyDown={(e) => {
                            if (e.key === "Enter") onOpen(clip);
                          }}
                        >
                          {thumb ? (
                            <img
                              className="tc-link-thumb"
                              src={thumb}
                              alt=""
                              loading="lazy"
                              onError={(e) => {
                                (e.currentTarget as HTMLImageElement).style.display = "none";
                              }}
                            />
                          ) : (
                            <div
                              className="tc-link-fallback"
                              style={{ background: info.color }}
                            >
                              <LinkKindIcon kind={info.kind} size={15} />
                            </div>
                          )}
                          <div className="tc-link-info">
                            <div className="tc-link-title-row">
                              {clip.pinned && <Pin size={11} color="#e64980" />}
                              <span className="tc-link-title truncate">{title}</span>
                            </div>
                            <div className="tc-link-meta">
                              <span className="mono">{clip.siteName || info.host}</span>
                              {clip.description && (
                                <span className="truncate">· {clip.description}</span>
                              )}
                            </div>
                          </div>
                          <div className="tc-link-actions">
                            <button
                              type="button"
                              className="btn tiny"
                              onClick={(e) => {
                                e.stopPropagation();
                                onCopy(clip);
                              }}
                              title="Copy URL"
                            >
                              <Copy size={12} />
                            </button>
                            <button
                              type="button"
                              className="btn tiny"
                              onClick={(e) => {
                                e.stopPropagation();
                                onOpenUrl(clip);
                              }}
                              title="Open link"
                            >
                              <ArrowUpRight size={12} />
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}

                {kind === "image" && (
                  <div className="tc-img-grid">
                    {items.map((clip) => (
                      <MediaBinTile
                        key={clip.id}
                        clip={clip}
                        onOpen={onOpen}
                        onCopy={onCopy}
                      />
                    ))}
                  </div>
                )}

                {kind === "color" && (
                  <div className="tc-swatch-strip">
                    {items.map((clip) => {
                      const hex = colorToHex(clip.text) ?? "#ffd93d";
                      const rgb = colorToRgb(clip.text) ?? "";
                      const fg = isLightHex(hex) ? "#161616" : "#ffffff";
                      return (
                        <button
                          key={clip.id}
                          type="button"
                          className="tc-swatch"
                          style={{ background: hex, color: fg }}
                          onClick={() => onCopy(clip)}
                          onContextMenu={(e) => {
                            e.preventDefault();
                            onOpen(clip);
                          }}
                          title="Click to copy · Right-click for details"
                        >
                          <strong className="mono">{hex.toUpperCase()}</strong>
                          {rgb && <span className="mono tc-swatch-rgb">{rgb}</span>}
                          <span className="tc-swatch-name truncate">
                            {clip.title || clip.text.trim()}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                )}

                {kind === "code" && (
                  <div className="tc-code-grid">
                    {items.map((clip) => {
                      const lang = detectLanguage(clip.text);
                      const preview = clip.text.split("\n").slice(0, 6).join("\n");
                      const html = highlightCodeToHtml(preview, lang, "");
                      return (
                        <div
                          key={clip.id}
                          className="tc-code-card"
                          onClick={() => onOpen(clip)}
                          role="button"
                          tabIndex={0}
                          onKeyDown={(e) => {
                            if (e.key === "Enter") onOpen(clip);
                          }}
                        >
                          <div className="tc-code-bar">
                            <span className="lang-pill">{lang ?? "code"}</span>
                            <span className="tc-code-title truncate">
                              {clip.title || clip.sourceWindow || "Snippet"}
                            </span>
                            <span className="sp" />
                            <button
                              type="button"
                              className="tc-dark-copy"
                              onClick={(e) => {
                                e.stopPropagation();
                                onCopy(clip);
                              }}
                              title="Copy code"
                            >
                              <Copy size={12} /> Copy
                            </button>
                          </div>
                          <pre className="tc-code-pre">
                            <code
                              className={`hljs${lang ? ` language-${lang}` : ""}`}
                              dangerouslySetInnerHTML={{ __html: html }}
                            />
                          </pre>
                        </div>
                      );
                    })}
                  </div>
                )}

                {kind === "text" && (
                  <div className="tc-note-board">
                    {items.map((clip) => {
                      const smart = analyzeSmartClip(clip);
                      const checks = [...clip.text.matchAll(CHECKBOX_RE)];
                      const doneChecks = checks.filter(
                        (m) => m[1].toLowerCase() === "x",
                      ).length;
                      return (
                        <div
                          key={clip.id}
                          className={`tc-note${smart ? " tc-note-smart" : ""}`}
                          onClick={() => onOpen(clip)}
                          role="button"
                          tabIndex={0}
                          onKeyDown={(e) => {
                            if (e.key === "Enter") onOpen(clip);
                          }}
                        >
                          <div className="tc-note-head">
                            {smart && (
                              <span
                                className="sc-type-pill"
                                style={{ background: smart.color, color: "#161616" }}
                              >
                                {smart.label}
                              </span>
                            )}
                            {checks.length >= 2 && (
                              <span className="bento-todo-badge">
                                {doneChecks}/{checks.length}
                              </span>
                            )}
                            <span className="tc-note-title truncate">
                              {clip.title || ""}
                            </span>
                            <span className="sp" />
                            <button
                              type="button"
                              className="tc-note-copy"
                              onClick={(e) => {
                                e.stopPropagation();
                                onCopy(clip);
                              }}
                              title="Copy"
                            >
                              <Copy size={11} />
                            </button>
                          </div>
                          {smart && smart.type !== "json" ? (
                            <SmartClipCardPreview
                              analysis={smart}
                              compact
                              rawText={clip.text}
                            />
                          ) : (
                            <div className="tc-note-body">{clip.text}</div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}

                {kind === "table" && (
                  <div className="tc-table-list">
                    {items.map((clip) => {
                      const rows = parseTableRows(clip.text);
                      const head = rows[0] ?? [];
                      const body = rows.slice(1, 5);
                      return (
                        <div
                          key={clip.id}
                          className="tc-table-card"
                          onClick={() => onOpen(clip)}
                          role="button"
                          tabIndex={0}
                          onKeyDown={(e) => {
                            if (e.key === "Enter") onOpen(clip);
                          }}
                        >
                          <div className="tc-table-head">
                            <strong>{clip.title || "Table"}</strong>
                            <span className="mut small">
                              {rows.length > 1 ? rows.length - 1 : rows.length} rows ·{" "}
                              {head.length} cols
                            </span>
                            <span className="sp" />
                            <button
                              type="button"
                              className="btn tiny"
                              onClick={(e) => {
                                e.stopPropagation();
                                onCopy(clip);
                              }}
                            >
                              <Copy size={11} /> Copy
                            </button>
                          </div>
                          <div className="table-preview compact">
                            <table>
                              <thead>
                                <tr>
                                  {head.map((cell, i) => (
                                    <th key={i}>{cell}</th>
                                  ))}
                                </tr>
                              </thead>
                              <tbody>
                                {body.map((row, r) => (
                                  <tr key={r}>
                                    {row.map((cell, c) => (
                                      <td key={c}>{cell}</td>
                                    ))}
                                  </tr>
                                ))}
                              </tbody>
                            </table>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}

                {kind === "files" && (
                  <div className="tc-file-list">
                    {items.map((clip) =>
                      (clip.files ?? []).map((path, i) => {
                        const parts = path.split(/[\\/]/);
                        const name = parts[parts.length - 1] || path;
                        const dir = parts.slice(0, -1).join("\\");
                        const isDir = !/\.[a-z0-9]{1,8}$/i.test(name);
                        return (
                          <div
                            key={`${clip.id}-${i}`}
                            className="tc-file-row"
                            onClick={() => onOpen(clip)}
                            role="button"
                            tabIndex={0}
                            onKeyDown={(e) => {
                              if (e.key === "Enter") onOpen(clip);
                            }}
                          >
                            {isDir ? <Folder size={16} /> : <FileText size={16} />}
                            <div className="tc-file-info">
                              <strong className="truncate">{name}</strong>
                              {dir && (
                                <span className="mono small mut truncate">{dir}</span>
                              )}
                            </div>
                            <div className="file-actions">
                              <button
                                type="button"
                                className="btn tiny"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  void openFilePath(path);
                                }}
                                title="Open file"
                              >
                                <ArrowUpRight size={11} />
                              </button>
                              <button
                                type="button"
                                className="btn tiny"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  void revealFilePath(path);
                                }}
                                title="Show in folder"
                              >
                                <FolderOpen size={11} />
                              </button>
                              <button
                                type="button"
                                className="btn tiny"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  onCopy(clip);
                                }}
                                title="Copy file paths"
                              >
                                <Copy size={11} />
                              </button>
                            </div>
                          </div>
                        );
                      }),
                    )}
                  </div>
                )}
              </div>
            )}
          </section>
        );
      })}
      </div>
    </div>
  );
}
