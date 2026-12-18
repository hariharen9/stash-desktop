import { describe, expect, it } from "vitest";
import {
  detectKindFromText,
  isTableText,
  parseTableRows,
} from "../detect";
import {
  buildExportFile,
  parseImportContent,
} from "../importExport";
import { filterClips, countForFilter, sortClips } from "../search";
import {
  orderTransformsForTarget,
  prefersPlainText,
  smartPasteLabel,
  targetAppLabel,
  targetCategory,
} from "../smartPaste";
import { getSnoozePresets } from "../snooze";
import { TRANSFORMS } from "../transform";
import { vaultItemToClip } from "../vault";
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

describe("table detection", () => {
  it("detects TSV tables and parses rows", () => {
    const tsv = "Name\tRent\tBHK\nLake View\t45000\t3\nGreen Park\t42000\t2";
    expect(isTableText(tsv)).toBe(true);
    expect(isTableText("a\tb\nc")).toBe(false);
    expect(detectKindFromText(tsv)).toBe("table");
    expect(parseTableRows(tsv)).toEqual([
      ["Name", "Rent", "BHK"],
      ["Lake View", "45000", "3"],
      ["Green Park", "42000", "2"],
    ]);
  });
});

describe("import / export", () => {
  it("parses Stash JSON exports", () => {
    const json = JSON.stringify({
      app: "Stash",
      items: [
        {
          type: "link",
          url: "https://example.com/a",
          title: "Example A",
          text: "my note",
          tags: ["Dev", "#reading"],
          pinned: true,
          createdAt: 1700000000000,
        },
        { type: "text", text: "A plain note", tags: ["ideas"] },
      ],
    });
    const parsed = parseImportContent(json, "stash.json");
    expect(parsed.formatLabel).toBe("Stash JSON");
    expect(parsed.items).toHaveLength(2);
    expect(parsed.items[0]).toMatchObject({
      type: "link",
      url: "https://example.com/a",
      title: "Example A",
      text: "my note",
      tags: ["dev", "reading"],
      pinned: true,
    });
    expect(parsed.items[1]).toMatchObject({ type: "text", text: "A plain note" });
  });

  it("parses browser bookmarks HTML with folders as tags", () => {
    const html = `<!DOCTYPE NETSCAPE-Bookmark-file-1>
      <DL><p>
        <DT><H3>Bookmarks Bar</H3>
        <DL><p>
          <DT><A HREF="https://example.com/one" ADD_DATE="1700000000" TAGS="tag1">One</A>
          <DD>First bookmark description
          <DT><H3>Reading</H3>
          <DL><p>
            <DT><A HREF="https://example.com/two">Two</A>
          </DL><p>
        </DL><p>
      </DL><p>`;
    const parsed = parseImportContent(html, "bookmarks.html");
    expect(parsed.formatLabel).toBe("Browser Bookmarks (HTML)");
    expect(parsed.items).toHaveLength(2);
    expect(parsed.items[0]).toMatchObject({
      url: "https://example.com/one",
      title: "One",
      description: "First bookmark description",
      tags: ["tag1"],
    });
    expect(parsed.items[1].tags).toContain("reading");
  });

  it("parses Raindrop CSV", () => {
    const csv = `title,url,excerpt,folder,tags,created
My Article,https://example.com/article,Great read,Design/Inspiration,"ui, ux",2024-01-02T03:04:05Z`;
    const parsed = parseImportContent(csv, "raindrop.csv");
    expect(parsed.formatLabel).toBe("Raindrop.io CSV");
    expect(parsed.items).toHaveLength(1);
    expect(parsed.items[0]).toMatchObject({
      type: "link",
      url: "https://example.com/article",
      title: "My Article",
      description: "Great read",
    });
    expect(parsed.items[0].tags).toEqual(
      expect.arrayContaining(["ui", "ux", "design", "inspiration"]),
    );
  });

  it("parses Markdown links and falls back to a note", () => {
    const md = `- [Example](https://example.com/a)\n- https://example.com/b`;
    const parsed = parseImportContent(md, "links.md");
    expect(parsed.items.map((i) => i.url)).toEqual([
      "https://example.com/a",
      "https://example.com/b",
    ]);
    const note = parseImportContent("Just a plain note", "note.txt");
    expect(note.items[0]).toMatchObject({ type: "text", text: "Just a plain note" });
  });

  it("builds JSON/HTML/CSV/Markdown exports respecting scope", () => {
    const clips = [
      makeClip({
        id: "l",
        kind: "link",
        text: "https://example.com/a",
        title: "Example A",
        tags: ["dev"],
        saved: true,
      }),
      makeClip({
        id: "t",
        kind: "text",
        text: "A note",
        tags: ["ideas"],
        archived: true,
      }),
      makeClip({ id: "x", kind: "text", text: "Trashed", trashedAt: 100 }),
    ];

    const json = buildExportFile(clips, "json", "all");
    expect(json.filename).toMatch(/^stash-export-\d{4}-\d{2}-\d{2}\.json$/);
    const parsedJson = JSON.parse(json.content);
    expect(parsedJson.items).toHaveLength(2);
    expect(parsedJson.items[0]).toMatchObject({
      type: "link",
      url: "https://example.com/a",
      title: "Example A",
    });
    const roundTrip = parseImportContent(json.content, "stash-export.json");
    expect(roundTrip.items).toHaveLength(2);

    const html = buildExportFile(clips, "html", "active");
    expect(html.content).toContain("HREF=\"https://example.com/a\"");
    expect(html.content).not.toContain("A note");

    const csv = buildExportFile(clips, "csv", "withTrash");
    expect(csv.content.split("\n")).toHaveLength(4);

    const md = buildExportFile(clips, "markdown", "all");
    expect(md.content).toContain("[Example A](https://example.com/a) #dev");
    expect(md.content).toContain("**Text** #ideas");
  });
});

