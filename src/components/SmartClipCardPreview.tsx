import { useState, type ReactNode } from "react";
import {
  AlertTriangle,
  ArrowUpRight,
  Check,
  Clock,
  Copy,
  Eye,
  EyeOff,
  KeyRound,
  Mail,
  MapPin,
  Network,
  Phone,
  ShieldCheck,
  Terminal,
} from "lucide-react";
import { api, openUrl } from "../lib/api";
import { formatDateTime } from "../lib/format";
import type { SmartClipAnalysis } from "../lib/smartClip";

export function SmartClipCardPreview({
  analysis,
  compact = false,
  rawText = "",
}: {
  analysis: SmartClipAnalysis;
  compact?: boolean;
  rawText?: string;
}) {
  const [revealSecrets, setRevealSecrets] = useState(false);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  const copyQuick = (key: string, text: string) => {
    void api.copyText(text);
    setCopiedKey(key);
    window.setTimeout(() => setCopiedKey((cur) => (cur === key ? null : cur)), 1400);
  };

  switch (analysis.type) {
    case "jwt": {
      const { alg, sub, iss, exp, expired, payload } = analysis.data;
      const prettyPayload = JSON.stringify(payload, null, 2);
      return (
        <div className="sc-box sc-jwt">
          <div className="row gap-6 wrap">
            <span className="sc-pill" style={{ background: "#ffe3e3", color: "#c92a2a" }}>
              <KeyRound size={10} /> {alg ?? "JWT"}
            </span>
            {expired !== undefined && (
              <span
                className="sc-pill"
                style={{
                  background: expired ? "#ffc9c9" : "#d3f9d8",
                  color: expired ? "#c92a2a" : "#2b8a3e",
                }}
              >
                {expired ? "Expired" : "Valid"}
              </span>
            )}
            <span className="sp" />
            <button
              type="button"
              className="sc-mini-btn"
              title="Copy decoded JSON payload"
              onClick={(e) => {
                e.stopPropagation();
                copyQuick("jwt", prettyPayload);
              }}
            >
              {copiedKey === "jwt" ? <Check size={11} /> : <Copy size={11} />}
              {copiedKey === "jwt" ? "Copied" : "Copy JSON"}
            </button>
          </div>
          {sub && <div className="mono small truncate">sub: {sub}</div>}
          {iss && <div className="mut small">iss: {iss}</div>}
          {exp !== undefined && (
            <div className="mut small">exp: {formatDateTime(exp * 1000)}</div>
          )}
          <pre className="sc-pre">
            {prettyPayload.slice(0, compact ? 220 : 1200)}
          </pre>
        </div>
      );
    }

    case "command": {
      const { command, tool, dangerous } = analysis.data;
      return (
        <div className="sc-terminal">
          <div className="sc-term-head">
            <span className="row gap-4">
              <Terminal size={11} /> {tool}
            </span>
            {dangerous && (
              <span className="sc-danger-pill" title={dangerous}>
                <AlertTriangle size={10} /> {dangerous}
              </span>
            )}
          </div>
          <pre className="sc-term-code">
            <span className="sc-prompt">$ </span>
            {command.replace(/^(?:\$|#|>)\s+/, "")}
          </pre>
        </div>
      );
    }

    case "env": {
      const entries = analysis.data;
      const secretCount = entries.filter((e) => e.secret).length;
      const shown = compact ? entries.slice(0, 6) : entries;
      return (
        <div className="sc-box">
          <div className="row gap-6 wrap">
            <span className="mut small">
              {entries.length} keys{secretCount > 0 ? ` · ${secretCount} secret` : ""}
            </span>
            <span className="sp" />
            {secretCount > 0 && (
              <>
                <button
                  type="button"
                  className="sc-mini-btn"
                  title="Copy .env with secret values replaced by REDACTED"
                  onClick={(e) => {
                    e.stopPropagation();
                    const redacted = entries
                      .map((en) => `${en.key}=${en.secret ? "REDACTED" : en.value}`)
                      .join("\n");
                    copyQuick("env-redacted", redacted);
                  }}
                >
                  {copiedKey === "env-redacted" ? (
                    <Check size={11} />
                  ) : (
                    <ShieldCheck size={11} />
                  )}
                  {copiedKey === "env-redacted" ? "Copied" : "Copy redacted"}
                </button>
                <button
                  type="button"
                  className="sc-mini-btn"
                  onClick={(e) => {
                    e.stopPropagation();
                    setRevealSecrets((v) => !v);
                  }}
                >
                  {revealSecrets ? <EyeOff size={11} /> : <Eye size={11} />}
                  {revealSecrets ? "Hide" : "Reveal"}
                </button>
              </>
            )}
          </div>
          <div className="sc-kv-list">
            {shown.map((entry) => (
              <div key={entry.key} className="sc-kv-row">
                <span className="sc-kv-k mono">{entry.key}</span>
                <span className="sc-kv-v mono truncate">
                  {entry.secret && !revealSecrets ? "••••••••••" : entry.value || '""'}
                </span>
              </div>
            ))}
            {compact && entries.length > shown.length && (
              <div className="mut small">+{entries.length - shown.length} more keys</div>
            )}
          </div>
        </div>
      );
    }

    case "datetime": {
      const { local, utc, relative, unixSec, sourceFormat } = analysis.data;
      return (
        <div className="sc-box">
          <div className="row gap-6 wrap">
            <Clock size={14} className="mut" />
            <strong className="sc-big">{local}</strong>
            <span className="sc-pill">{relative}</span>
          </div>
          <div className="sc-kv-list">
            <div className="sc-kv-row">
              <span className="mut small">{sourceFormat}</span>
              <span className="mono small">{unixSec}</span>
            </div>
            <div className="sc-kv-row">
              <span className="mut small">UTC</span>
              <span className="mono small truncate">{utc}</span>
            </div>
          </div>
        </div>
      );
    }

    case "coords": {
      const { display, mapsUrl, osmUrl } = analysis.data;
      return (
        <div className="sc-box">
          <div className="row gap-6">
            <MapPin size={15} color="#0ca678" />
            <strong className="mono">{display}</strong>
          </div>
          <div className="row gap-6 wrap">
            <button
              type="button"
              className="btn tiny"
              onClick={(e) => {
                e.stopPropagation();
                void openUrl(mapsUrl);
              }}
            >
              Google Maps <ArrowUpRight size={11} />
            </button>
            <button
              type="button"
              className="btn tiny"
              onClick={(e) => {
                e.stopPropagation();
                void openUrl(osmUrl);
              }}
            >
              OSM <ArrowUpRight size={11} />
            </button>
          </div>
        </div>
      );
    }

    case "email": {
      const { emails, domain, mailto } = analysis.data;
      return (
        <div className="sc-box">
          <div className="row gap-6">
            <Mail size={15} color="#1c7ed6" />
            <strong className="mono truncate">
              {emails[0]}
              {emails.length > 1 ? ` (+${emails.length - 1})` : ""}
            </strong>
          </div>
          <div className="row gap-6 wrap">
            <span className="mut small">{domain}</span>
            <span className="sp" />
            <button
              type="button"
              className="btn tiny"
              onClick={(e) => {
                e.stopPropagation();
                void openUrl(mailto);
              }}
            >
              Compose <ArrowUpRight size={11} />
            </button>
          </div>
        </div>
      );
    }

    case "phone": {
      const { raw, tel } = analysis.data;
      return (
        <div className="sc-box">
          <div className="row gap-6">
            <Phone size={15} color="#0b7285" />
            <strong className="mono sc-big">{raw}</strong>
          </div>
          <div className="row gap-6">
            <button
              type="button"
              className="btn tiny"
              onClick={(e) => {
                e.stopPropagation();
                void openUrl(tel);
              }}
            >
              Call <ArrowUpRight size={11} />
            </button>
          </div>
        </div>
      );
    }

    case "ip": {
      const { value, version, scope } = analysis.data;
      const scopeColor =
        scope === "public"
          ? "#ffd8a8"
          : scope === "loopback"
            ? "#d0bfff"
            : "#d3f9d8";
      return (
        <div className="sc-box">
          <div className="row gap-6 wrap">
            <Network size={14} color="#364fc7" />
            <strong className="mono sc-big">{value}</strong>
          </div>
          <div className="row gap-6">
            <span className="sc-pill">IPv{version}</span>
            <span className="sc-pill" style={{ background: scopeColor, color: "#161616" }}>
              {scope}
            </span>
          </div>
        </div>
      );
    }

    case "uuid": {
      const { value, version, v7TimestampMs } = analysis.data;
      return (
        <div className="sc-box">
          <div className="row gap-6 wrap">
            <span className="sc-pill">UUID v{version}</span>
            {v7TimestampMs && (
              <span className="mut small">{formatDateTime(v7TimestampMs)}</span>
            )}
          </div>
          <div className="mono small" style={{ wordBreak: "break-all" }}>
            {value}
          </div>
        </div>
      );
    }

    case "cron": {
      const { expression, description } = analysis.data;
      return (
        <div className="sc-box">
          <strong className="sc-big">{description}</strong>
          <div className="mono small mut">{expression}</div>
        </div>
      );
    }

    case "regex": {
      const { pattern, flags, flagLabels } = analysis.data;
      return (
        <div className="sc-box">
          <div className="mono sc-regex">
            /{pattern}/<span className="sc-regex-flags">{flags}</span>
          </div>
          {flagLabels.length > 0 && (
            <div className="row gap-4 wrap">
              {flagLabels.map((fl) => (
                <span key={fl} className="sc-pill">
                  {fl}
                </span>
              ))}
            </div>
          )}
        </div>
      );
    }

    case "semver": {
      const { raw, major, minor, patch, prerelease } = analysis.data;
      return (
        <div className="sc-box">
          <div className="row gap-6">
            <strong className="mono sc-big">{raw}</strong>
            {prerelease && <span className="sc-pill">{prerelease}</span>}
          </div>
          <div className="mut small mono">
            major {major} · minor {minor} · patch {patch}
          </div>
        </div>
      );
    }

    case "markdown": {
      const lines = rawText.split(/\r?\n/);
      const shown = compact ? lines.slice(0, 8) : lines;
      return (
        <div className="sc-md">
          {shown.map((line, idx) => {
            const h = line.match(/^(#{1,4})\s+(.+)$/);
            if (h) {
              return (
                <div key={idx} className={`sc-md-h sc-md-h${h[1].length}`}>
                  {renderInlineMd(h[2])}
                </div>
              );
            }
            const quote = line.match(/^>\s?(.*)$/);
            if (quote) {
              return (
                <div key={idx} className="sc-md-quote">
                  {renderInlineMd(quote[1])}
                </div>
              );
            }
            const li = line.match(/^\s*[-*]\s+(.+)$/);
            if (li) {
              return (
                <div key={idx} className="sc-md-li">
                  <span className="sc-md-dot">•</span>
                  <span>{renderInlineMd(li[1])}</span>
                </div>
              );
            }
            const ol = line.match(/^\s*(\d+)\.\s+(.+)$/);
            if (ol) {
              return (
                <div key={idx} className="sc-md-li">
                  <span className="sc-md-num">{ol[1]}.</span>
                  <span>{renderInlineMd(ol[2])}</span>
                </div>
              );
            }
            if (!line.trim()) return <div key={idx} className="sc-md-gap" />;
            return (
              <div key={idx} className="sc-md-p">
                {renderInlineMd(line)}
              </div>
            );
          })}
          {compact && lines.length > shown.length && (
            <div className="mut small">+{lines.length - shown.length} more lines</div>
          )}
        </div>
      );
    }

    default:
      return null;
  }
}

function renderInlineMd(text: string): ReactNode[] {
  const parts: ReactNode[] = [];
  const re = /(`[^`]+`|\*\*[^*]+\*\*|\*[^*]+\*)/g;
  let last = 0;
  let m: RegExpExecArray | null;
  let k = 0;
  while ((m = re.exec(text)) !== null) {
    if (m.index > last) parts.push(text.slice(last, m.index));
    const tok = m[0];
    if (tok.startsWith("`")) {
      parts.push(
        <code key={k++} className="sc-md-code">
          {tok.slice(1, -1)}
        </code>,
      );
    } else if (tok.startsWith("**")) {
      parts.push(<strong key={k++}>{tok.slice(2, -2)}</strong>);
    } else {
      parts.push(<em key={k++}>{tok.slice(1, -1)}</em>);
    }
    last = m.index + tok.length;
  }
  if (last < text.length) parts.push(text.slice(last));
  return parts;
}
