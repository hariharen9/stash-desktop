import { isColorText } from "./detect";
import { colorToHex } from "./format";

export interface Transform {
  id: string;
  label: string;
  group: "Text" | "Code" | "Data" | "Links" | "Color";
  run: (input: string) => string;
}

function toBase64(text: string): string {
  const bytes = new TextEncoder().encode(text);
  let bin = "";
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin);
}

function fromBase64(text: string): string {
  const cleaned = text.trim();
  if (!cleaned) {
    throw new Error("Nothing to decode — clip is empty.");
  }
  try {
    const bin = atob(cleaned);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return new TextDecoder().decode(bytes);
  } catch {
    throw new Error("This clip isn't valid Base64 text. Try “Base64 encode” instead.");
  }
}

const TRACKING_PARAMS = [
  "utm_source", "utm_medium", "utm_campaign", "utm_term", "utm_content",
  "fbclid", "gclid", "dclid", "msclkid", "mc_cid", "mc_eid", "ref", "ref_src",
  "igshid", "yclid", "_hsenc", "_hsmi",
];

export const TRANSFORMS: Transform[] = [
  {
    id: "upper",
    label: "UPPERCASE",
    group: "Text",
    run: (t) => t.toUpperCase(),
  },
  {
    id: "lower",
    label: "lowercase",
    group: "Text",
    run: (t) => t.toLowerCase(),
  },
  {
    id: "title",
    label: "Title Case",
    group: "Text",
    run: (t) =>
      t.toLowerCase().replace(/\b\w/g, (c) => c.toUpperCase()),
  },
  {
    id: "slug",
    label: "slugify",
    group: "Text",
    run: (t) =>
      t
        .toLowerCase()
        .normalize("NFKD")
        .replace(/[\u0300-\u036f]/g, "")
        .replace(/[^a-z0-9]+/g, "-")
        .replace(/^-+|-+$/g, ""),
  },
  {
    id: "snake",
    label: "snake_case",
    group: "Text",
    run: (t) =>
      t
        .replace(/([a-z0-9])([A-Z])/g, "$1_$2")
        .replace(/[^a-zA-Z0-9]+/g, "_")
        .replace(/^_+|_+$/g, "")
        .toLowerCase(),
  },
  {
    id: "kebab",
    label: "kebab-case",
    group: "Text",
    run: (t) =>
      t
        .replace(/([a-z0-9])([A-Z])/g, "$1-$2")
        .replace(/[^a-zA-Z0-9]+/g, "-")
        .replace(/^-+|-+$/g, "")
        .toLowerCase(),
  },
  {
    id: "camel",
    label: "camelCase",
    group: "Text",
    run: (t) =>
      t
        .replace(/[^a-zA-Z0-9]+(.)/g, (_, c: string) => c.toUpperCase())
        .replace(/^./, (c) => c.toLowerCase()),
  },
  {
    id: "trim",
    label: "Trim whitespace",
    group: "Text",
    run: (t) => t.trim(),
  },
  {
    id: "collapse",
    label: "Collapse spaces",
    group: "Text",
    run: (t) => t.replace(/[ \t]+/g, " ").replace(/\n{3,}/g, "\n\n").trim(),
  },
  {
    id: "sort-lines",
    label: "Sort lines A→Z",
    group: "Text",
    run: (t) => t.split("\n").sort((a, b) => a.localeCompare(b)).join("\n"),
  },
  {
    id: "dedupe-lines",
    label: "Remove duplicate lines",
    group: "Text",
    run: (t) => [...new Set(t.split("\n"))].join("\n"),
  },
  {
    id: "reverse-lines",
    label: "Reverse lines",
    group: "Text",
    run: (t) => t.split("\n").reverse().join("\n"),
  },
  {
    id: "join-commas",
    label: "Join lines with commas",
    group: "Text",
    run: (t) =>
      t
        .split("\n")
        .map((l) => l.trim())
        .filter(Boolean)
        .join(", "),
  },
  {
    id: "json-pretty",
    label: "JSON pretty-print",
    group: "Data",
    run: (t) => {
      try {
        return JSON.stringify(JSON.parse(t), null, 2);
      } catch {
        throw new Error("This clip isn't valid JSON — check for missing quotes, commas, or brackets.");
      }
    },
  },
  {
    id: "json-minify",
    label: "JSON minify",
    group: "Data",
    run: (t) => {
      try {
        return JSON.stringify(JSON.parse(t));
      } catch {
        throw new Error("This clip isn't valid JSON — check for missing quotes, commas, or brackets.");
      }
    },
  },
  {
    id: "tsv-csv",
    label: "TSV → CSV",
    group: "Data",
    run: (t) =>
      t
        .split("\n")
        .map((line) =>
          line
            .split("\t")
            .map((cell) => (/[",\n]/.test(cell) ? `"${cell.replace(/"/g, '""')}"` : cell))
            .join(","),
        )
        .join("\n"),
  },
  {
    id: "base64-encode",
    label: "Base64 encode",
    group: "Code",
    run: toBase64,
  },
  {
    id: "base64-decode",
    label: "Base64 decode",
    group: "Code",
    run: fromBase64,
  },
  {
    id: "url-encode",
    label: "URL encode",
    group: "Links",
    run: (t) => encodeURIComponent(t),
  },
  {
    id: "url-decode",
    label: "URL decode",
    group: "Links",
    run: (t) => {
      try {
        return decodeURIComponent(t);
      } catch {
        throw new Error("This text contains an invalid URL-encoded sequence (like a stray “%”).");
      }
    },
  },
  {
    id: "strip-tracking",
    label: "Clean tracking params",
    group: "Links",
    run: (t) => {
      const u = new URL(t.trim());
      for (const p of TRACKING_PARAMS) u.searchParams.delete(p);
      return u.toString();
    },
  },
  {
    id: "md-link",
    label: "Markdown link",
    group: "Links",
    run: (t) => {
      const raw = t.trim();
      try {
        const u = new URL(raw);
        const host = u.hostname.replace(/^www\./, "");
        return `[${host}](${u.toString()})`;
      } catch {
        return `[](${raw})`;
      }
    },
  },
  {
    id: "extract-urls",
    label: "Extract URLs",
    group: "Links",
    run: (t) =>
      [...new Set(t.match(/https?:\/\/[^\s<>)"']+/g) ?? [])]
        .map((u) => u.replace(/[),.;!?]+$/, ""))
        .join("\n"),
  },
  {
    id: "extract-emails",
    label: "Extract emails",
    group: "Links",
    run: (t) =>
      [...new Set(t.match(/[\w.+-]+@[\w-]+\.[\w.-]+/g) ?? [])].join("\n"),
  },
  {
    id: "shell-quote",
    label: "Shell single-quote",
    group: "Code",
    run: (t) => `'${t.replace(/'/g, `'\\''`)}'`,
  },
  {
    id: "color-rgb",
    label: "Color → RGB",
    group: "Color",
    run: (t) => {
      const hex = colorToHex(t);
      if (!hex) return t;
      const r = parseInt(hex.slice(1, 3), 16);
      const g = parseInt(hex.slice(3, 5), 16);
      const b = parseInt(hex.slice(5, 7), 16);
      return `rgb(${r}, ${g}, ${b})`;
    },
  },
  {
    id: "color-hex",
    label: "Color → HEX",
    group: "Color",
    run: (t) => colorToHex(t) ?? t,
  },
];

export function runTransform(id: string, input: string): string {
  const transform = TRANSFORMS.find((t) => t.id === id);
  if (!transform) return input;
  return transform.run(input);
}

export function suggestedTransforms(text: string, kind?: string): Transform[] {
  const t = text.trim();
  const ids: string[] = [];
  const push = (id: string) => {
    if (!ids.includes(id)) ids.push(id);
  };
  if (kind === "link" || /^https?:\/\//i.test(t)) {
    push("strip-tracking");
    push("md-link");
    push("url-encode");
    push("url-decode");
    push("extract-urls");
  }
  if (kind === "color" || isColorText(t)) {
    const isHex = t.startsWith("#");
    push(isHex ? "color-rgb" : "color-hex");
    push(isHex ? "color-hex" : "color-rgb");
  }
  const looksJson =
    (t.startsWith("{") && t.endsWith("}")) ||
    (t.startsWith("[") && t.endsWith("]"));
  if (looksJson) {
    push("json-pretty");
    push("json-minify");
  }
  if (kind === "code" && !looksJson) {
    push("trim");
    push("base64-encode");
    push("shell-quote");
  }
  if (t.includes("\n") && kind !== "code") {
    push("sort-lines");
    push("dedupe-lines");
    push("join-commas");
    push("reverse-lines");
  }
  if (t.includes("\t")) push("tsv-csv");
  if (/https?:\/\//i.test(t) && !/^https?:\/\//i.test(t)) {
    push("extract-urls");
    push("extract-emails");
  }
  if (t.length < 4000) {
    push("upper");
    push("lower");
    push("title");
    push("slug");
    push("snake");
    push("kebab");
    push("camel");
  }
  push("trim");
  push("collapse");
  push("base64-encode");
  push("base64-decode");
  push("shell-quote");
  if (kind === "code") {
    push("upper");
    push("lower");
  }
  return ids
    .map((id) => TRANSFORMS.find((tr) => tr.id === id))
    .filter((x): x is Transform => Boolean(x));
}
