import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";
import { parseDuckDuckGoHtml } from "../../src/search/ddg-parser.js";

const fixturePath = path.join(path.dirname(fileURLToPath(import.meta.url)), "fixtures", "ddg-basic.html");
const html = readFileSync(fixturePath, "utf8");

describe("parseDuckDuckGoHtml", () => {
  it("parses all results when limit >= result count", () => {
    const out = parseDuckDuckGoHtml(html, 10);
    expect(out.length).toBe(6);
  });

  it("respects limit", () => {
    const out = parseDuckDuckGoHtml(html, 2);
    expect(out.length).toBe(2);
    expect(out[0].title).toContain("Playwright: Fast");
  });

  it("decodes uddg URL parameter", () => {
    const out = parseDuckDuckGoHtml(html, 10);
    expect(out[0].url).toBe("https://github.com/playwright");
    expect(out[1].url).toBe("https://playwright.dev/");
  });

  it("keeps raw href when no uddg param", () => {
    const out = parseDuckDuckGoHtml(html, 10);
    const direct = out.find((r) => r.url === "https://direct.example.com/no-uddg");
    expect(direct).toBeDefined();
  });

  it("falls back to a.result-link selector", () => {
    const out = parseDuckDuckGoHtml(html, 10);
    const legacy = out.find((r) => r.title === "Legacy selector variant (a.result-link)");
    expect(legacy).toBeDefined();
    expect(legacy?.url).toBe("https://fallback.com/path");
  });

  it("returns empty snippet when missing", () => {
    const out = parseDuckDuckGoHtml(html, 10);
    const noSnippet = out.find((r) => r.snippet === "");
    expect(noSnippet).toBeDefined();
  });

  it("returns empty array when no .result elements", () => {
    const out = parseDuckDuckGoHtml("<html><body><div>no results here</div></body></html>", 10);
    expect(out).toEqual([]);
  });

  it("skips empty .result containers", () => {
    const out = parseDuckDuckGoHtml(html, 10);
    expect(out.every((r) => r.title !== "" || r.url !== "" || r.snippet !== "")).toBe(true);
  });

  it("prefers .result__snippet-text over .result__snippet", () => {
    const out = parseDuckDuckGoHtml(html, 10);
    const legacy = out.find((r) => r.url === "https://fallback.com/path");
    expect(legacy?.snippet).toContain("Legacy DDG layout");
  });
});
