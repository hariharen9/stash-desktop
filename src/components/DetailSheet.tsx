import { useEffect, useMemo, useState, type KeyboardEvent } from "react";
import {
  AlarmClock,
  Archive,
  ArrowUpRight,
  Check,
  Clipboard,
  Clock,
  Copy,
  CornerDownLeft,
  Eye,
  EyeOff,
  FileCode2,
  FolderKanban,
  Info,
  Lock,
  Pencil,
  Pin,
  RefreshCw,
  RotateCcw,
  ScanText,
  SlidersHorizontal,
  Sparkles,
  Star,
  Trash2,
  X,
} from "lucide-react";
import { api, openUrl } from "../lib/api";
import {
  cleanTag,
  effectiveKind,
  isColorText,
  isUrl,
  normalizeUrl,
  parseTableRows,
} from "../lib/detect";
import {
  colorToHex,
  colorToHsl,
  colorToRgb,
  formatBytes,
  formatDateTime,
  timeAgo,
} from "../lib/format";
import { parseClipSource } from "../lib/sources";
import { formatSnoozeUntil, getSnoozePresets } from "../lib/snooze";
import { runTransform, suggestedTransforms, TRANSFORMS } from "../lib/transform";
import { STATUS_LIST, type Clip, type ClipPatch, type Workspace } from "../lib/types";
import { ClipPreview } from "./ClipPreview";
import { SourceIcon, StatusIcon } from "./icons";
import { KindBadge, Sheet, TagPill } from "./ui";

type DetailTab = "organize" | "transform" | "info";

function hasActiveSnooze(clip: Clip): clip is Clip & { snoozedUntil: number } {
  return clip.snoozedUntil != null && clip.snoozedUntil > 0;
}

