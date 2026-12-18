import { cleanTag, getHostnameFallback, isUrl, normalizeUrl } from "./importHelpers";
import type { Clip, ImportItem } from "./types";

export interface ParsedImport {
  formatLabel: string;
  items: ImportItem[];
}

export type ExportFormat = "json" | "html" | "csv" | "markdown";
export type ExportScope = "active" | "all" | "withTrash";

function parseTagList(raw: string | undefined): string[] {
  if (!raw) return [];
  return [
    ...new Set(
      raw
        .split(/[,|;]+/)
        .map(cleanTag)
        .filter(Boolean),
    ),
  ];
}

function parseTimestamp(raw: string | number | undefined): number | undefined {
  if (raw === undefined || raw === null || raw === "") return undefined;
  if (typeof raw === "number" && Number.isFinite(raw)) {
    return raw < 1e12 ? raw * 1000 : raw;
  }
  const str = String(raw).trim();
  if (/^\d+$/.test(str)) {
    const num = Number(str);
    return num < 1e12 ? num * 1000 : num;
  }
  const ms = Date.parse(str);
  return Number.isFinite(ms) ? ms : undefined;
}

function parseCsvRows(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let inQuotes = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        field += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ",") {
      row.push(field);
      field = "";
    } else if (ch === "\r" || ch === "\n") {
      if (ch === "\r" && text[i + 1] === "\n") i++;
      row.push(field);
      if (row.some((cell) => cell.length > 0)) rows.push(row);
      row = [];
      field = "";
    } else {
      field += ch;
    }
  }
  row.push(field);
  if (row.some((cell) => cell.length > 0)) rows.push(row);
  return rows;
}

