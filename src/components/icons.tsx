import {
  AlarmClock,
  AlignLeft,
  Archive,
  BookOpen,
  CheckCircle2,
  CircleX,
  ClipboardList,
  Code2,
  ExternalLink,
  FileText,
  Folder,
  Image as ImageIcon,
  Layers,
  Link2,
  MessageCircle,
  MessagesSquare,
  Music2,
  Newspaper,
  Package,
  Palette,
  PhoneCall,
  Pin,
  PlayCircle,
  Sparkles,
  Star,
  Table2,
  Tag,
  Trash2,
  Type,
  Video,
  XCircle,
  History,
  type LucideIcon,
} from "lucide-react";
import type { ClipKind, ItemStatus } from "../lib/types";

const FILTER_ICONS: Record<string, LucideIcon> = {
  all: Layers,
  saved: Star,
  pinned: Pin,
  history: History,
  snoozed: AlarmClock,
  resurface: Sparkles,
  link: Link2,
  image: ImageIcon,
  code: Code2,
  color: Palette,
  text: Type,
  table: Table2,
  files: Folder,
  archived: Archive,
  trash: Trash2,
  untagged: Tag,
  videos: Video,
  pdfs: FileText,
  snippets: ClipboardList,
};

const FILTER_COLORS: Record<string, string> = {
  all: "#495057",
  saved: "#f08c00",
  pinned: "#e64980",
  history: "#228be6",
  snoozed: "#7950f2",
  resurface: "#0c8599",
  link: "#1c7ed6",
  image: "#e64980",
  code: "#7950f2",
  color: "#f08c00",
  text: "#2f9e44",
  table: "#e8590c",
  files: "#5c940d",
  archived: "#868e96",
  trash: "#e03131",
  untagged: "#0c8599",
  videos: "#e03131",
  pdfs: "#e8590c",
  snippets: "#f08c00",
};

export function FilterIcon({
  id,
  size = 15,
  color,
}: {
  id: string;
  size?: number;
  color?: string;
}) {
  const Icon = FILTER_ICONS[id] ?? Layers;
  return (
    <Icon
      size={size}
      color={color ?? FILTER_COLORS[id] ?? "currentColor"}
      strokeWidth={2.2}
      aria-hidden="true"
    />
  );
}

const KIND_ICONS: Record<ClipKind, LucideIcon> = {
  text: AlignLeft,
  link: Link2,
  image: ImageIcon,
  code: Code2,
  color: Palette,
  table: Table2,
  files: Folder,
};

const KIND_COLORS: Record<ClipKind, string> = {
  text: "#1b4332",
  link: "#0b4f8a",
  image: "#8a1c4f",
  code: "#3b2a8a",
  color: "#7a4a00",
  table: "#7a3300",
  files: "#365314",
};

export function KindIcon({
  kind,
  size = 12,
  color,
}: {
  kind: ClipKind;
  size?: number;
  color?: string;
}) {
  const Icon = KIND_ICONS[kind] ?? AlignLeft;
  return (
    <Icon
      size={size}
      color={color ?? KIND_COLORS[kind] ?? "currentColor"}
      strokeWidth={2.4}
      aria-hidden="true"
    />
  );
}

const STATUS_ICONS: Record<ItemStatus, LucideIcon> = {
  shortlisted: Star,
  contacted: PhoneCall,
  visited: CheckCircle2,
  ruled_out: XCircle,
};

const STATUS_COLORS: Record<ItemStatus, string> = {
  shortlisted: "#b35c00",
  contacted: "#1864ab",
  visited: "#2b8a3e",
  ruled_out: "#c92a2a",
};

export function StatusIcon({
  value,
  size = 12,
  color,
}: {
  value: ItemStatus | string;
  size?: number;
  color?: string;
}) {
  const key = value as ItemStatus;
  const Icon = STATUS_ICONS[key] ?? CircleX;
  return (
    <Icon
      size={size}
      color={color ?? STATUS_COLORS[key] ?? "currentColor"}
      strokeWidth={2.3}
      aria-hidden="true"
    />
  );
}

const LINK_KIND_ICONS: Record<string, LucideIcon> = {
  youtube: PlayCircle,
  vimeo: Video,
  github: Code2,
  x: MessageCircle,
  reddit: MessageCircle,
  hn: Newspaper,
  stackoverflow: MessagesSquare,
  npm: Package,
  pypi: Package,
  spotify: Music2,
  figma: Palette,
  wikipedia: BookOpen,
  pdf: FileText,
  image: ImageIcon,
  link: ExternalLink,
};

export function LinkKindIcon({
  kind,
  size = 11,
  color = "#161616",
}: {
  kind: string;
  size?: number;
  color?: string;
}) {
  const Icon = LINK_KIND_ICONS[kind] ?? ExternalLink;
  return <Icon size={size} color={color} strokeWidth={2.3} aria-hidden="true" />;
}
