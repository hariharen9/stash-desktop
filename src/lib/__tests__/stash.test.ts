import { describe, expect, it } from "vitest";
import {
  cleanTag,
  detectKindFromText,
  detectLanguage,
  detectLinkInfo,
  extractInlineTags,
  isUrl,
  normalizeUrl,
} from "../detect";
import { colorToHex, formatBytes, formatHotkey, isLightHex, timeAgo } from "../format";
import { collectSources, collectTags, countForFilter, filterClips } from "../search";
import { expandSnippet } from "../snippet";
import { runTransform, suggestedTransforms } from "../transform";
import type { Clip } from "../types";

function makeClip(partial: Partial<Clip>): Clip {
  const now = Date.now();
  return {
    id: Math.random().toString(36).slice(2),
    kind: "text",
    text: "",
    tags: [],
    pinned: false,
    saved: false,
    archived: false,
    sensitive: false,
    useCount: 1,
    createdAt: now,
    lastUsedAt: now,
    contentHash: "txt:test",
    sizeBytes: 0,
    ...partial,
  };
}

describe("detection", () => {
  it("detects URLs", () => {
    expect(isUrl("https://example.com/a?b=1")).toBe(true);
    expect(isUrl("example.com")).toBe(true);
    expect(isUrl("not a url")).toBe(false);
    expect(normalizeUrl("example.com")).toBe("https://example.com");
  });

  it("classifies link kinds", () => {
    expect(detectLinkInfo("https://www.youtube.com/watch?v=Tn6-PIqc4UM&t=42")).toMatchObject({
      kind: "youtube",
      ytId: "Tn6-PIqc4UM",
      ytStart: 42,
    });
    expect(detectLinkInfo("https://github.com/vercel/next.js").kind).toBe("github");
    expect(detectLinkInfo("https://arxiv.org/pdf/1706.03762.pdf").kind).toBe("pdf");
    expect(detectLinkInfo("https://news.ycombinator.com/item?id=8863").kind).toBe("hn");
  });

  it("detects languages and kinds", () => {
    expect(detectLanguage('{"a": 1}')).toBe("json");
    expect(detectLanguage("SELECT * FROM users")).toBe("sql");
    expect(detectLanguage("fn main() {}")).toBe("rust");
    expect(detectKindFromText("https://example.com")).toBe("link");
    expect(detectKindFromText("#ffd93d")).toBe("color");
    expect(detectKindFromText('{"hello": "world"}')).toBe("code");
    expect(detectKindFromText("just a note")).toBe("text");
  });

  it("extracts inline tags without touching URL fragments", () => {
    const res = extractInlineTags("https://react.dev/learn#hooks #dev #React");
    expect(res.tags).toEqual(["dev", "react"]);
    expect(res.cleanText).toBe("https://react.dev/learn#hooks");
    expect(cleanTag(" #My Tag!! ")).toBe("my-tag");
  });
});

describe("format helpers", () => {
  it("converts colors", () => {
    expect(colorToHex("#abc")).toBe("#aabbcc");
    expect(colorToHex("rgb(255, 217, 61)")).toBe("#ffd93d");
    expect(colorToHex("not-a-color")).toBeNull();
  });

  it("formats bytes and relative time", () => {
    expect(formatBytes(512)).toBe("512 B");
    expect(formatBytes(2048)).toBe("2.0 KB");
    const now = 1_700_000_000_000;
    expect(timeAgo(now - 5 * 60_000, now)).toBe("5m ago");
    expect(timeAgo(now - 2 * 3_600_000, now)).toBe("2h ago");
    expect(isLightHex("#ffd93d")).toBe(true);
    expect(isLightHex("#161616")).toBe(false);
  });

  it("formats stored hotkeys for display", () => {
    expect(formatHotkey("CmdOrCtrl+Shift+Space")).toBe("Ctrl/⌘ + Shift + Space");
    expect(formatHotkey("CommandOrControl+Alt+KeyK")).toBe("Ctrl/⌘ + Alt + K");
    expect(formatHotkey("Super+Digit1")).toBe("⌘ + 1");
  });
});