function parseBookmarksHtml(html: string): ParsedImport {
  const doc = new DOMParser().parseFromString(html, "text/html");
  const isPocket =
    /ril_export|pocket/i.test(html.slice(0, 1500)) ||
    Boolean(doc.querySelector("a[time_added]"));
  const formatLabel = isPocket ? "Pocket HTML Export" : "Browser Bookmarks (HTML)";
  const items: ImportItem[] = [];
  const ignoredFolders = new Set([
    "bookmarks bar",
    "bookmarks toolbar",
    "bookmarks menu",
    "other bookmarks",
    "mobile bookmarks",
    "favorites",
    "favorites bar",
    "unread",
  ]);

  function pushAnchor(
    anchor: Element,
    folderStack: string[],
    dd?: Element | null,
  ) {
    const href = anchor.getAttribute("href")?.trim();
    if (!href || !/^https?:\/\//i.test(href)) return;
    const url = normalizeUrl(href);
    const title = anchor.textContent?.trim() || undefined;
    const attrTags = parseTagList(anchor.getAttribute("tags") ?? undefined);
    const folderTags = folderStack
      .filter((f) => !ignoredFolders.has(f.toLowerCase()))
      .map(cleanTag)
      .filter(Boolean);
    const archived = folderStack.some((f) =>
      /^(read archive|archive|archived)$/i.test(f),
    );
    const description = dd?.textContent?.trim() || undefined;
    const createdAt = parseTimestamp(
      anchor.getAttribute("add_date") ??
        anchor.getAttribute("time_added") ??
        undefined,
    );
    items.push({
      type: "link",
      text: "",
      url,
      title,
      description,
      siteName: getHostnameFallback(url),
      tags: [...new Set([...folderTags, ...attrTags])],
      archived,
      read: archived,
      createdAt,
    });
  }

  function walkDl(dl: Element, folderStack: string[]) {
    const children = [...dl.children];
    for (let i = 0; i < children.length; i++) {
      const el = children[i];
      if (el.tagName !== "DT") continue;
      const h3 = el.querySelector(":scope > h3");
      const subDl =
        el.querySelector(":scope > dl") ??
        (children[i + 1]?.tagName === "DL" ? children[i + 1] : null);
      if (h3 && subDl) {
        const folderName = h3.textContent?.trim() ?? "";
        walkDl(subDl, folderName ? [...folderStack, folderName] : folderStack);
        continue;
      }
      const anchor = el.querySelector(":scope > a");
      if (!anchor) continue;
      const dd =
        el.querySelector(":scope > dd") ??
        (children[i + 1]?.tagName === "DD" ? children[i + 1] : null);
      pushAnchor(anchor, folderStack, dd);
    }
  }

  const rootDl = doc.querySelector("body > dl, dl");
  if (rootDl) {
    walkDl(rootDl, []);
  } else {
    for (const a of doc.querySelectorAll("a[href]")) {
      pushAnchor(a, []);
    }
  }
  return { formatLabel, items };
}

function parseCsvImport(csvText: string): ParsedImport {
  const rows = parseCsvRows(csvText);
  if (rows.length < 2) return { formatLabel: "CSV", items: [] };
  const headers = rows[0].map((h) => h.trim().toLowerCase());
  const col = (...names: string[]) => headers.findIndex((h) => names.includes(h));
  const isRaindrop = headers.includes("excerpt") && headers.includes("folder");
  const isPocket = headers.includes("time_added") && headers.includes("status");
  const formatLabel = isRaindrop
    ? "Raindrop.io CSV"
    : isPocket
      ? "Pocket CSV"
      : "CSV Import";

  const idxUrl = col("url", "href", "link", "uri");
  const idxTitle = col("title", "name");
  const idxText = col("text", "note", "notes", "selection", "body");
  const idxDesc = col("description", "excerpt", "summary");
  const idxTags = col("tags", "tag");
  const idxFolder = col("folder", "folders", "category", "collection");
  const idxCreated = col("created", "createdat", "time_added", "date", "added");
  const idxStatus = col("status", "state");
  const idxArchived = col("archived", "archive");
  const idxPinned = col("pinned", "favorite", "starred");
  const idxRead = col("read");

  const items: ImportItem[] = [];
  for (let r = 1; r < rows.length; r++) {
    const row = rows[r];
    const get = (idx: number) => (idx >= 0 ? row[idx]?.trim() ?? "" : "");
    const rawUrl = get(idxUrl);
    const title = get(idxTitle) || undefined;
    const text = get(idxText);
    const description = get(idxDesc) || undefined;
    const folderTags = get(idxFolder)
      .split(/[/>]+/)
      .map(cleanTag)
      .filter((t) => t && t !== "unsorted");
    const tags = [...new Set([...parseTagList(get(idxTags)), ...folderTags])];
    const status = get(idxStatus).toLowerCase();
    const archived =
      status === "archive" ||
      status === "archived" ||
      /^(true|1|yes)$/i.test(get(idxArchived));
    const pinned = /^(true|1|yes)$/i.test(get(idxPinned));
    const read = idxRead >= 0 ? /^(true|1|yes)$/i.test(get(idxRead)) : archived;
    const createdAt = parseTimestamp(get(idxCreated));

    if (rawUrl && isUrl(rawUrl)) {
      const url = normalizeUrl(rawUrl);
      items.push({
        type: "link",
        text,
        url,
        title,
        description,
        siteName: getHostnameFallback(url),
        tags,
        pinned,
        archived,
        read,
        createdAt,
      });
    } else if (text || title || description) {
      items.push({
        type: "text",
        text: [title, text, description].filter(Boolean).join("\n"),
        tags,
        pinned,
        archived,
        read,
        createdAt,
      });
    }
  }
  return { formatLabel, items };
}

function parseStashJson(rawJson: string): ParsedImport {
  const parsed = JSON.parse(rawJson) as unknown;
  const arr = Array.isArray(parsed)
    ? parsed
    : parsed &&
        typeof parsed === "object" &&
        "items" in parsed &&
        Array.isArray((parsed as { items: unknown[] }).items)
      ? (parsed as { items: unknown[] }).items
      : [];
  const items: ImportItem[] = [];
  for (const entry of arr) {
    if (!entry || typeof entry !== "object") continue;
    const obj = entry as Record<string, unknown>;
    const rawUrl = typeof obj.url === "string" ? obj.url.trim() : "";
    const text = typeof obj.text === "string" ? obj.text : "";
    const title = typeof obj.title === "string" ? obj.title : undefined;
    const description =
      typeof obj.description === "string" ? obj.description : undefined;
    const tags = Array.isArray(obj.tags)
      ? obj.tags.map((t) => cleanTag(String(t))).filter(Boolean)
      : [];
    const createdAt = parseTimestamp(
      typeof obj.createdAt === "number" ? obj.createdAt : undefined,
    );
    if (rawUrl && isUrl(rawUrl)) {
      const url = normalizeUrl(rawUrl);
      items.push({
        type: "link",
        text,
        url,
        title,
        description,
        siteName:
          typeof obj.siteName === "string" ? obj.siteName : getHostnameFallback(url),
        tags,
        pinned: Boolean(obj.pinned),
        archived: Boolean(obj.archived),
        read: obj.read === undefined ? true : Boolean(obj.read),
        createdAt,
      });
    } else if (text.trim() || title) {
      items.push({
        type: "text",
        text: text.trim() || title || "",
        title,
        description,
        tags,
        pinned: Boolean(obj.pinned),
        archived: Boolean(obj.archived),
        read: obj.read === undefined ? true : Boolean(obj.read),
        createdAt,
      });
    }
  }
  return { formatLabel: "Stash JSON", items };
}

function parseMarkdownOrText(raw: string): ParsedImport {
  const items: ImportItem[] = [];
  const seenUrls = new Set<string>();
  const mdRegex = /\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g;
  let match: RegExpExecArray | null;
  while ((match = mdRegex.exec(raw)) !== null) {
    const url = normalizeUrl(match[2]);
    if (seenUrls.has(url)) continue;
    seenUrls.add(url);
    items.push({
      type: "link",
      text: "",
      url,
      title: match[1].trim(),
      siteName: getHostnameFallback(url),
      tags: [],
    });
  }
  const urlRegex = /https?:\/\/[^\s<>)"']+/gi;
  while ((match = urlRegex.exec(raw)) !== null) {
    const url = normalizeUrl(match[0].replace(/[),.;!?]+$/, ""));
    if (seenUrls.has(url)) continue;
    seenUrls.add(url);
    items.push({
      type: "link",
      text: "",
      url,
      siteName: getHostnameFallback(url),
      tags: [],
    });
  }
  if (items.length === 0 && raw.trim()) {
    items.push({ type: "text", text: raw.trim(), tags: [] });
  }
  return { formatLabel: "Markdown / Text Links", items };
}

