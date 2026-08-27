import { load } from "cheerio";
import type { SearchResult } from "./types.js";

const LINK_SELECTORS = [
  "a.result__a",
  "a.result-link",
  'a[href*="uddg="]',
] as const;

const SNIPPET_SELECTORS = [
  ".result__snippet",
  ".result__snippet-text",
  ".snippet",
] as const;

export function parseDuckDuckGoHtml(html: string, limit: number): SearchResult[] {
  const $ = load(html);
  const results: SearchResult[] = [];

  $(".result").slice(0, limit).each((_, el) => {
    const node = $(el);

    let link = $([] as unknown as string);
    for (const sel of LINK_SELECTORS) {
      const found = node.find(sel).first();
      if (found.length) { link = found; break; }
    }
    const rawHref = link.attr("href") ?? "";
    if (!rawHref) return;

    let snippet = "";
    for (const sel of SNIPPET_SELECTORS) {
      const found = node.find(sel).first();
      if (found.length) { snippet = found.text().trim(); break; }
    }

    results.push({
      title: link.text().trim(),
      url: extractRealUrl(rawHref),
      snippet,
    });
  });

  return results;
}

function extractRealUrl(rawHref: string): string {
  if (!rawHref) return "";
  try {
    const u = new URL(rawHref, "https://html.duckduckgo.com");
    const uddg = u.searchParams.get("uddg");
    return uddg ? decodeURIComponent(uddg) : rawHref;
  } catch {
    return rawHref;
  }
}