function toLocalDateTimeInput(ts: number): string {
  const d = new Date(ts);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export function DetailSheet({
  clip,
  workspaces,
  onClose,
  onUpdate,
  onTrash,
  onRestore,
  onPurge,
  onMoveToVault,
  onToast,
}: {
  clip: Clip;
  workspaces: Workspace[];
  onClose: () => void;
  onUpdate: (id: string, patch: ClipPatch, msg?: string) => Promise<void>;
  onTrash: (clip: Clip) => void;
  onRestore: (clip: Clip) => void;
  onPurge: (clip: Clip) => void;
  onMoveToVault: (clip: Clip) => Promise<void>;
  onToast: (msg: string) => void;
}) {
  const [tab, setTab] = useState<DetailTab>("organize");
  const [editingContent, setEditingContent] = useState(false);

  const [title, setTitle] = useState(clip.title ?? "");
  const [text, setText] = useState(clip.text);
  const [note, setNote] = useState(clip.note ?? "");
  const [tagDraft, setTagDraft] = useState("");
  const [transformId, setTransformId] = useState("");
  const [customSnooze, setCustomSnooze] = useState("");
  const [ocrBusy, setOcrBusy] = useState(false);
  const [showRawHtml, setShowRawHtml] = useState(false);

  const kind = effectiveKind(clip);
  const parsedSource = useMemo(
    () => parseClipSource(clip.sourceApp, clip.sourceWindow),
    [clip.sourceApp, clip.sourceWindow],
  );
  const isSnoozed = hasActiveSnooze(clip);
  const isSnoozeDue = isSnoozed && clip.snoozedUntil <= Date.now();
  const hasRichFormats = Boolean(clip.html || clip.rtf);

  // Sync local draft fields when switching to a different clip.
  useEffect(() => {
    setTitle(clip.title ?? "");
    setText(clip.text);
    setNote(clip.note ?? "");
    setTagDraft("");
    setEditingContent(false);
    setTab("organize");
    setShowRawHtml(false);
    const defaultTs =
      clip.snoozedUntil != null && clip.snoozedUntil > 0
        ? clip.snoozedUntil
        : Date.now() + 86_400_000;
    setCustomSnooze(toLocalDateTimeInput(defaultTs));
    const suggested = suggestedTransforms(clip.text, effectiveKind(clip));
    setTransformId(suggested[0]?.id ?? TRANSFORMS[0].id);
  }, [clip.id]);

  const dirty =
    title !== (clip.title ?? "") ||
    text !== clip.text ||
    note !== (clip.note ?? "");

  const saveDraft = async () => {
    if (!dirty) return;
    await onUpdate(clip.id, { title, text, note }, "Changes saved");
    setEditingContent(false);
  };

  const discardDraft = () => {
    setTitle(clip.title ?? "");
    setText(clip.text);
    setNote(clip.note ?? "");
    setEditingContent(false);
  };

  // Ctrl/Cmd+S saves unsaved draft edits inside the sheet.
  useEffect(() => {
    const handler = (ev: globalThis.KeyboardEvent) => {
      if ((ev.metaKey || ev.ctrlKey) && ev.key.toLowerCase() === "s") {
        ev.preventDefault();
        if (dirty) void saveDraft();
      }
    };
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  });

  const suggested = useMemo(
    () => suggestedTransforms(text, kind),
    [text, kind],
  );

  const transformOptions = useMemo(() => {
    const ids = new Set(suggested.map((t) => t.id));
    return [...suggested, ...TRANSFORMS.filter((t) => !ids.has(t.id))];
  }, [suggested]);

  const transformed = useMemo(() => {
    if (!transformId || kind === "image") return "";
    try {
      return runTransform(transformId, text);
    } catch (err) {
      return `Error: ${err instanceof Error ? err.message : "Transform failed"}`;
    }
  }, [transformId, text, kind]);

  const colorFormats = useMemo(() => {
    if (kind !== "color" && !isColorText(text.trim())) return null;
    const raw = text.trim();
    const hex = colorToHex(raw);
    const rgb = colorToRgb(raw);
    const hsl = colorToHsl(raw);
    if (!hex && !rgb && !hsl) return null;
    return [
      hex ? { label: "HEX", value: hex.toUpperCase() } : null,
      rgb ? { label: "RGB", value: rgb } : null,
      hsl ? { label: "HSL", value: hsl } : null,
    ].filter((x): x is { label: string; value: string } => Boolean(x));
  }, [kind, text]);

  const statsLabel = useMemo(() => {
    if (kind === "image") {
      return clip.imageWidth && clip.imageHeight
        ? `${clip.imageWidth} × ${clip.imageHeight} px · ${formatBytes(clip.sizeBytes)}`
        : formatBytes(clip.sizeBytes);
    }
    if (kind === "files") {
      const count = clip.files?.length ?? 0;
      return `${count} file${count === 1 ? "" : "s"} · ${formatBytes(clip.sizeBytes)}`;
    }
    if (kind === "table") {
      const rows = parseTableRows(text);
      const cols = rows[0]?.length ?? 0;
      return `${Math.max(0, rows.length - 1)} rows × ${cols} cols · ${formatBytes(clip.sizeBytes)}`;
    }
    const chars = text.length;
    const words = text.trim() ? text.trim().split(/\s+/).length : 0;
    const lines = text ? text.split("\n").length : 0;
    return `${chars.toLocaleString()} chars · ${words.toLocaleString()} words · ${lines} line${lines === 1 ? "" : "s"}`;
  }, [kind, clip.imageWidth, clip.imageHeight, clip.sizeBytes, clip.files, text]);

  const addTagsFromDraft = async (raw = tagDraft) => {
    const incoming = raw
      .split(/[,\s]+/)
      .map(cleanTag)
      .filter(Boolean);
    if (incoming.length === 0) return;
    const next = [...new Set([...clip.tags, ...incoming])];
    setTagDraft("");
    if (next.length !== clip.tags.length) {
      await onUpdate(clip.id, { tags: next }, `Added #${incoming.join(", #")}`);
    }
  };

  const removeTag = async (tag: string) => {
    await onUpdate(clip.id, { tags: clip.tags.filter((t) => t !== tag) });
  };

  const handleTagKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Enter" || e.key === ",") {
      e.preventDefault();
      void addTagsFromDraft();
    }
  };

  const toggleCheckbox = (lineIndex: number) => {
    const lines = text.split("\n");
    if (!lines[lineIndex]) return;
    lines[lineIndex] = lines[lineIndex].replace(/^- \[( |x|X)\]/, (_, c: string) =>
      c === " " ? "- [x]" : "- [ ]",
    );
    const next = lines.join("\n");
    setText(next);
    void onUpdate(clip.id, { text: next });
  };

  const runOcr = async () => {
    setOcrBusy(true);
    try {
      const result = await api.ocrClip(clip.id);
      onToast(result ? "OCR text extracted" : "No text found in image");
    } catch (err) {
      onToast(err instanceof Error ? err.message : "OCR failed");
    } finally {
      setOcrBusy(false);
    }
  };

  const enrich = async () => {
    try {
      await api.enrichClip(clip.id);
      onToast("Fetching link metadata…");
    } catch (err) {
      onToast(err instanceof Error ? err.message : "Couldn't enrich link");
    }
  };

  const snooze = async (ts?: number) => {
    if (ts === undefined) {
      await onUpdate(clip.id, { clearSnooze: true }, "Snooze cleared");
    } else {
      await onUpdate(
        clip.id,
        { snoozedUntil: ts },
        `Snoozed until ${formatSnoozeUntil(ts)}`,
      );
    }
  };

  const copyValue = async (value: string, label: string) => {
    await api.copyText(value);
    onToast(label);
  };

  const applyTransformToDraft = () => {
    if (!transformed || transformed.startsWith("Error: ")) return;
    setText(transformed);
    setTab("organize");
    onToast("Applied transform — click Save changes to keep");
  };

  return (
    <Sheet open onClose={onClose} title="Clip details" wide>
      <div className="ds-root">
        {/* Top Action Bar */}
        <header className="ds-topbar">
          <div className="row gap-8 wrap">
            <KindBadge clip={clip} />
            {parsedSource && (
              <span className="meta-chip" title={parsedSource.tooltip}>
                <SourceIcon category={parsedSource.category} size={11} />
                {parsedSource.chipLabel}
              </span>
            )}
            <span className="mut small" title={formatDateTime(clip.lastUsedAt)}>
              {timeAgo(clip.lastUsedAt)} · ×{clip.useCount}
            </span>
            {clip.archived && (
              <span className="pill" style={{ background: "#dee2e6" }}>
                <Archive size={11} /> Archived
              </span>
            )}
            {clip.sensitive && (
              <span className="pill" style={{ background: "#ffc9c9" }}>
                <Lock size={11} /> Sensitive
              </span>
            )}
            {isSnoozed && (
              <span
                className="pill"
                style={{ background: isSnoozeDue ? "#ffd93d" : "#d0bfff" }}
              >
                <AlarmClock size={11} />
                {isSnoozeDue ? "Due" : formatSnoozeUntil(clip.snoozedUntil)}
              </span>
            )}
          </div>

          <div className="row gap-6 wrap">
            {!clip.trashedAt ? (
              <>
                <button
                  type="button"
                  className="btn tiny pri"
                  onClick={() =>
                    void api
                      .pasteClip(clip.id, false, false)
                      .then(() => onToast("Copied to clipboard"))
                  }
                >
                  <Copy size={13} /> Copy
                </button>
                {hasRichFormats && (
                  <button
                    type="button"
                    className="btn tiny"
                    title="Copy plain text without HTML/RTF formatting"
                    onClick={() =>
                      void api
                        .pasteClip(clip.id, true, false)
                        .then(() => onToast("Copied plain text"))
                    }
                  >
                    Plain
                  </button>
                )}
                {kind === "link" && isUrl(clip.text.trim()) && (
                  <button
                    type="button"
                    className="btn tiny"
                    onClick={() => void openUrl(normalizeUrl(clip.text.trim()))}
                  >
                    <ArrowUpRight size={13} /> Open
                  </button>
                )}
                <button
                  type="button"
                  className={`icon-btn tiny${clip.pinned ? " on" : ""}`}
                  title={clip.pinned ? "Unpin" : "Pin"}
                  onClick={() =>
                    void onUpdate(
                      clip.id,
                      { pinned: !clip.pinned },
                      clip.pinned ? "Unpinned" : "Pinned",
                    )
                  }
                >
                  <Pin size={14} />
                </button>
                <button
                  type="button"
                  className={`icon-btn tiny${clip.saved ? " on" : ""}`}
                  title={clip.saved ? "Remove from Saved" : "Save to library"}
                  onClick={() =>
                    void onUpdate(
                      clip.id,
                      { saved: !clip.saved },
                      clip.saved ? "Removed from Saved" : "Saved to library",
                    )
                  }
                >
                  <Star size={14} />
                </button>
                <button
                  type="button"
                  className={`icon-btn tiny${clip.archived ? " on" : ""}`}
                  title={clip.archived ? "Unarchive" : "Archive"}
                  onClick={() =>
                    void onUpdate(
                      clip.id,
                      { archived: !clip.archived },
                      clip.archived ? "Unarchived" : "Archived",
                    )
                  }
                >
                  <Archive size={14} />
                </button>
              </>
            ) : (
              <>
                <button
                  type="button"
                  className="btn tiny pri"
                  onClick={() => {
                    onRestore(clip);
                    onClose();
                  }}
                >
                  <RotateCcw size={13} /> Restore
                </button>
                <button
                  type="button"
                  className="btn tiny danger"
                  onClick={() => {
                    onPurge(clip);
                    onClose();
                  }}
                >
                  <Trash2 size={13} /> Delete forever
                </button>
              </>
            )}
          </div>
        </header>

        {/* Hero Preview Card */}
        <section className="ds-hero">
          <div className="ds-hero-head">
            <span className="ds-hero-stats">{statsLabel}</span>
            <div className="row gap-6 wrap">
              {clip.html && <span className="ds-fmt-badge">HTML</span>}
              {clip.rtf && <span className="ds-fmt-badge">RTF</span>}
              {!clip.trashedAt && kind === "link" && (
                <button
                  type="button"
                  className="btn tiny"
                  onClick={() => void enrich()}
                >
                  <RefreshCw size={12} /> Refresh preview
                </button>
              )}
              {!clip.trashedAt && kind === "image" && (
                <button
                  type="button"
                  className="btn tiny"
                  disabled={ocrBusy}
                  onClick={() => void runOcr()}
                >
                  <ScanText size={12} />
                  {ocrBusy ? "Reading…" : clip.ocrText ? "Re-run OCR" : "Extract text"}
                </button>
              )}
              {!clip.trashedAt && kind === "files" && (clip.files?.length ?? 0) > 0 && (
                <button
                  type="button"
                  className="btn tiny"
                  onClick={() =>
                    void copyValue((clip.files ?? []).join("\n"), "Copied file paths")
                  }
                >
                  <Copy size={12} /> Copy paths
                </button>
              )}
              {!clip.trashedAt && kind !== "image" && kind !== "files" && (
                <button
                  type="button"
                  className={`btn tiny${editingContent ? " pri" : ""}`}
                  onClick={() => setEditingContent((v) => !v)}
                >
                  {editingContent ? (
                    <>
                      <Check size={12} /> Preview
                    </>
                  ) : (
                    <>
                      <Pencil size={12} /> Edit content
                    </>
                  )}
                </button>
              )}
            </div>
          </div>

          {editingContent ? (
            <textarea
              className="fld ds-content-editor"
              rows={Math.min(14, Math.max(5, text.split("\n").length + 1))}
              value={text}
              autoFocus
              onChange={(e) => setText(e.target.value)}
              placeholder="Clip content"
            />
          ) : (
            <div className="ds-preview-body">
              <ClipPreview clip={{ ...clip, text }} onToggleCheckbox={toggleCheckbox} />
            </div>
          )}

          {/* Color one-click format chips */}
          {colorFormats && !editingContent && (
            <div className="ds-color-strip">
              {colorFormats.map((fmt) => (
                <button
                  key={fmt.label}
                  type="button"
                  className="ds-color-chip"
                  onClick={() => void copyValue(fmt.value, `Copied ${fmt.label}`)}
                  title={`Copy ${fmt.label}`}
                >
                  <span className="ds-color-k">{fmt.label}</span>
                  <span className="mono">{fmt.value}</span>
                  <Copy size={11} className="mut" />
                </button>
              ))}
            </div>
          )}
        </section>

        {/* Focused Tabs */}
        <nav className="ds-tabs" role="tablist">
          <button
            type="button"
            role="tab"
            aria-selected={tab === "organize"}
            className={`ds-tab${tab === "organize" ? " active" : ""}`}
            onClick={() => setTab("organize")}
          >
            <SlidersHorizontal size={14} /> Organize
          </button>
          {kind !== "image" && (
            <button
              type="button"
              role="tab"
              aria-selected={tab === "transform"}
              className={`ds-tab${tab === "transform" ? " active" : ""}`}
              onClick={() => setTab("transform")}
            >
              <Sparkles size={14} /> Transform
            </button>
          )}
          <button
            type="button"
            role="tab"
            aria-selected={tab === "info"}
            className={`ds-tab${tab === "info" ? " active" : ""}`}
            onClick={() => setTab("info")}
          >
            <Info size={14} /> Info &amp; Safety
          </button>
        </nav>

        {/* Tab Content */}
        <div className="ds-panel">
          {tab === "organize" && (
            <div className="ds-organize-grid">
              <label className="field-label">
                Title
                <input
                  className="fld"
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="Optional title for quick scanning"
                />
              </label>

              <label className="field-label">
                Annotation
                <textarea
                  className="fld"
                  rows={3}
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                  placeholder="Add context, links, or a reminder about this clip…"
                />
              </label>

              <div className="field-label">
                <span>Tags</span>
                <div className="ds-tag-editor">
                  {clip.tags.map((t) => (
                    <TagPill
                      key={t}
                      tag={t}
                      onRemove={() => void removeTag(t)}
                    />
                  ))}
                  <input
                    className="ds-tag-input"
                    value={tagDraft}
                    onChange={(e) => setTagDraft(e.target.value)}
                    onKeyDown={handleTagKeyDown}
                    onBlur={() => {
                      if (tagDraft.trim()) void addTagsFromDraft();
                    }}
                    placeholder="+ add tag (Enter)"
                  />
                </div>
              </div>

              <div className="ds-two-col">
                <div className="field-label">
                  <span>Status</span>
                  <div className="ds-status-pills">
                    <button
                      type="button"
                      className={`ds-status-chip${!clip.status ? " active" : ""}`}
                      onClick={() => void onUpdate(clip.id, { status: "" }, "Status cleared")}
                    >
                      None
                    </button>
                    {STATUS_LIST.map((s) => {
                      const active = clip.status === s.value;
                      return (
                        <button
                          key={s.value}
                          type="button"
                          className={`ds-status-chip${active ? " active" : ""}`}
                          style={active ? { background: s.color } : undefined}
                          onClick={() =>
                            void onUpdate(clip.id, { status: s.value }, `Marked ${s.label}`)
                          }
                        >
                          <StatusIcon value={s.value} size={11} /> {s.label}
                        </button>
                      );
                    })}
                  </div>
                </div>

                <label className="field-label">
                  <span className="row gap-4">
                    <FolderKanban size={13} /> Workspace
                  </span>
                  <select
                    className="fld"
                    value={clip.workspaceId ?? ""}
                    onChange={(e) => {
                      const wsId = e.target.value;
                      const label = wsId
                        ? workspaces.find((w) => w.id === wsId)?.name ?? "workspace"
                        : "Unassigned";
                      void onUpdate(
                        clip.id,
                        { workspaceId: wsId },
                        `Moved to ${label}`,
                      );
                    }}
                  >
                    <option value="">Unassigned</option>
                    {workspaces.map((w) => (
                      <option key={w.id} value={w.id}>
                        {w.name}
                      </option>
                    ))}
                  </select>
                </label>
              </div>

              {!clip.trashedAt && (
                <div className="field-label">
                  <span className="row gap-4">
                    <Clock size={13} /> Snooze / Reminder
                  </span>
                  <div className="row gap-6 wrap">
                    {getSnoozePresets().map((p) => (
                      <button
                        key={p.label}
                        type="button"
                        className="btn tiny"
                        onClick={() => void snooze(p.ts)}
                      >
                        <AlarmClock size={12} /> {p.shortLabel}
                      </button>
                    ))}
                    <input
                      type="datetime-local"
                      className="ds-date-input"
                      value={customSnooze}
                      onChange={(e) => setCustomSnooze(e.target.value)}
                    />
                    <button
                      type="button"
                      className="btn tiny"
                      onClick={() => {
                        const ts = new Date(customSnooze).getTime();
                        if (!Number.isFinite(ts) || ts <= Date.now()) {
                          onToast("Pick a future date & time");
                          return;
                        }
                        void snooze(ts);
                      }}
                    >
                      Set
                    </button>
                    {isSnoozed && (
                      <button
                        type="button"
                        className="btn tiny pri"
                        onClick={() => void snooze(undefined)}
                      >
                        Wake now
                      </button>
                    )}
                  </div>
                </div>
              )}
            </div>
          )}

          {tab === "transform" && kind !== "image" && (
            <div className="ds-transform-panel">
              <div className="row gap-6 wrap">
                {suggested.slice(0, 6).map((tr) => (
                  <button
                    key={tr.id}
                    type="button"
                    className={`chip${transformId === tr.id ? " on" : ""}`}
                    onClick={() => setTransformId(tr.id)}
                  >
                    {tr.label}
                  </button>
                ))}
              </div>

              <div className="row gap-8 wrap">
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
                <span className="mut small mono">
                  {transformed.length.toLocaleString()} chars
                </span>
                <span className="sp" />
                <button
                  type="button"
                  className="btn tiny"
                  onClick={applyTransformToDraft}
                  disabled={!transformed || transformed.startsWith("Error: ")}
                >
                  Apply to clip
                </button>
                <button
                  type="button"
                  className="btn tiny"
                  onClick={() => {
                    if (!transformed || transformed.startsWith("Error: ")) return;
                    void api.pasteText(transformed, true).then(() => onToast("Pasted result"));
                  }}
                  disabled={!transformed || transformed.startsWith("Error: ")}
                >
                  <CornerDownLeft size={12} /> Paste
                </button>
                <button
                  type="button"
                  className="btn tiny pri"
                  onClick={() => {
                    if (!transformed || transformed.startsWith("Error: ")) return;
                    void copyValue(transformed, "Copied transformed text");
                  }}
                  disabled={!transformed || transformed.startsWith("Error: ")}
                >
                  <Clipboard size={12} /> Copy result
                </button>
              </div>

              <pre
                className={`ds-transform-out${transformed.startsWith("Error: ") ? " is-err" : ""}`}
              >
                {transformed.startsWith("Error: ")
                  ? transformed.slice(7)
                  : transformed.slice(0, 2000) || "(empty result)"}
              </pre>

              {hasRichFormats && (
                <div className="ds-raw-box">
                  <div className="row gap-8">
                    <span className="row gap-4 set-sec-ttl">
                      <FileCode2 size={13} /> Rich source ({clip.html ? "HTML" : "RTF"})
                    </span>
                    <span className="sp" />
                    <button
                      type="button"
                      className="btn tiny"
                      onClick={() =>
                        void copyValue(clip.html ?? clip.rtf ?? "", "Copied rich source")
                      }
                    >
                      <Copy size={12} /> Copy
                    </button>
                    <button
                      type="button"
                      className="btn tiny"
                      onClick={() => setShowRawHtml((v) => !v)}
                    >
                      {showRawHtml ? "Hide" : "Inspect"}
                    </button>
                  </div>
                  {showRawHtml && (
                    <pre className="ds-transform-out">
                      {(clip.html ?? clip.rtf ?? "").slice(0, 3000)}
                    </pre>
                  )}
                </div>
              )}
            </div>
          )}

          {tab === "info" && (
            <div className="ds-info-panel">
              <div className="ds-meta-grid">
                <div className="ds-meta-cell">
                  <span className="mut small">Added</span>
                  <span>{formatDateTime(clip.createdAt)}</span>
                </div>
                <div className="ds-meta-cell">
                  <span className="mut small">Last used</span>
                  <span>{formatDateTime(clip.lastUsedAt)}</span>
                </div>
                <div className="ds-meta-cell">
                  <span className="mut small">Times used</span>
                  <span className="mono">×{clip.useCount}</span>
                </div>
                <div className="ds-meta-cell">
                  <span className="mut small">Size</span>
                  <span className="mono">{formatBytes(clip.sizeBytes)}</span>
                </div>
                {parsedSource && (
                  <div className="ds-meta-cell">
                    <span className="mut small">Source</span>
                    <span className="row gap-4">
                      <SourceIcon category={parsedSource.category} size={12} />
                      {parsedSource.appName}
                      {parsedSource.subLabel ? ` · ${parsedSource.subLabel}` : ""}
                    </span>
                  </div>
                )}
                {clip.sourceWindow && (
                  <div className="ds-meta-cell">
                    <span className="mut small">Window title</span>
                    <span className="truncate" title={clip.sourceWindow}>
                      {clip.sourceWindow}
                    </span>
                  </div>
                )}
                {clip.imageWidth && clip.imageHeight && (
                  <div className="ds-meta-cell">
                    <span className="mut small">Dimensions</span>
                    <span className="mono">
                      {clip.imageWidth} × {clip.imageHeight} px
                    </span>
                  </div>
                )}
                <div className="ds-meta-cell">
                  <span className="mut small">Content hash</span>
                  <button
                    type="button"
                    className="ds-hash-btn mono"
                    title="Copy full content hash"
                    onClick={() => void copyValue(clip.contentHash, "Copied hash")}
                  >
                    {clip.contentHash.slice(0, 20)}… <Copy size={11} />
                  </button>
                </div>
                {isSnoozed && (
                  <div className="ds-meta-cell">
                    <span className="mut small">Snoozed until</span>
                    <span>{formatSnoozeUntil(clip.snoozedUntil)}</span>
                  </div>
                )}
                {clip.trashedAt != null && clip.trashedAt > 0 && (
                  <div className="ds-meta-cell">
                    <span className="mut small">Trashed</span>
                    <span>{formatDateTime(clip.trashedAt)}</span>
                  </div>
                )}
              </div>

              {clip.ocrText && (
                <div className="ds-raw-box">
                  <div className="row gap-8">
                    <span className="row gap-4 set-sec-ttl">
                      <ScanText size={13} /> Extracted OCR text
                    </span>
                    <span className="sp" />
                    <button
                      type="button"
                      className="btn tiny"
                      onClick={() => void copyValue(clip.ocrText ?? "", "Copied OCR text")}
                    >
                      <Copy size={12} /> Copy
                    </button>
                  </div>
                  <pre className="ds-transform-out">{clip.ocrText}</pre>
                </div>
              )}

              {!clip.trashedAt && (
                <div className="ds-safety-row">
                  <button
                    type="button"
                    className="btn tiny"
                    onClick={() =>
                      void onUpdate(
                        clip.id,
                        { sensitive: !clip.sensitive },
                        clip.sensitive ? "Unmarked as sensitive" : "Marked as sensitive",
                      )
                    }
                  >
                    {clip.sensitive ? <Eye size={13} /> : <EyeOff size={13} />}
                    {clip.sensitive ? "Unmask sensitive" : "Mask as sensitive"}
                  </button>
                  <button
                    type="button"
                    className="btn tiny"
                    onClick={() => void onMoveToVault(clip)}
                    title="Encrypt and move this clip into the Vault"
                  >
                    <Lock size={13} /> Move to Vault
                  </button>
                  <span className="sp" />
                  <button
                    type="button"
                    className="btn tiny danger"
                    onClick={() => {
                      onTrash(clip);
                      onClose();
                    }}
                  >
                    <Trash2 size={13} /> Move to trash
                  </button>
                </div>
              )}
            </div>
          )}
        </div>

        {/* Sticky Unsaved Edits Bar */}
        {dirty && !clip.trashedAt && (
          <div className="ds-dirty-bar">
            <span className="small">
              <strong>Unsaved changes</strong>
              <span className="mut"> · Ctrl/⌘+S to save</span>
            </span>
            <div className="row gap-6">
              <button type="button" className="btn tiny" onClick={discardDraft}>
                <X size={12} /> Discard
              </button>
              <button
                type="button"
                className="btn tiny pri"
                onClick={() => void saveDraft()}
              >
                <Check size={12} /> Save changes
              </button>
            </div>
          </div>
        )}
      </div>
    </Sheet>
  );
}
