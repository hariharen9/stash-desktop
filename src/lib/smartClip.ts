import type { Clip } from "./types";

export type SmartSubKind =
  | "jwt"
  | "command"
  | "json"
  | "env"
  | "datetime"
  | "coords"
  | "email"
  | "phone"
  | "ip"
  | "uuid"
  | "cron"
  | "regex"
  | "markdown"
  | "semver";

export interface JwtInfo {
  header: Record<string, unknown>;
  payload: Record<string, unknown>;
  alg?: string;
  sub?: string;
  iss?: string;
  exp?: number;
  iat?: number;
  expired?: boolean;
}

export interface CommandInfo {
  command: string;
  tool: string;
  lines: number;
  dangerous: string | null;
}

export interface JsonInfo {
  rootType: "object" | "array";
  count: number;
  depth: number;
  minified: boolean;
}

export interface EnvEntry {
  key: string;
  value: string;
  secret: boolean;
}

export interface DateTimeInfo {
  ms: number;
  iso: string;
  local: string;
  utc: string;
  unixSec: number;
  relative: string;
  sourceFormat: string;
}

export interface CoordsInfo {
  lat: number;
  lng: number;
  display: string;
  mapsUrl: string;
  osmUrl: string;
}

export interface EmailInfo {
  emails: string[];
  domain: string;
  mailto: string;
}

export interface PhoneInfo {
  raw: string;
  normalized: string;
  tel: string;
}

export interface IpInfo {
  value: string;
  version: 4 | 6;
  scope: "loopback" | "private" | "link-local" | "public";
  cidr?: string;
}

export interface UuidInfo {
  value: string;
  version: number;
  v7TimestampMs?: number;
}

export interface CronInfo {
  expression: string;
  description: string;
}

export interface RegexInfo {
  pattern: string;
  flags: string;
  flagLabels: string[];
}

export interface SemverInfo {
  raw: string;
  major: number;
  minor: number;
  patch: number;
  prerelease?: string;
}

export type SmartClipAnalysis =
  | { type: "jwt"; label: "JWT"; color: "#ff8787"; data: JwtInfo }
  | { type: "command"; label: "CLI"; color: "#b2f2bb"; data: CommandInfo }
  | { type: "json"; label: "JSON"; color: "#ffe066"; data: JsonInfo }
  | { type: "env"; label: "ENV"; color: "#ffc9c9"; data: EnvEntry[] }
  | { type: "datetime"; label: "TIME"; color: "#d0bfff"; data: DateTimeInfo }
  | { type: "coords"; label: "GPS"; color: "#96f2d7"; data: CoordsInfo }
  | { type: "email"; label: "EMAIL"; color: "#a5d8ff"; data: EmailInfo }
  | { type: "phone"; label: "PHONE"; color: "#99e9f2"; data: PhoneInfo }
  | { type: "ip"; label: "IP"; color: "#bac8ff"; data: IpInfo }
  | { type: "uuid"; label: "UUID"; color: "#e5dbff"; data: UuidInfo }
  | { type: "cron"; label: "CRON"; color: "#ffd8a8"; data: CronInfo }
  | { type: "regex"; label: "REGEX"; color: "#fcc2d7"; data: RegexInfo }
  | { type: "markdown"; label: "MD"; color: "#e9ecef"; data: { headingCount: number } }
  | { type: "semver"; label: "VER"; color: "#c0eb75"; data: SemverInfo };

