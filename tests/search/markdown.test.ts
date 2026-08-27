import { describe, it, expect } from "vitest";
import { formatSearchMarkdown } from "../../src/search/markdown.js";

describe("formatSearchMarkdown", () => {
  it("joins sections with ## headers", () => {
    const md = formatSearchMarkdown([
      { query: "typescript", items: [{ title: "TS", url: "https://ts.dev", snippet: "language" }] },
      { query: "rust", items: [{ title: "Rust", url: "https://rust-lang.org", snippet: "systems" }] },
    ]);
    expect(md).toContain("## typescript");
    expect(md).toContain("## rust");
    expect(md).toContain("https://ts.dev");
    expect(md).toContain("https://rust-lang.org");
  });

  it("renders numbered items with title/snippet/url", () => {
    const md = formatSearchMarkdown([
      { query: "q", items: [{ title: "A", url: "https://a.com", snippet: "snippet A" }] },
    ]);
    expect(md).toContain("1. A");
    expect(md).toContain("   snippet A");
    expect(md).toContain("   https://a.com");
  });

  it("uses (no results) for empty items", () => {
    const md = formatSearchMarkdown([{ query: "xyz", items: [] }]);
    expect(md).toContain("## xyz");
    expect(md).toContain("_(no results)_");
  });

  it("falls back to (no title) for empty title", () => {
    const md = formatSearchMarkdown([
      { query: "q", items: [{ title: "", url: "https://x.com", snippet: "" }] },
    ]);
    expect(md).toContain("1. (no title)");
    expect(md).not.toContain("   snippet");
    expect(md).toContain("   https://x.com");
  });

  it("omits snippet line when snippet is empty", () => {
    const md = formatSearchMarkdown([
      { query: "q", items: [{ title: "T", url: "https://u.com", snippet: "" }] },
    ]);
    const lines = md.split("\n");
    expect(lines).not.toContain("   ");
  });

  it("returns empty string for empty input", () => {
    expect(formatSearchMarkdown([])).toBe("");
  });
});
