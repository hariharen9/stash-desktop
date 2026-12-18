import hljs from "highlight.js/lib/core";
import bash from "highlight.js/lib/languages/bash";
import c from "highlight.js/lib/languages/c";
import cpp from "highlight.js/lib/languages/cpp";
import csharp from "highlight.js/lib/languages/csharp";
import css from "highlight.js/lib/languages/css";
import diff from "highlight.js/lib/languages/diff";
import dockerfile from "highlight.js/lib/languages/dockerfile";
import go from "highlight.js/lib/languages/go";
import ini from "highlight.js/lib/languages/ini";
import java from "highlight.js/lib/languages/java";
import javascript from "highlight.js/lib/languages/javascript";
import json from "highlight.js/lib/languages/json";
import markdown from "highlight.js/lib/languages/markdown";
import php from "highlight.js/lib/languages/php";
import powershell from "highlight.js/lib/languages/powershell";
import python from "highlight.js/lib/languages/python";
import ruby from "highlight.js/lib/languages/ruby";
import rust from "highlight.js/lib/languages/rust";
import scss from "highlight.js/lib/languages/scss";
import sql from "highlight.js/lib/languages/sql";
import typescript from "highlight.js/lib/languages/typescript";
import xml from "highlight.js/lib/languages/xml";
import yaml from "highlight.js/lib/languages/yaml";
import { splitHighlight } from "./search";

hljs.registerLanguage("bash", bash);
hljs.registerLanguage("c", c);
hljs.registerLanguage("cpp", cpp);
hljs.registerLanguage("csharp", csharp);
hljs.registerLanguage("css", css);
hljs.registerLanguage("diff", diff);
hljs.registerLanguage("dockerfile", dockerfile);
hljs.registerLanguage("go", go);
hljs.registerLanguage("ini", ini);
hljs.registerLanguage("java", java);
hljs.registerLanguage("javascript", javascript);
hljs.registerLanguage("json", json);
hljs.registerLanguage("markdown", markdown);
hljs.registerLanguage("php", php);
hljs.registerLanguage("powershell", powershell);
hljs.registerLanguage("python", python);
hljs.registerLanguage("ruby", ruby);
hljs.registerLanguage("rust", rust);
hljs.registerLanguage("scss", scss);
hljs.registerLanguage("sql", sql);
hljs.registerLanguage("typescript", typescript);
hljs.registerLanguage("xml", xml);
hljs.registerLanguage("yaml", yaml);

/** Names emitted by `detectLanguage` (or common extensions) mapped to hljs ids. */
const ALIAS_MAP: Record<string, string> = {
  shell: "bash",
  sh: "bash",
  zsh: "bash",
  console: "bash",
  html: "xml",
  htm: "xml",
  svg: "xml",
  vue: "xml",
  js: "javascript",
  jsx: "javascript",
  mjs: "javascript",
  cjs: "javascript",
  ts: "typescript",
  tsx: "typescript",
  py: "python",
  rs: "rust",
  rb: "ruby",
  yml: "yaml",
  md: "markdown",
  golang: "go",
  "c++": "cpp",
  cc: "cpp",
  h: "c",
  hpp: "cpp",
  "c#": "csharp",
  cs: "csharp",
  ps1: "powershell",
  pwsh: "powershell",
  docker: "dockerfile",
  toml: "ini",
  conf: "ini",
  db: "sql",
  postgres: "sql",
  mysql: "sql",
};

const MAX_HIGHLIGHT_CHARS = 20_000;
const MAX_CACHE_ENTRIES = 200;
const cache = new Map<string, string>();

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#x27;");
}

function decodeEntities(text: string): string {
  return text.replace(/&(amp|lt|gt|quot|#x27|#39);/g, (_m, entity: string) => {
    switch (entity) {
      case "amp":
        return "&";
      case "lt":
        return "<";
      case "gt":
        return ">";
      case "quot":
        return '"';
      default:
        return "'";
    }
  });
}

export function resolveLanguage(language: string | null | undefined): string | null {
  if (!language) return null;
  const lower = language.toLowerCase();
  const mapped = ALIAS_MAP[lower] ?? lower;
  return hljs.getLanguage(mapped) ? mapped : null;
}

function highlightRaw(text: string, language: string | null): string {
  const resolved = resolveLanguage(language);
  if (!resolved) return escapeHtml(text);

  const truncated = text.length > MAX_HIGHLIGHT_CHARS;
  const head = truncated ? text.slice(0, MAX_HIGHLIGHT_CHARS) : text;
  const key = `${resolved}\u0000${head}`;
  let html = cache.get(key);
  if (html === undefined) {
    try {
      html = hljs.highlight(head, { language: resolved, ignoreIllegals: true }).value;
    } catch {
      html = escapeHtml(head);
    }
    cache.set(key, html);
    if (cache.size > MAX_CACHE_ENTRIES) {
      const oldest = cache.keys().next().value;
      if (oldest !== undefined) cache.delete(oldest);
    }
  }
  return truncated ? `${html}${escapeHtml(text.slice(MAX_HIGHLIGHT_CHARS))}` : html;
}

/** Re-apply search-match highlighting inside hljs's escaped span output. */
function applyQueryHighlight(html: string, query: string): string {
  if (!query.trim()) return html;
  const chunks = html.split(/(<span[^>]*>|<\/span>)/g);
  return chunks
    .map((chunk) => {
      if (!chunk) return "";
      if (chunk.startsWith("<span") || chunk === "</span>") return chunk;
      const decoded = decodeEntities(chunk);
      const parts = splitHighlight(decoded, query);
      if (parts.length === 1 && !parts[0].match) return escapeHtml(decoded);
      return parts
        .map((part) =>
          part.match
            ? `<mark class="hl">${escapeHtml(part.text)}</mark>`
            : escapeHtml(part.text),
        )
        .join("");
    })
    .join("");
}

/**
 * Returns syntax-highlighted HTML for a code string. Output is safe: code is
 * escaped by highlight.js and query matches are re-escaped after splitting.
 */
export function highlightCodeToHtml(
  text: string,
  language: string | null,
  query = "",
): string {
  const html = highlightRaw(text, language);
  return applyQueryHighlight(html, query);
}
