import { describe, expect, it } from "vitest";
import { highlightCodeToHtml, resolveLanguage } from "../codeHighlight";

describe("syntax highlighting", () => {
  it("highlights known languages with hljs tokens", () => {
    const html = highlightCodeToHtml("const x = 42;", "typescript");
    expect(html).toContain("hljs-keyword");
    expect(html).toContain("hljs-number");
  });

  it("maps detectLanguage aliases to registered grammars", () => {
    expect(resolveLanguage("shell")).toBe("bash");
    expect(resolveLanguage("html")).toBe("xml");
    expect(resolveLanguage("ts")).toBe("typescript");
    expect(resolveLanguage("unknown-lang")).toBeNull();
  });

  it("escapes code safely when no language is known", () => {
    const html = highlightCodeToHtml('<img src=x onerror="alert(1)">', null);
    expect(html).not.toContain("<img");
    expect(html).toContain("&lt;img");
  });

  it("escapes markup inside highlighted HTML", () => {
    const html = highlightCodeToHtml("<script>alert(1)</script>", "html");
    expect(html).not.toContain("<script");
    expect(html).toContain("hljs-tag");
  });

  it("keeps tokens while applying search match highlighting", () => {
    const html = highlightCodeToHtml("const total = 42;", "javascript", "total");
    expect(html).toContain("hljs-keyword");
    expect(html).toContain('<mark class="hl">total</mark>');
  });

  it("escapes query matches safely", () => {
    const html = highlightCodeToHtml("x < y", null, "<");
    expect(html).toContain('<mark class="hl">&lt;</mark>');
    expect(html).not.toContain("<mark class=\"hl\"><");
  });
});
