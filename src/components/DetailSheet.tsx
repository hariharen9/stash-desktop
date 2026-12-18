import { useEffect, useMemo, useState } from "react";
import {
  AlarmClock,
  Archive,
  ArrowUpRight,
  Clipboard,
  Clock,
  Copy,
  Lock,
  Pin,
  RefreshCw,
  RotateCcw,
  ScanText,
  Sparkles,
  Star,
  Trash2,
} from "lucide-react";
import { api, openUrl } from "../lib/api";
import {
  cleanTag,
  effectiveKind,
  isUrl,
  normalizeUrl,
} from "../lib/detect";
import { formatBytes, formatDateTime, tagColor } from "../lib/format";
import { formatSnoozeUntil, getSnoozePresets } from "../lib/snooze";
import { runTransform, suggestedTransforms, TRANSFORMS } from "../lib/transform";
import { STATUS_LIST, type Clip, type ClipPatch, type Workspace } from "../lib/types";
import { ClipPreview } from "./ClipPreview";
import { KindBadge, Sheet } from "./ui";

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
  const [title, setTitle] = useState(clip.title ?? "");
  const [text, setText] = useState(clip.text);
  const [note, setNote] = useState(clip.note ?? "");
  const [tagsText, setTagsText] = useState(clip.tags.join(", "));
  const [status, setStatus] = useState(clip.status ?? "");
  const [workspaceId, setWorkspaceId] = useState(clip.workspaceId ?? "");
  const [transformId, setTransformId] = useState("");
  const [dirty, setDirty] = useState(false);
  const [ocrBusy, setOcrBusy] = useState(false);

  useEffect(() => {
    setTitle(clip.title ?? "");
    setText(clip.text);
    setNote(clip.note ?? "");
    setTagsText(clip.tags.join(", "));
    setStatus(clip.status ?? "");
    setWorkspaceId(clip.workspaceId ?? "");
    setDirty(false);
  }, [clip.id]);

  useEffect(() => {
    const transforms = suggestedTransforms(clip.text, effectiveKind(clip));
    setTransformId(transforms[0]?.id ?? TRANSFORMS[0].id);
  }, [clip.id]);

  const parsedTags = useMemo(
    () =>
      [
        ...new Set(
          tagsText
            .split(/[,\s]+/)
            .map(cleanTag)
            .filter(Boolean),
        ),
      ],
    [tagsText],
  );

  const transformOptions = useMemo(() => {
    const suggested = suggestedTransforms(clip.text, effectiveKind(clip));
    const ids = new Set(suggested.map((t) => t.id));
    return [...suggested, ...TRANSFORMS.filter((t) => !ids.has(t.id))];
  }, [clip.text, clip.kind]);

  const transformed = useMemo(() => {
    if (!transformId || clip.kind === "image") return "";
    try {
      return runTransform(transformId, text);
    } catch (err) {
      return `Error: ${err instanceof Error ? err.message : "Transform failed"}`;
    }
  }, [transformId, text, clip.kind]);

  const save = async () => {
    await onUpdate(
      clip.id,
      {
        title,
        text,
        note,
        tags: parsedTags,
        status,
        workspaceId,
      },
      "Changes saved",
    );
    setDirty(false);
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
      await onUpdate(clip.id, { clearSnooze: true }, "Unsnoozed");
    } else {
      await onUpdate(
        clip.id,
        { snoozedUntil: ts },
        `Snoozed until ${formatSnoozeUntil(ts)}`,
      );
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

  const copyTransformed = async () => {
    if (!transformed || transformed.startsWith("Error: ")) return;
    await api.copyText(transformed);
    onToast("Copied transformed text");
  };

  return (
    <Sheet open onClose={onClose} title="Clip details" wide>
      <div className="detail-wrap">
        <div className="detail-main">
          <div className="row gap-8 wrap">
            <KindBadge clip={clip} />
            {clip.pinned && (
              <span className="pill" style={{ background: "#ffd93d" }}>
                <Pin size={12} /> Pinned
              </span>
            )}
            {clip.saved && (
              <span className="pill" style={{ background: "#8ce99a" }}>
                <Star size={12} /> Saved
              </span>
            )}
            {clip.archived && (
              <span className="pill" style={{ background: "#dee2e6" }}>
                <Archive size={12} /> Archived
              </span>
            )}
            {clip.sensitive && (
              <span className="pill" style={{ background: "#ffc9c9" }}>
                <Lock size={12} /> Sensitive
              </span>
            )}
            <span className="sp" />
            <button
              type="button"
              className={`icon-btn${clip.pinned ? " on" : ""}`}
              title={clip.pinned ? "Unpin" : "Pin"}
              onClick={() =>
                void onUpdate(
                  clip.id,
                  { pinned: !clip.pinned },
                  clip.pinned ? "Unpinned" : "Pinned",
                )
              }
            >
              <Pin size={15} />
            </button>
            <button
              type="button"
              className={`icon-btn${clip.saved ? " on" : ""}`}
              title={clip.saved ? "Remove from Saved" : "Save"}
              onClick={() =>
                void onUpdate(
                  clip.id,
                  { saved: !clip.saved },
                  clip.saved ? "Removed from Saved" : "Saved",
                )
              }
            >
              <Star size={15} />
            </button>
            <button
              type="button"
              className={`icon-btn${clip.archived ? " on" : ""}`}
              title={clip.archived ? "Unarchive" : "Archive"}
              onClick={() =>
                void onUpdate(
                  clip.id,
                  { archived: !clip.archived },
                  clip.archived ? "Unarchived" : "Archived",
                )
              }
            >
              <Archive size={15} />
            </button>
          </div>

          <div className="detail-preview">
            <ClipPreview
              clip={{ ...clip, text }}
              onToggleCheckbox={toggleCheckbox}
            />
          </div>

          <div className="form-grid">
            <label className="field-label">
              Title
              <input
                className="fld"
                value={title}
                onChange={(e) => {
                  setTitle(e.target.value);
                  setDirty(true);
                }}
                placeholder="Optional title"
              />
            </label>
            <label className="field-label">
              Content
              <textarea
                className="fld"
                rows={6}
                value={text}
                onChange={(e) => {
                  setText(e.target.value);
                  setDirty(true);
                }}
                placeholder="Clip content"
              />
            </label>
            <label className="field-label">
              Annotation
              <textarea
                className="fld"
                rows={3}
                value={note}
                onChange={(e) => {
                  setNote(e.target.value);
                  setDirty(true);
                }}
                placeholder="Add context or a reminder about this clip…"
              />
            </label>
            <label className="field-label">
              Tags (comma or space separated)
              <input
                className="fld"
                value={tagsText}
                onChange={(e) => {
                  setTagsText(e.target.value);
                  setDirty(true);
                }}
                placeholder="design, reading"
              />
            </label>
            {parsedTags.length > 0 && (
              <div className="row gap-6 wrap">
                {parsedTags.map((t) => (
                  <span
                    key={t}
                    className="tag-pill"
                    style={{ background: tagColor(t) }}
                  >
                    #{t}
                  </span>
                ))}
              </div>
            )}
            <div className="row gap-8 wrap">
              <label className="field-label grow">
                Status
                <select
                  className="fld"
                  value={status}
                  onChange={(e) => {
                    setStatus(e.target.value);
                    setDirty(true);
                  }}
                >
                  <option value="">No status</option>
                  {STATUS_LIST.map((s) => (
                    <option key={s.value} value={s.value}>
                      {s.label}
                    </option>
                  ))}
                </select>
              </label>
              <label className="field-label grow">
                Workspace
                <select
                  className="fld"
                  value={workspaceId}
                  onChange={(e) => {
                    setWorkspaceId(e.target.value);
                    setDirty(true);
                  }}
                >
                  <option value="">No workspace</option>
                  {workspaces.map((w) => (
                    <option key={w.id} value={w.id}>
                      {w.name}
                    </option>
                  ))}
                </select>
              </label>
              <div className="row gap-6" style={{ alignSelf: "end" }}>
                {!clip.trashedAt && (
                  <>
                    <button
                      type="button"
                      className="btn"
                      onClick={() => void api.pasteClip(clip.id, false, false).then(() => onToast("Copied"))}
                    >
                      <Copy size={15} /> Copy
                    </button>
                    {effectiveKind(clip) === "link" && isUrl(clip.text.trim()) && (
                      <button
                        type="button"
                        className="btn"
                        onClick={() => void openUrl(normalizeUrl(clip.text.trim()))}
                      >
                        <ArrowUpRight size={15} /> Open
                      </button>
                    )}
                  </>
                )}
              </div>
            </div>
            {!clip.trashedAt && (
              <div className="row gap-6 wrap">
                {effectiveKind(clip) === "link" && (
                  <button type="button" className="btn tiny" onClick={() => void enrich()}>
                    <RefreshCw size={13} /> Refresh link preview
                  </button>
                )}
                {effectiveKind(clip) === "image" && (
                  <button
                    type="button"
                    className="btn tiny"
                    disabled={ocrBusy}
                    onClick={() => void runOcr()}
                  >
                    <ScanText size={13} /> {ocrBusy ? "Reading image…" : "Extract text (OCR)"}
                  </button>
                )}
                <span className="row gap-6 wrap">
                  <Clock size={13} className="mut" />
                  {getSnoozePresets().map((p) => (
                    <button
                      key={p.label}
                      type="button"
                      className="btn tiny"
                      onClick={() => void snooze(p.ts)}
                    >
                      <AlarmClock size={13} /> {p.shortLabel}
                    </button>
                  ))}
                  {clip.snoozedUntil !== undefined && (
                    <button
                      type="button"
                      className="btn tiny pri"
                      onClick={() => void snooze(undefined)}
                    >
                      Wake now
                    </button>
                  )}
                </span>
              </div>
            )}
          </div>

          {clip.kind !== "image" && (
            <div className="transform-box">
              <div className="row gap-6 wrap">
                <Sparkles size={14} />
                <span className="set-sec-ttl">Transform</span>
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
                <span className="sp" />
                <button
                  type="button"
                  className="btn tiny"
                  onClick={() => {
                    setText(transformed);
                    setDirty(true);
                    onToast("Applied transform to draft");
                  }}
                >
                  Use as text
                </button>
                <button
                  type="button"
                  className="btn tiny pri"
                  onClick={() => void copyTransformed()}
                >
                  <Clipboard size={12} /> Copy result
                </button>
              </div>
              <pre className="transform-preview">{transformed.slice(0, 1200)}</pre>
            </div>
          )}
        </div>

        <aside className="detail-side">
          <div className="meta-list">
            <div>
              <span className="mut small">Added</span>
              <span>{formatDateTime(clip.createdAt)}</span>
            </div>
            <div>
              <span className="mut small">Last used</span>
              <span>{formatDateTime(clip.lastUsedAt)}</span>
            </div>
            <div>
              <span className="mut small">Times used</span>
              <span>{clip.useCount}</span>
            </div>
            <div>
              <span className="mut small">Size</span>
              <span>{formatBytes(clip.sizeBytes)}</span>
            </div>
            {clip.sourceApp && (
              <div>
                <span className="mut small">Source app</span>
                <span>{clip.sourceApp}</span>
              </div>
            )}
            {clip.sourceWindow && (
              <div>
                <span className="mut small">Window</span>
                <span>{clip.sourceWindow}</span>
              </div>
            )}
            {clip.imageWidth && clip.imageHeight && (
              <div>
                <span className="mut small">Dimensions</span>
                <span>
                  {clip.imageWidth} × {clip.imageHeight}
                </span>
              </div>
            )}
            {clip.trashedAt && (
              <div>
                <span className="mut small">Trashed</span>
                <span>{formatDateTime(clip.trashedAt)}</span>
              </div>
            )}
            {clip.snoozedUntil !== undefined && (
              <div>
                <span className="mut small">Snoozed until</span>
                <span>{formatSnoozeUntil(clip.snoozedUntil)}</span>
              </div>
            )}
            {clip.ocrText && (
              <div>
                <span className="mut small">OCR text</span>
                <span>{clip.ocrText}</span>
              </div>
            )}
          </div>

          <div className="detail-actions">
            {clip.trashedAt ? (
              <>
                <button
                  type="button"
                  className="btn pri"
                  onClick={() => {
                    onRestore(clip);
                    onClose();
                  }}
                >
                  <RotateCcw size={15} /> Restore
                </button>
                <button
                  type="button"
                  className="btn danger"
                  onClick={() => {
                    onPurge(clip);
                    onClose();
                  }}
                >
                  <Trash2 size={15} /> Delete forever
                </button>
              </>
            ) : (
              <>
                <button
                  type="button"
                  className="btn pri"
                  onClick={() => void save()}
                  disabled={!dirty}
                >
                  Save changes
                </button>
                <button
                  type="button"
                  className="btn"
                  title="Encrypt and move this clip into the Vault"
                  onClick={() => void onMoveToVault(clip)}
                >
                  <Lock size={15} /> Move to Vault
                </button>
                <button
                  type="button"
                  className="btn danger"
                  onClick={() => {
                    onTrash(clip);
                    onClose();
                  }}
                >
                  <Trash2 size={15} /> Move to trash
                </button>
              </>
            )}
          </div>
        </aside>
      </div>
    </Sheet>
  );
}