describe("smart paste", () => {
  it("classifies target apps", () => {
    expect(targetCategory("WindowsTerminal")).toBe("terminal");
    expect(targetCategory("Code.exe")).toBe("editor");
    expect(targetCategory("EXCEL")).toBe("spreadsheet");
    expect(targetCategory("Arc")).toBe("browser");
    expect(targetCategory("Figma")).toBe("design");
    expect(targetCategory("UnknownApp")).toBe("other");
  });

  it("prefers plain text for terminals, editors, spreadsheets", () => {
    expect(prefersPlainText("WindowsTerminal")).toBe(true);
    expect(prefersPlainText("Code")).toBe(true);
    expect(prefersPlainText("EXCEL")).toBe(true);
    expect(prefersPlainText("Arc")).toBe(false);
    expect(prefersPlainText("Figma")).toBe(false);
    expect(prefersPlainText(null)).toBe(false);
  });

  it("reorders transforms based on target app", () => {
    const ordered = orderTransformsForTarget(TRANSFORMS, "WindowsTerminal");
    expect(ordered[0].id).toBe("shell-quote");
    const sheet = orderTransformsForTarget(TRANSFORMS, "EXCEL");
    expect(sheet[0].id).toBe("tsv-csv");
  });

  it("builds labels", () => {
    expect(targetAppLabel({ app: "Code", window: "main.tsx" })).toBe(
      "Code — main.tsx",
    );
    expect(smartPasteLabel({ app: "WindowsTerminal" })).toContain("plain text");
  });
});

describe("vault helpers", () => {
  it("maps decrypted vault items to clip preview shape", () => {
    const clip = vaultItemToClip({
      id: "v1",
      kind: "text",
      text: "secret text",
      tags: ["secret"],
      sensitive: true,
      pinned: true,
      createdAt: 1000,
      updatedAt: 2000,
      trashedAt: undefined,
    });
    expect(clip).toMatchObject({
      id: "v1",
      kind: "text",
      text: "secret text",
      pinned: true,
      saved: true,
      sensitive: true,
      lastUsedAt: 2000,
      tags: ["secret"],
    });
    expect(clip.files).toEqual([]);
    expect(clip.contentHash).toBe("vault:v1");
  });
});

describe("snooze, resurface and search", () => {
  const now = Date.now();

  it("generates snooze presets in the future at 9am", () => {
    const presets = getSnoozePresets(new Date(2026, 11, 17, 14, 30).getTime());
    expect(presets).toHaveLength(3);
    for (const p of presets) {
      expect(p.ts).toBeGreaterThan(new Date(2026, 11, 17, 14, 30).getTime());
      const d = new Date(p.ts);
      expect(d.getHours()).toBe(9);
      expect(d.getMinutes()).toBe(0);
    }
  });

  it("filters snoozed and resurface views", () => {
    const future = now + 3_600_000;
    const clips = [
      makeClip({ id: "future", text: "Later", snoozedUntil: future }),
      makeClip({
        id: "old-saved",
        text: "Old saved",
        saved: true,
        lastUsedAt: now - 5 * 86_400_000,
      }),
      makeClip({
        id: "recent-saved",
        text: "Recent saved",
        saved: true,
        lastUsedAt: now - 60_000,
      }),
      makeClip({ id: "due", text: "Due", saved: true, snoozedUntil: now - 1000 }),
    ];
    expect(
      filterClips(clips, { filter: "snoozed", query: "" }).map((c) => c.id),
    ).toEqual(["future"]);
    const resurfaced = filterClips(clips, { filter: "resurface", query: "" });
    expect(resurfaced.map((c) => c.id)).toEqual(["due", "old-saved"]);
    expect(
      filterClips(clips, { filter: "all", query: "" }).map((c) => c.id),
    ).not.toContain("future");
    expect(countForFilter(clips, "snoozed")).toBe(1);
    expect(countForFilter(clips, "resurface")).toBe(2);
  });

  it("searches OCR text, descriptions, workspace, and synonyms", () => {
    const clips = [
      makeClip({
        id: "img",
        kind: "image",
        text: "",
        title: "Error dialog",
        ocrText: "Connection refused on port 1420",
        workspaceId: "ws-1",
        saved: true,
      }),
      makeClip({
        id: "link",
        kind: "link",
        text: "https://github.com/a/b",
        description: "A blazing fast framework",
      }),
    ];
    expect(
      filterClips(clips, { filter: "all", query: "connection" }).map((c) => c.id),
    ).toEqual(["img"]);
    expect(
      filterClips(clips, { filter: "all", query: "screenshot" }).map((c) => c.id),
    ).toEqual(["img"]);
    expect(
      filterClips(clips, { filter: "all", query: "framework" }).map((c) => c.id),
    ).toEqual(["link"]);
    expect(
      filterClips(clips, { filter: "all", workspace: "ws-1" }).map((c) => c.id),
    ).toEqual(["img"]);
    expect(
      filterClips(clips, { filter: "table", query: "" }).length,
    ).toBe(0);
  });

  it("sorts due snoozed items to the top", () => {
    const clips = [
      makeClip({ id: "normal", lastUsedAt: now }),
      makeClip({ id: "due", snoozedUntil: now - 1000, lastUsedAt: now - 100_000 }),
    ];
    expect(sortClips(clips, "recent").map((c) => c.id)).toEqual(["due", "normal"]);
  });
});
