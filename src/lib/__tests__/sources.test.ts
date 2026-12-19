import { describe, expect, it } from "vitest";
import { collectSmartSources, normalizeSourceKey, parseClipSource } from "../sources";
import type { Clip } from "../types";

function makeClip(overrides: Partial<Clip>): Clip {
  return {
    id: overrides.id ?? "c1",
    kind: "text",
    text: "hello",
    tags: [],
    pinned: false,
    saved: false,
    archived: false,
    sensitive: false,
    useCount: 1,
    createdAt: 1,
    lastUsedAt: 1,
    contentHash: "h1",
    sizeBytes: 5,
    ...overrides,
  };
}

describe("smart sources", () => {
  it("extracts web app sub-source from browser window titles", () => {
    const parsed = parseClipSource("brave", "Flutter fuel tracking app - Claude - Brave");
    expect(parsed).not.toBeNull();
    expect(parsed?.appKey).toBe("brave");
    expect(parsed?.appName).toBe("Brave");
    expect(parsed?.subLabel).toBe("Claude");
    expect(parsed?.chipLabel).toBe("Claude");
    expect(parsed?.category).toBe("ai");
    expect(parsed?.appCategory).toBe("browser");
    expect(parsed?.tooltip).toContain("Brave");
    expect(parsed?.tooltip).toContain("Flutter fuel tracking app");
  });

  it("extracts project name from code editor window titles", () => {
    const a = parseClipSource("Code", "stash-desktop — lib.rs");
    expect(a?.appName).toBe("VS Code");
    expect(a?.subLabel).toBe("stash-desktop");
    expect(a?.detail).toBe("lib.rs");

    const b = parseClipSource("code", "app.css — stash-desktop — Visual Studio Code");
    expect(b?.appKey).toBe("code");
    expect(b?.subLabel).toBe("stash-desktop");
    expect(b?.detail).toBe("app.css");
  });

  it("merges duplicate source app casings and keeps nested sub-sources", () => {
    const groups = collectSmartSources([
      makeClip({ id: "1", sourceApp: "explorer", sourceWindow: "Downloads" }),
      makeClip({ id: "2", sourceApp: "Explorer", sourceWindow: "Documents" }),
      makeClip({ id: "3", sourceApp: "brave", sourceWindow: "Fuel app - Claude - Brave" }),
      makeClip({ id: "4", sourceApp: "Brave", sourceWindow: "Issues - GitHub - Brave" }),
    ]);

    const explorer = groups.find((g) => g.appKey === "explorer");
    expect(explorer?.count).toBe(2);
    expect(explorer?.appName).toBe("Explorer");

    const brave = groups.find((g) => g.appKey === "brave");
    expect(brave?.count).toBe(2);
    expect(brave?.subs.map((s) => s.label)).toEqual(["Claude", "GitHub"]);
  });

  it("normalizes app keys consistently", () => {
    expect(normalizeSourceKey("msedge")).toBe("edge");
    expect(normalizeSourceKey("Microsoft Edge")).toBe("edge");
    expect(normalizeSourceKey("opencode-desktop")).toBe("opencode");
  });
});