const JWT_RE = /^eyJ[A-Za-z0-9_-]{8,}\.eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}$/;
const UUID_RE = /^([0-9a-f]{8})-([0-9a-f]{4})-([1-8][0-9a-f]{3})-([89ab][0-9a-f]{3})-([0-9a-f]{12})$/i;
const EMAIL_SINGLE_RE = /^[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,24}$/;
const EMAIL_EXTRACT_RE = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,24}/g;
const COORDS_RE = /^(-?\d{1,2}(?:\.\d{1,10})?)\s*,\s*(-?\d{1,3}(?:\.\d{1,10})?)$/;
const IPV4_RE = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})(\/(\d{1,2}))?$/;
const IPV6_RE = /^([0-9a-fA-F]{0,4}:){2,7}[0-9a-fA-F]{0,4}(\/(\d{1,3}))?$/;
const SEMVER_RE = /^v?(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?(?:\+[0-9A-Za-z.-]+)?$/;
const REGEX_LITERAL_RE = /^\/(.+)\/([dgimsuvy]*)$/;
const ISO_DATE_RE =
  /^\d{4}-\d{2}-\d{2}(?:[T\s]\d{2}:\d{2}(?::\d{2}(?:\.\d{1,9})?)?(?:Z|[+-]\d{2}:?\d{2})?)?$/;
const PHONE_RE = /^(?:\+\d{1,3}[\s.-]?)?(?:\(\d{2,4}\)[\s.-]?)?\d[\d\s.-]{6,14}\d$/;
const SECRET_KEY_RE =
  /(secret|token|password|passwd|pwd|api[_-]?key|private[_-]?key|auth|credential|cookie|cert|database_url|db_pass|connection_string)/i;
const ENV_LINE_RE = /^(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)$/;
const CHECKLIST_RE = /^- \[( |x|X)\]\s+/m;

const CLI_TOOLS = new Set([
  "git", "docker", "docker-compose", "podman", "npm", "npx", "pnpm", "yarn", "bun",
  "cargo", "rustc", "rustup", "pip", "pip3", "python", "python3", "uv", "poetry",
  "curl", "wget", "http", "ssh", "scp", "sftp", "rsync", "kubectl", "helm",
  "terraform", "tofu", "brew", "apt", "apt-get", "dnf", "pacman", "winget", "choco",
  "powershell", "pwsh", "sudo", "psql", "mysql", "sqlite3", "redis-cli", "mongosh",
  "gh", "vercel", "netlify", "flyctl", "aws", "gcloud", "az", "flutter", "dart",
  "go", "dotnet", "java", "javac", "mvn", "gradle", "node", "deno", "php", "composer",
  "ruby", "bundle", "rails", "make", "cmake", "ninja", "ffmpeg", "jq", "rg", "grep",
  "find", "sed", "awk", "tar", "unzip", "chmod", "chown", "rm", "cp", "mv", "mkdir",
  "ls", "cat", "head", "tail", "cd", "export", "env", "xattr", "kill", "pkill",
  "systemctl", "journalctl", "nginx", "caddy",
]);

const DANGER_PATTERNS: Array<{ re: RegExp; reason: string }> = [
  { re: /\brm\s+-[a-z]*r[a-z]*f|\brm\s+-[a-z]*f[a-z]*r/i, reason: "Recursive force delete" },
  { re: /\bgit\s+push\b.*(?:\s--force\b|\s-f\b)/i, reason: "Force push" },
  { re: /\bgit\s+reset\s+--hard\b/i, reason: "Hard reset discards changes" },
  { re: /\bgit\s+clean\s+-[a-z]*f/i, reason: "Deletes untracked files" },
  { re: /\b(?:DROP\s+TABLE|DROP\s+DATABASE|TRUNCATE\s+TABLE)\b/i, reason: "Destructive SQL" },
  { re: /\bchmod\s+(?:-R\s+)?777\b/i, reason: "World-writable permissions" },
  { re: /\bdd\s+if=/i, reason: "Low-level disk write" },
  { re: /\bmkfs\b/i, reason: "Formats filesystem" },
  { re: /\|\s*(?:sudo\s+)?(?:sh|bash|zsh)\b/i, reason: "Pipes remote script to shell" },
  { re: /^\s*sudo\b/i, reason: "Runs with elevated privileges" },
];

const FLAG_LABELS: Record<string, string> = {
  g: "global",
  i: "ignoreCase",
  m: "multiline",
  s: "dotAll",
  u: "unicode",
  v: "unicodeSets",
  y: "sticky",
  d: "indices",
};

const WEEKDAYS: Record<string, string> = {
  "0": "Sun", "7": "Sun", "1": "Mon", "2": "Tue", "3": "Wed",
  "4": "Thu", "5": "Fri", "6": "Sat",
};

function decodeBase64Url(input: string): string | null {
  try {
    const norm = input.replace(/-/g, "+").replace(/_/g, "/");
    const padded = norm + "=".repeat((4 - (norm.length % 4)) % 4);
    const bin = atob(padded);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return new TextDecoder().decode(bytes);
  } catch {
    return null;
  }
}

function parseJwt(t: string): JwtInfo | null {
  if (!JWT_RE.test(t)) return null;
  const parts = t.split(".");
  if (parts.length !== 3) return null;
  const hRaw = decodeBase64Url(parts[0]);
  const pRaw = decodeBase64Url(parts[1]);
  if (!hRaw || !pRaw) return null;
  try {
    const header = JSON.parse(hRaw) as Record<string, unknown>;
    const payload = JSON.parse(pRaw) as Record<string, unknown>;
    const exp = typeof payload.exp === "number" ? payload.exp : undefined;
    const iat = typeof payload.iat === "number" ? payload.iat : undefined;
    return {
      header,
      payload,
      alg: typeof header.alg === "string" ? header.alg : undefined,
      sub: typeof payload.sub === "string" ? payload.sub : undefined,
      iss: typeof payload.iss === "string" ? payload.iss : undefined,
      exp,
      iat,
      expired: exp !== undefined ? exp * 1000 < Date.now() : undefined,
    };
  } catch {
    return null;
  }
}

function jsonDepth(val: unknown, current = 0): number {
  if (current > 12 || val === null || typeof val !== "object") return current;
  if (Array.isArray(val)) {
    if (val.length === 0) return current + 1;
    return Math.max(...val.slice(0, 20).map((v) => jsonDepth(v, current + 1)));
  }
  const vals = Object.values(val as Record<string, unknown>);
  if (vals.length === 0) return current + 1;
  return Math.max(...vals.slice(0, 20).map((v) => jsonDepth(v, current + 1)));
}

function parseJsonInfo(t: string): JsonInfo | null {
  const looksObj = t.startsWith("{") && t.endsWith("}");
  const looksArr = t.startsWith("[") && t.endsWith("]");
  if (!looksObj && !looksArr) return null;
  try {
    const parsed = JSON.parse(t);
    if (parsed === null || typeof parsed !== "object") return null;
    const isArr = Array.isArray(parsed);
    return {
      rootType: isArr ? "array" : "object",
      count: isArr ? parsed.length : Object.keys(parsed).length,
      depth: jsonDepth(parsed),
      minified: !t.includes("\n"),
    };
  } catch {
    return null;
  }
}

function parseEnv(t: string): EnvEntry[] | null {
  const rawLines = t.split("\n").map((l) => l.trim());
  const contentLines = rawLines.filter((l) => l && !l.startsWith("#"));
  if (contentLines.length < 2) return null;
  const entries: EnvEntry[] = [];
  for (const line of contentLines) {
    const m = line.match(ENV_LINE_RE);
    if (!m) return null;
    const key = m[1];
    // Require uppercase-ish env keys or at least valid identifiers without JS assignment noise.
    if (key === key.toLowerCase() && !key.includes("_")) return null;
    entries.push({
      key,
      value: m[2].replace(/^['"]|['"]$/g, ""),
      secret: SECRET_KEY_RE.test(key),
    });
  }
  return entries.length >= 2 ? entries : null;
}

function parseCommand(t: string): CommandInfo | null {
  const trimmed = t.trim();
  if (!trimmed || trimmed.length > 2000) return null;
  // Don't misclassify JSON, URLs, or full code blocks with braces/functions.
  if (trimmed.startsWith("{") || trimmed.startsWith("[") || /^https?:\/\//i.test(trimmed)) {
    return null;
  }
  if (/\b(?:function\s+\w+|const\s+\w+\s*=|let\s+\w+\s*=|interface\s+\w+|pub\s+fn|class\s+\w+)/.test(trimmed)) {
    return null;
  }
  const lines = trimmed.split("\n").filter((l) => l.trim());
  if (lines.length > 10) return null;

  const firstRaw = lines[0].trim();
  const stripped = firstRaw.replace(/^(?:\$|#|>|PS [^>]*>)\s+/, "");
  const firstToken = stripped.split(/\s+/)[0]?.toLowerCase() ?? "";
  const isTool = CLI_TOOLS.has(firstToken);
  const hasExplicitPrompt = /^(?:\$|>)\s+\S/.test(firstRaw);
  if (!isTool && !hasExplicitPrompt) return null;
  // Single bare word like "git" or "make" is usually prose, not a command.
  if (lines.length === 1 && stripped.split(/\s+/).length < 2 && !hasExplicitPrompt) {
    return null;
  }

  let dangerous: string | null = null;
  for (const pat of DANGER_PATTERNS) {
    if (pat.re.test(trimmed)) {
      dangerous = pat.reason;
      break;
    }
  }
  return {
    command: trimmed,
    tool: firstToken || "sh",
    lines: lines.length,
    dangerous,
  };
}

function relativeTimeLabel(ms: number): string {
  const diff = ms - Date.now();
  const abs = Math.abs(diff);
  const min = 60_000;
  const hr = 60 * min;
  const day = 24 * hr;
  const fmt = (n: number, unit: string) =>
    diff >= 0 ? `in ${n}${unit}` : `${n}${unit} ago`;
  if (abs < min) return "just now";
  if (abs < hr) return fmt(Math.round(abs / min), "m");
  if (abs < day) return fmt(Math.round(abs / hr), "h");
  if (abs < 30 * day) return fmt(Math.round(abs / day), "d");
  if (abs < 365 * day) return fmt(Math.round(abs / (30 * day)), "mo");
  return fmt(Math.round(abs / (365 * day)), "y");
}

function parseDateTime(t: string): DateTimeInfo | null {
  let ms: number | null = null;
  let sourceFormat = "ISO 8601";

  if (/^\d{10}$/.test(t)) {
    ms = Number(t) * 1000;
    sourceFormat = "Unix seconds";
  } else if (/^\d{13}$/.test(t)) {
    ms = Number(t);
    sourceFormat = "Unix ms";
  } else if (ISO_DATE_RE.test(t)) {
    const parsed = Date.parse(t);
    if (Number.isFinite(parsed)) ms = parsed;
    sourceFormat = "ISO 8601";
  } else {
    return null;
  }

  if (ms === null) return null;
  const minMs = Date.UTC(1990, 0, 1);
  const maxMs = Date.UTC(2100, 0, 1);
  if (ms < minMs || ms > maxMs) return null;

  const d = new Date(ms);
  return {
    ms,
    iso: d.toISOString(),
    local: d.toLocaleString(undefined, {
      dateStyle: "medium",
      timeStyle: "short",
    }),
    utc: d.toUTCString().replace("GMT", "UTC"),
    unixSec: Math.floor(ms / 1000),
    relative: relativeTimeLabel(ms),
    sourceFormat,
  };
}

function parseCoords(t: string): CoordsInfo | null {
  const m = t.match(COORDS_RE);
  if (!m) return null;
  // Require at least one decimal point so "12, 34" isn't treated as coordinates.
  if (!m[1].includes(".") && !m[2].includes(".")) return null;
  const lat = Number(m[1]);
  const lng = Number(m[2]);
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;
  if (lat < -90 || lat > 90 || lng < -180 || lng > 180) return null;
  return {
    lat,
    lng,
    display: `${lat.toFixed(5)}, ${lng.toFixed(5)}`,
    mapsUrl: `https://www.google.com/maps?q=${lat},${lng}`,
    osmUrl: `https://www.openstreetmap.org/?mlat=${lat}&mlon=${lng}#map=15/${lat}/${lng}`,
  };
}

function parseIp(t: string): IpInfo | null {
  const v4 = t.match(IPV4_RE);
  if (v4) {
    const octets = [Number(v4[1]), Number(v4[2]), Number(v4[3]), Number(v4[4])];
    if (octets.some((o) => o < 0 || o > 255)) return null;
    const cidr = v4[6];
    if (cidr !== undefined && (Number(cidr) < 0 || Number(cidr) > 32)) return null;
    let scope: IpInfo["scope"] = "public";
    if (octets[0] === 127) scope = "loopback";
    else if (
      octets[0] === 10 ||
      (octets[0] === 172 && octets[1] >= 16 && octets[1] <= 31) ||
      (octets[0] === 192 && octets[1] === 168)
    ) {
      scope = "private";
    } else if (octets[0] === 169 && octets[1] === 254) {
      scope = "link-local";
    }
    return { value: t, version: 4, scope, cidr };
  }
  if (t.includes(":") && IPV6_RE.test(t) && t.length <= 49) {
    const lower = t.toLowerCase();
    const scope: IpInfo["scope"] =
      lower === "::1"
        ? "loopback"
        : lower.startsWith("fe80:")
          ? "link-local"
          : lower.startsWith("fc") || lower.startsWith("fd")
            ? "private"
            : "public";
    return { value: t, version: 6, scope };
  }
  return null;
}

function parseUuid(t: string): UuidInfo | null {
  const m = t.match(UUID_RE);
  if (!m) return null;
  const version = Number(m[3][0]);
  let v7TimestampMs: number | undefined;
  if (version === 7) {
    const hexMs = m[1] + m[2];
    const parsed = parseInt(hexMs, 16);
    if (Number.isFinite(parsed) && parsed > Date.UTC(2000, 0, 1) && parsed < Date.UTC(2100, 0, 1)) {
      v7TimestampMs = parsed;
    }
  }
  return { value: t.toLowerCase(), version, v7TimestampMs };
}

function validCronField(field: string, min: number, max: number): boolean {
  if (field === "*") return true;
  return field.split(",").every((part) => {
    const [range, step] = part.split("/");
    if (step !== undefined && (!/^\d+$/.test(step) || Number(step) < 1)) return false;
    if (range === "*") return true;
    const bounds = range.split("-");
    if (bounds.length > 2) return false;
    return bounds.every((b) => {
      if (!/^\d+$/.test(b)) return false;
      const n = Number(b);
      return n >= min && n <= max;
    });
  });
}

function describeCron(fields: string[]): string {
  const [min, hr, dom, mon, dow] = fields;
  const pad = (s: string) => s.padStart(2, "0");
  if (min === "*" && hr === "*" && dom === "*" && mon === "*" && dow === "*") {
    return "Every minute";
  }
  if (/^\*\/(\d+)$/.test(min) && hr === "*" && dom === "*" && mon === "*" && dow === "*") {
    return `Every ${min.slice(2)} minutes`;
  }
  if (min === "0" && /^\*\/(\d+)$/.test(hr) && dom === "*" && mon === "*" && dow === "*") {
    return `Every ${hr.slice(2)} hours`;
  }
  if (/^\d+$/.test(min) && /^\d+$/.test(hr) && dom === "*" && mon === "*") {
    const time = `${pad(hr)}:${pad(min)}`;
    if (dow === "*") return `Every day at ${time}`;
    if (dow === "1-5") return `Weekdays (Mon–Fri) at ${time}`;
    if (dow === "0,6" || dow === "6,0") return `Weekends at ${time}`;
    if (WEEKDAYS[dow]) return `Every ${WEEKDAYS[dow]} at ${time}`;
  }
  if (/^\d+$/.test(min) && /^\d+$/.test(hr) && /^\d+$/.test(dom) && mon === "*" && dow === "*") {
    return `Monthly on day ${dom} at ${pad(hr)}:${pad(min)}`;
  }
  return `Schedule: ${fields.join(" ")}`;
}

function parseCron(t: string): CronInfo | null {
  if (t.includes("\n")) return null;
  const fields = t.split(/\s+/);
  if (fields.length !== 5) return null;
  if (
    !validCronField(fields[0], 0, 59) ||
    !validCronField(fields[1], 0, 23) ||
    !validCronField(fields[2], 1, 31) ||
    !validCronField(fields[3], 1, 12) ||
    !validCronField(fields[4], 0, 7)
  ) {
    return null;
  }
  // Reject trivial all-number inputs without wildcards/steps/ranges if weird? 5 valid cron fields are rare in prose.
  if (fields.every((f) => /^\d+$/.test(f)) && Number(fields[2]) === 0) return null;
  return { expression: fields.join(" "), description: describeCron(fields) };
}

function parseRegex(t: string): RegexInfo | null {
  if (t.includes("\n") || t.length < 3 || t.length > 500) return null;
  const m = t.match(REGEX_LITERAL_RE);
  if (!m) return null;
  const [, pattern, flags] = m;
  // Avoid matching file paths like /usr/local/bin.
  if (!pattern || pattern.split("/").length > 3) return null;
  try {
    new RegExp(pattern, flags);
  } catch {
    return null;
  }
  const flagLabels = [...new Set(flags.split(""))]
    .map((f) => FLAG_LABELS[f])
    .filter(Boolean);
  return { pattern, flags, flagLabels };
}

function parseEmail(t: string): EmailInfo | null {
  if (t.toLowerCase().startsWith("mailto:")) {
    const addr = t.slice(7).split("?")[0].trim();
    if (EMAIL_SINGLE_RE.test(addr)) {
      return {
        emails: [addr],
        domain: addr.split("@")[1],
        mailto: t,
      };
    }
  }
  if (EMAIL_SINGLE_RE.test(t)) {
    return {
      emails: [t],
      domain: t.split("@")[1],
      mailto: `mailto:${t}`,
    };
  }
  // Pure list of emails (e.g. copied from "To:" line).
  const tokens = t.split(/[\s,;]+/).filter(Boolean);
  if (tokens.length >= 2 && tokens.length <= 20 && tokens.every((tok) => EMAIL_SINGLE_RE.test(tok))) {
    const unique = [...new Set(tokens)];
    return {
      emails: unique,
      domain: unique[0].split("@")[1],
      mailto: `mailto:${unique.join(",")}`,
    };
  }
  return null;
}

function parsePhone(t: string): PhoneInfo | null {
  if (!PHONE_RE.test(t)) return null;
  const digits = t.replace(/\D/g, "");
  if (digits.length < 7 || digits.length > 15) return null;
  // Exclude plain 10-digit/13-digit Unix timestamps without separators.
  if (/^\d{10}$/.test(t) || /^\d{13}$/.test(t)) return null;
  // Exclude IP addresses and dates.
  if (t.includes("/") || /^\d{4}-\d{2}-\d{2}$/.test(t)) return null;
  const normalized = (t.startsWith("+") ? "+" : "") + digits;
  return { raw: t, normalized, tel: `tel:${normalized}` };
}

function parseSemver(t: string): SemverInfo | null {
  const m = t.match(SEMVER_RE);
  if (!m) return null;
  return {
    raw: t,
    major: Number(m[1]),
    minor: Number(m[2]),
    patch: Number(m[3]),
    prerelease: m[4],
  };
}

function parseMarkdown(t: string): { headingCount: number } | null {
  if (CHECKLIST_RE.test(t)) return null;
  const lines = t.split("\n");
  if (lines.length < 2) return null;
  let score = 0;
  let headingCount = 0;
  for (const raw of lines) {
    const line = raw.trim();
    if (/^#{1,6}\s+\S/.test(line)) {
      score += 2;
      headingCount += 1;
    }
    if (/^>\s+\S/.test(line)) score += 1;
    if (/^[-*+]\s+\S/.test(line)) score += 1;
    if (/\*\*[^*\n]+\*\*/.test(line)) score += 1;
    if (/\[[^\]]+\]\(https?:\/\/[^)]+\)/.test(line)) score += 2;
    if (/^```/.test(line)) score += 2;
  }
  return score >= 3 ? { headingCount } : null;
}

export function extractEmailsFromText(t: string): string[] {
  return [...new Set(t.match(EMAIL_EXTRACT_RE) ?? [])];
}

const MAX_SMART_CLIP_CHARS = 64 * 1024;
const smartCache = new Map<string, SmartClipAnalysis | null>();

/**
 * Analyze a clip and return its rich smart sub-type (if detected).
 * Runs purely client-side with zero DB migration needed.
 * Results are cached in a bounded Map so cards & previews don't re-parse.
 */
export function analyzeSmartClip(clip: Pick<Clip, "kind" | "text" | "sensitive">): SmartClipAnalysis | null {
  if (clip.sensitive) return null;
  if (clip.kind === "image" || clip.kind === "files" || clip.kind === "color" || clip.kind === "table" || clip.kind === "link") {
    return null;
  }
  const text = clip.text;
  if (!text || text.length > MAX_SMART_CLIP_CHARS) return null;
  const cacheKey = `${clip.kind}\u0000${text.length}\u0000${text.slice(0, 48)}\u0000${text.slice(-24)}`;
  const cached = smartCache.get(cacheKey);
  if (cached !== undefined) return cached;
  const res = analyzeSmartClipUncached(text);
  if (smartCache.size > 400) {
    const first = smartCache.keys().next().value;
    if (first !== undefined) smartCache.delete(first);
  }
  smartCache.set(cacheKey, res);
  return res;
}

function analyzeSmartClipUncached(raw: string): SmartClipAnalysis | null {
  const t = raw.trim();
  if (!t) return null;

  // High-specificity single-token formats first.
  const jwt = parseJwt(t);
  if (jwt) return { type: "jwt", label: "JWT", color: "#ff8787", data: jwt };

  const json = parseJsonInfo(t);
  if (json) return { type: "json", label: "JSON", color: "#ffe066", data: json };

  const uuid = parseUuid(t);
  if (uuid) return { type: "uuid", label: "UUID", color: "#e5dbff", data: uuid };

  const coords = parseCoords(t);
  if (coords) return { type: "coords", label: "GPS", color: "#96f2d7", data: coords };

  const ip = parseIp(t);
  if (ip) return { type: "ip", label: "IP", color: "#bac8ff", data: ip };

  const semver = parseSemver(t);
  if (semver) return { type: "semver", label: "VER", color: "#c0eb75", data: semver };

  const email = parseEmail(t);
  if (email) return { type: "email", label: "EMAIL", color: "#a5d8ff", data: email };

  const dt = parseDateTime(t);
  if (dt) return { type: "datetime", label: "TIME", color: "#d0bfff", data: dt };

  const phone = parsePhone(t);
  if (phone) return { type: "phone", label: "PHONE", color: "#99e9f2", data: phone };

  const cron = parseCron(t);
  if (cron) return { type: "cron", label: "CRON", color: "#ffd8a8", data: cron };

  const regex = parseRegex(t);
  if (regex) return { type: "regex", label: "REGEX", color: "#fcc2d7", data: regex };

  const env = parseEnv(t);
  if (env) return { type: "env", label: "ENV", color: "#ffc9c9", data: env };

  const cmd = parseCommand(t);
  if (cmd) return { type: "command", label: "CLI", color: "#b2f2bb", data: cmd };

  const md = parseMarkdown(t);
  if (md) return { type: "markdown", label: "MD", color: "#e9ecef", data: md };

  return null;
}
