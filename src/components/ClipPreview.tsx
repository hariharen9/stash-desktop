import { useEffect, useState } from "react";
import { Eye, EyeOff, Lock } from "lucide-react";
import { api } from "../lib/api";
import {
  detectLanguage,
  detectLinkInfo,
  effectiveKind,
  fallbackTitleFromUrl,
  formatDuration,
  normalizeUrl,
} from "../lib/detect";
import { colorToHex } from "../lib/format";
import { splitHighlight } from "../lib/search";
import type { Clip } from "../lib/types";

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
              {checked ? "✓" : ""}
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

export function ClipPreview({
  clip,
  query = "",
  compact = false,
  onToggleCheckbox,
}: {
  clip: Clip;
  query?: string;
  compact?: boolean;
  onToggleCheckbox?: (lineIndex: number) => void;
}) {
  const kind = effectiveKind(clip);
  const [revealed, setRevealed] = useState(false);
  const [fullImage, setFullImage] = useState<string | null>(null);

  useEffect(() => {
    setRevealed(false);
    setFullImage(null);
  }, [clip.id]);

  useEffect(() => {
    if (kind !== "image" || clip.thumbData) return;
    let cancelled = false;
    void api.getClipImage(clip.id).then((url) => {
      if (!cancelled) setFullImage(url);
    });
    return () => {
      cancelled = true;
    };
  }, [kind, clip.id, clip.thumbData]);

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
    const src = clip.thumbData ?? fullImage;
    return (
      <div className={`clip-image${compact ? " compact" : ""}`}>
        {src ? (
          <img src={src} alt={clip.title || clip.note || "Image clip"} />
        ) : (
          <div className="image-placeholder">Image preview unavailable</div>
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
    return (
      <div className={`link-card${compact ? " compact" : ""}`}>
        {ytThumb && !compact && (
          <img
            className="link-thumb"
            src={ytThumb}
            alt=""
            onError={(e) => {
              (e.currentTarget as HTMLImageElement).style.display = "none";
            }}
          />
        )}
        <div className="link-body">
          <div className="row gap-6 wrap">
            <span
              className="link-kind"
              style={{ background: info.color }}
            >
              {info.label}
            </span>
            <span className="mut small mono">{info.host}</span>
            {info.ytStart ? (
              <span className="time-badge">⏱ {formatDuration(info.ytStart)}</span>
            ) : null}
          </div>
          <div className="link-title">
            <Highlighted text={title} query={query} />
          </div>
          <div className="link-url mono small">
            <Highlighted text={url} query={query} />
          </div>
        </div>
      </div>
    );
  }

  if (kind === "code") {
    const lang = detectLanguage(clip.text);
    return (
      <div className={`code-preview${compact ? " compact" : ""}`}>
        {lang && <span className="lang-pill">{lang}</span>}
        <pre>
          <Highlighted text={clip.text} query={query} />
        </pre>
      </div>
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
