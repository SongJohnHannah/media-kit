import { load, loadBuffer } from "cheerio";
import Turndown from "turndown";
import { pageContentProblem } from "./page-content.js";

const markdown = new Turndown({ headingStyle: "atx", codeBlockStyle: "fenced" });
export class WebContentError extends Error {}

export interface WebPage {
  url: string;
  title: string;
  text: string;
  links: string[];
}

export function httpUrl(href: string, base: string): string | undefined {
  try {
    const url = new URL(href, base);
    if (["http:", "https:"].includes(url.protocol) && !url.username && !url.password) return url.href;
  } catch {
    return undefined;
  }
}

export function postSelectors(url: string): string[] {
  const { hostname, pathname } = new URL(url);
  if (/(^|\.)(x\.com|twitter\.com)$/.test(hostname) && /\/status\/\d+/.test(pathname)) return ['[data-testid="tweetText"]'];
  if (/(^|\.)xiaohongshu\.com$/.test(hostname) && /^\/(explore|discovery\/item)\//.test(pathname)) {
    return ["#detail-desc", ".note-content .desc", "#detail-title"];
  }
  return [];
}

export function extractHtml(html: string | Buffer, url: string, encoding?: string): WebPage {
  const $ = typeof html === "string" ? load(html) : loadBuffer(html, { encoding: { transportLayerEncodingLabel: encoding } });
  const title = $("title").first().text().trim();
  const base = httpUrl($("base[href]").first().attr("href") || url, url) ?? url;
  $("script,style,noscript,template,svg,iframe,[hidden],[aria-hidden=true]").remove();

  const links = new Set<string>();
  $("a[href], img[src]").each((_, element) => {
    const node = $(element);
    const attr = node.is("img") ? "src" : "href";
    const resolved = httpUrl(node.attr(attr) ?? "", base);
    if (resolved) {
      node.attr(attr, resolved);
      if (attr === "href") links.add(resolved);
    } else node.removeAttr(attr);
  });
  $("nav,footer,aside,form,[role=navigation],[role=banner],[role=contentinfo]").remove();

  const selectors = postSelectors(url);
  const body = $("body");
  const candidate = [...selectors, "article", "main", '[role="main"]']
    .map(selector => $(selector).filter((_, node) => Boolean($(node).text().trim())).first())
    .find(element => element.length) ?? body;
  const text = markdown.turndown(candidate.html() ?? "").trim();
  const problem = pageContentProblem(title, body.text().trim()) ?? pageContentProblem(title, text);
  if (problem) throw new WebContentError(problem);
  if (/^(?:loading|加载中|正在加载)[.…\s]*$/i.test(text)) throw new WebContentError("网页正文仍在加载");
  return { url, title, text, links: [...links] };
}