describe("transforms", () => {
  it("runs text and data transforms", () => {
    expect(runTransform("upper", "hello")).toBe("HELLO");
    expect(runTransform("slug", "Hello World!")).toBe("hello-world");
    expect(runTransform("snake", "helloWorldAgain")).toBe("hello_world_again");
    expect(runTransform("kebab", "helloWorldAgain")).toBe("hello-world-again");
    expect(runTransform("camel", "hello world again")).toBe("helloWorldAgain");
    expect(runTransform("json-pretty", '{"a":1}')).toBe('{\n  "a": 1\n}');
    expect(runTransform("json-minify", '{ "a": 1 }')).toBe('{"a":1}');
    expect(runTransform("base64-encode", "hi")).toBe("aGk=");
    expect(runTransform("base64-decode", "aGk=")).toBe("hi");
    expect(runTransform("strip-tracking", "https://x.com/a?utm_source=z&id=2")).toBe(
      "https://x.com/a?id=2",
    );
    expect(runTransform("color-rgb", "#ffd93d")).toBe("rgb(255, 217, 61)");
  });

  it("suggests transforms based on content", () => {
    const linkIds = suggestedTransforms("https://example.com/a?utm_source=x", "link").map(
      (t) => t.id,
    );
    expect(linkIds).toContain("strip-tracking");
    expect(linkIds).toContain("md-link");
    const colorIds = suggestedTransforms("#ffd93d", "color").map((t) => t.id);
    expect(colorIds).toContain("color-rgb");
  });
});

describe("snippets", () => {
  it("expands placeholders", () => {
    const now = new Date(2026, 11, 17, 9, 5, 0);
    const out = expandSnippet("Date: {{date}} {{time}} {{year}}", { now });
    expect(out).toBe("Date: 2026-12-17 09:05 2026");
  });

  it("expands clipboard and leaves unknown placeholders", () => {
    expect(expandSnippet("Copy: {{clipboard}} {{nope}}", { clipboard: "hi" })).toBe(
      "Copy: hi {{nope}}",
    );
  });
});

describe("search and grouping", () => {
  const clips: Clip[] = [
    makeClip({
      id: "a",
      kind: "link",
      text: "https://github.com/vercel/next.js",
      title: "next.js",
      tags: ["dev", "repo"],
      sourceApp: "Arc",
      saved: true,
      pinned: true,
      lastUsedAt: 300,
    }),
    makeClip({
      id: "b",
      kind: "image",
      text: "",
      tags: ["design"],
      sourceApp: "Figma",
      lastUsedAt: 200,
    }),
    makeClip({
      id: "c",
      kind: "text",
      text: "Weekend packing list",
      tags: [],
      sourceApp: "Notes",
      trashedAt: 100,
      lastUsedAt: 100,
    }),
    makeClip({
      id: "d",
      kind: "text",
      text: "Saved idea about clipboard managers",
      tags: ["ideas"],
      saved: true,
      lastUsedAt: 50,
    }),
  ];

  it("filters by type, tag, source, and query", () => {
    expect(filterClips(clips, { filter: "all", query: "" }).map((c) => c.id)).toEqual([
      "a",
      "b",
      "d",
    ]);
    expect(filterClips(clips, { filter: "saved", query: "" }).map((c) => c.id)).toEqual([
      "a",
      "d",
    ]);
    expect(filterClips(clips, { filter: "trash", query: "" }).map((c) => c.id)).toEqual(["c"]);
    expect(filterClips(clips, { filter: "all", tag: "design" }).map((c) => c.id)).toEqual([
      "b",
    ]);
    expect(filterClips(clips, { filter: "all", source: "arc" }).map((c) => c.id)).toEqual([
      "a",
    ]);
    expect(
      filterClips(clips, { filter: "all", query: "clipboard managers" }).map((c) => c.id),
    ).toEqual(["d"]);
  });

  it("collects tags/sources and counts filters", () => {
    expect(collectTags(clips)).toEqual([
      { tag: "design", count: 1 },
      { tag: "dev", count: 1 },
      { tag: "ideas", count: 1 },
      { tag: "repo", count: 1 },
    ]);
    expect(collectSources(clips)).toEqual([
      { source: "Arc", count: 1 },
      { source: "Figma", count: 1 },
    ]);
    expect(countForFilter(clips, "all")).toBe(3);
    expect(countForFilter(clips, "trash")).toBe(1);
    expect(countForFilter(clips, "image")).toBe(1);
  });
});
