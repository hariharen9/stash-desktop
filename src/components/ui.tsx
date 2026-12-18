import { useEffect, type ReactNode } from "react";
import { X } from "lucide-react";
import { effectiveKind } from "../lib/detect";
import { tagColor } from "../lib/format";
import type { ToastState } from "../hooks/useStash";
import type { ClipKind } from "../lib/types";

export const KIND_STYLES: Record<
  ClipKind,
  { label: string; color: string; icon: string }
> = {
  text: { label: "note", color: "#8ce99a", icon: "✎" },
  link: { label: "link", color: "#74c0fc", icon: "↗" },
  image: { label: "image", color: "#ff7eb6", icon: "▧" },
  code: { label: "code", color: "#d0bfff", icon: "⌘" },
  color: { label: "color", color: "#ffd93d", icon: "◉" },
  table: { label: "table", color: "#ffa94d", icon: "▦" },
  files: { label: "files", color: "#c0eb75", icon: "📁" },
};

export function KindBadge({ clip }: { clip: { kind: ClipKind; text: string } }) {
  const kind = effectiveKind(clip as Parameters<typeof effectiveKind>[0]);
  const style = KIND_STYLES[kind] ?? KIND_STYLES.text;
  return (
    <span className="kind-badge" style={{ background: style.color }}>
      {style.icon} {style.label}
    </span>
  );
}

export function TagPill({
  tag,
  active,
  onClick,
  onRemove,
}: {
  tag: string;
  active?: boolean;
  onClick?: () => void;
  onRemove?: () => void;
}) {
  const bg = tagColor(tag);
  const Comp = onClick ? "button" : "span";
  return (
    <Comp
      type={onClick ? "button" : undefined}
      className={`tag-pill${active ? " on" : ""}`}
      style={{ background: bg }}
      onClick={
        onClick
          ? (e: React.MouseEvent) => {
              e.stopPropagation();
              onClick();
            }
          : undefined
      }
    >
      #{tag}
      {onRemove && (
        <span
          role="button"
          tabIndex={0}
          className="tag-x"
          onClick={(e) => {
            e.stopPropagation();
            onRemove();
          }}
        >
          ×
        </span>
      )}
    </Comp>
  );
}

export function Kbd({ children }: { children: ReactNode }) {
  return <kbd>{children}</kbd>;
}

export function Toast({
  toast,
  onDismiss,
}: {
  toast: ToastState | null;
  onDismiss: () => void;
}) {
  if (!toast) return null;
  return (
    <div className="toast" role="status" key={toast.id}>
      <span>{toast.message}</span>
      {toast.actionLabel && (
        <button
          type="button"
          className="toast-action"
          onClick={() => {
            toast.onAction?.();
            onDismiss();
          }}
        >
          {toast.actionLabel}
        </button>
      )}
    </div>
  );
}

export function Sheet({
  open,
  onClose,
  children,
  wide,
  title,
}: {
  open: boolean;
  onClose: () => void;
  children: ReactNode;
  wide?: boolean;
  title?: string;
}) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  if (!open) return null;
  return (
    <div
      className="sheet-backdrop"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className={`sheet-card${wide ? " wide" : ""}`} role="dialog" aria-modal="true">
        <div className="sheet-head">
          <span className="sheet-title">{title ?? ""}</span>
          <button type="button" className="icon-btn" onClick={onClose} aria-label="Close">
            <X size={18} />
          </button>
        </div>
        <div className="sheet-body">{children}</div>
      </div>
    </div>
  );
}

export function EmptyState({
  title,
  body,
  action,
}: {
  title: string;
  body: string;
  action?: ReactNode;
}) {
  return (
    <div className="empty-state">
      <div className="empty-mark">◒</div>
      <h3>{title}</h3>
      <p>{body}</p>
      {action}
    </div>
  );
}
