import type { SearchSection } from "./types.js";

export function formatSearchMarkdown(sections: SearchSection[]): string {
  const lines: string[] = [];
  for (const { query, items } of sections) {
    lines.push(`## ${query}`);
    if (items.length === 0) {
      lines.push("_(no results)_");
      lines.push("");
      continue;
    }
    items.forEach((it, i) => {
      lines.push(`${i + 1}. ${it.title || "(no title)"}`);
      if (it.snippet) lines.push(`   ${it.snippet}`);
      if (it.url) lines.push(`   ${it.url}`);
    });
    lines.push("");
  }
  return lines.join("\n");
}
