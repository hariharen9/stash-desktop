import { useCallback, useEffect, useRef, useState } from "react";
import { api, onSnipStarted } from "../lib/api";

interface SnipInfo {
  dataUrl: string;
  width: number;
  height: number;
}

interface Selection {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

export function SnipOverlay() {
  const [info, setInfo] = useState<SnipInfo | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [selection, setSelection] = useState<Selection | null>(null);
  const [busy, setBusy] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);

  const load = useCallback(() => {
    setSelection(null);
    setError(null);
    void api
      .getSnipInfo()
      .then((data) => setInfo(data))
      .catch((err) => {
        setInfo(null);
        setError(err instanceof Error ? err.message : "No active snip");
      });
  }, []);

  useEffect(() => {
    load();
    const off = onSnipStarted(() => load());
    return off;
  }, [load]);

  const cancel = useCallback(() => {
    void api.cancelSnip().catch(() => {});
  }, []);

  useEffect(() => {
    const onKey = (ev: KeyboardEvent) => {
      if (ev.key === "Escape") {
        ev.preventDefault();
        cancel();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [cancel]);

  const point = (ev: React.MouseEvent) => {
    const rect = rootRef.current?.getBoundingClientRect();
    if (!rect) return { x: 0, y: 0 };
    return {
      x: Math.max(0, Math.min(rect.width, ev.clientX - rect.left)),
      y: Math.max(0, Math.min(rect.height, ev.clientY - rect.top)),
    };
  };

  const onMouseDown = (ev: React.MouseEvent) => {
    if (ev.button !== 0 || busy) return;
    const p = point(ev);
    setSelection({ x0: p.x, y0: p.y, x1: p.x, y1: p.y });
  };

  const onMouseMove = (ev: React.MouseEvent) => {
    if (!selection) return;
    const p = point(ev);
    setSelection((cur) => (cur ? { ...cur, x1: p.x, y1: p.y } : cur));
  };

  const onMouseUp = async () => {
    if (!selection || !info || busy) return;
    const root = rootRef.current;
    if (!root) return;
    const rect = root.getBoundingClientRect();
    const left = Math.min(selection.x0, selection.x1);
    const top = Math.min(selection.y0, selection.y1);
    const wCss = Math.abs(selection.x1 - selection.x0);
    const hCss = Math.abs(selection.y1 - selection.y0);
    if (wCss < 4 || hCss < 4) {
      setSelection(null);
      return;
    }
    const scaleX = info.width / rect.width;
    const scaleY = info.height / rect.height;
    const x = Math.round(left * scaleX);
    const y = Math.round(top * scaleY);
    const w = Math.max(1, Math.round(wCss * scaleX));
    const h = Math.max(1, Math.round(hCss * scaleY));
    setBusy(true);
    try {
      await api.finishSnip(x, y, w, h);
      setSelection(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Couldn't save snip");
    } finally {
      setBusy(false);
    }
  };

  if (error) {
    return (
      <div className="snip-overlay snip-error" ref={rootRef}>
        <div className="snip-error-card">
          <strong>Snip unavailable</strong>
          <p>{error}</p>
          <button type="button" className="btn" onClick={cancel}>
            Close
          </button>
        </div>
      </div>
    );
  }

  if (!info) {
    return (
      <div className="snip-overlay">
        <div className="snip-hint">Capturing screen…</div>
      </div>
    );
  }

  const rect = selection
    ? {
        left: Math.min(selection.x0, selection.x1),
        top: Math.min(selection.y0, selection.y1),
        width: Math.abs(selection.x1 - selection.x0),
        height: Math.abs(selection.y1 - selection.y0),
      }
    : null;

  const rootRect = rootRef.current?.getBoundingClientRect();
  const dimLabel = selection && rootRect
    ? `${Math.round(Math.abs(selection.x1 - selection.x0) * (info.width / rootRect.width))} × ${Math.round(
        Math.abs(selection.y1 - selection.y0) * (info.height / rootRect.height),
      )}`
    : null;

  return (
    <div
      className="snip-overlay"
      ref={rootRef}
      onMouseDown={onMouseDown}
      onMouseMove={onMouseMove}
      onMouseUp={() => void onMouseUp()}
      onContextMenu={(e) => {
        e.preventDefault();
        cancel();
      }}
    >
      <img
        className="snip-image"
        src={info.dataUrl}
        alt="Screen capture"
        draggable={false}
      />
      {!selection && (
        <div className="snip-hint">
          Drag to snip a region · <kbd>Esc</kbd> to cancel
        </div>
      )}
      {rect && (
        <>
          <div
            className="snip-selection"
            style={{
              left: rect.left,
              top: rect.top,
              width: rect.width,
              height: rect.height,
            }}
          />
          {dimLabel && (
            <div
              className="snip-dim"
              style={{
                left: rect.left,
                top: Math.max(4, rect.top - 26),
              }}
            >
              {dimLabel}
            </div>
          )}
        </>
      )}
      {busy && <div className="snip-hint">Saving snip…</div>}
    </div>
  );
}