export function parseImportContent(content: string, fileName = ""): ParsedImport {
  const trimmed = content.trim();
  if (!trimmed) return { formatLabel: "Empty", items: [] };
  const lowerName = fileName.toLowerCase();
  if (
    lowerName.endsWith(".json") ||
    trimmed.startsWith("[") ||
    trimmed.startsWith("{")
  ) {
    try {
      return parseStashJson(trimmed);
    } catch {
      // fall through
    }
  }
  if (
    lowerName.endsWith(".html") ||
    lowerName.endsWith(".htm") ||
    /<(dl|dt|a\s+href|!doctype\s+netscape)/i.test(trimmed.slice(0, 2000))
  ) {
    return parseBookmarksHtml(trimmed);
  }
  if (
    lowerName.endsWith(".csv") ||
    (/^[^,\n]+,[^,\n]+/m.test(trimmed) &&
      /(url|href|link|time_added|excerpt)/i.test(trimmed.split("\n")[0] ?? ""))
  ) {
    return parseCsvImport(trimmed);
  }
  return parseMarkdownOrText(trimmed);
}

function escapeHtml(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function escapeCsvCell(s: string): string {
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export function buildExportFile(
  allClips: Clip[],
  format: ExportFormat,
  scope: ExportScope,
): { content: string; mimeType: string; filename: string } {
  const filtered = allClips.filter((clip) => {
    if (scope === "active") return !clip.trashedAt && !clip.archived;
    if (scope === "all") return !clip.trashedAt;
    return true;
  });
  const dateStamp = new Date().toISOString().slice(0, 10);

  if (format === "json") {
    const items = filtered.map((clip) => {
      const isLink = clip.kind === "link" && clip.text.trim();
      const base = {
        type: isLink ? "link" : "text",
        title: clip.title,
        description: clip.description,
        text: isLink ? clip.note ?? "" : clip.text || clip.note || "",
        url: isLink ? clip.text.trim() : undefined,
        siteName: clip.siteName,
        tags: clip.tags,
        pinned: clip.pinned,
        archived: clip.archived,
        read: true,
        createdAt: clip.createdAt,
        kind: clip.kind,
      };
      return base;
    });
    return {
      content: JSON.stringify(
        {
          app: "Stash",
          version: 1,
          exportedAt: new Date().toISOString(),
          count: items.length,
          items,
        },
        null,
        2,
      ),
      mimeType: "application/json",
      filename: `stash-export-${dateStamp}.json`,
    };
  }

  if (format === "html") {
    const links = filtered.filter(
      (c) => c.kind === "link" && c.text.trim() && isUrl(c.text.trim()),
    );
    const lines = [
      "<!DOCTYPE NETSCAPE-Bookmark-file-1>",
      '<META HTTP-EQUIV="Content-Type" CONTENT="text/html; charset=UTF-8">',
      "<TITLE>Stash Bookmarks</TITLE>",
      "<H1>Stash Bookmarks</H1>",
      "<DL><p>",
      ...links.map((clip) => {
        const url = normalizeUrl(clip.text.trim());
        const addDate = Math.floor(clip.createdAt / 1000);
        const tags = clip.tags.join(",");
        const title = escapeHtml(clip.title || clip.siteName || url || "Link");
        const desc = clip.description
          ? `\n    <DD>${escapeHtml(clip.description)}`
          : "";
        return `  <DT><A HREF="${escapeHtml(url)}" ADD_DATE="${addDate}" TAGS="${escapeHtml(tags)}">${title}</A>${desc}`;
      }),
      "</DL><p>",
    ];
    return {
      content: lines.join("\n"),
      mimeType: "text/html",
      filename: `stash-bookmarks-${dateStamp}.html`,
    };
  }

  if (format === "csv") {
    const header = [
      "type",
      "title",
      "url",
      "text",
      "tags",
      "pinned",
      "archived",
      "read",
      "createdAt",
    ];
    const rows = [
      header.join(","),
      ...filtered.map((clip) => {
        const isLink = clip.kind === "link" && clip.text.trim();
        return [
          isLink ? "link" : "text",
          clip.title ?? "",
          isLink ? clip.text.trim() : "",
          isLink ? clip.note ?? "" : clip.text || clip.note || "",
          clip.tags.join(", "),
          String(clip.pinned),
          String(clip.archived),
          "true",
          new Date(clip.createdAt).toISOString(),
        ]
          .map(escapeCsvCell)
          .join(",");
      }),
    ];
    return {
      content: rows.join("\n"),
      mimeType: "text/csv",
      filename: `stash-export-${dateStamp}.csv`,
    };
  }

  const lines: string[] = [
    `# Stash Export (${dateStamp})`,
    "",
    `> ${filtered.length} saved item${filtered.length === 1 ? "" : "s"}`,
    "",
  ];
  for (const clip of filtered) {
    const tagStr = clip.tags.map((t) => `#${t}`).join(" ");
    if (clip.kind === "link" && clip.text.trim()) {
      const url = normalizeUrl(clip.text.trim());
      const title = clip.title || clip.siteName || url;
      lines.push(`- [${title}](${url})${tagStr ? ` ${tagStr}` : ""}`);
      if (clip.description) lines.push(`  - ${clip.description}`);
      if (clip.note) lines.push(`  - ${clip.note.replace(/\n/g, " ")}`);
    } else {
      const label = clip.kind === "image" ? "Image" : clip.kind === "table" ? "Table" : "Note";
      lines.push(`- **${label}**${tagStr ? ` ${tagStr}` : ""}`);
      if (clip.title) lines.push(`  - ${clip.title}`);
      if (clip.text) {
        for (const l of clip.text.split("\n")) {
          lines.push(`  ${l}`);
        }
      }
    }
  }
  return {
    content: lines.join("\n"),
    mimeType: "text/markdown",
    filename: `stash-export-${dateStamp}.md`,
  };
}
