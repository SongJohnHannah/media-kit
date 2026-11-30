import { load, loadBuffer, type CheerioAPI } from "cheerio";
import Turndown from "turndown";
import { pageContentProblem } from "./page-content.js";

const markdown = new Turndown({ headingStyle: "atx", codeBlockStyle: "fenced" });
export class WebContentError extends Error {}

export interface WebPage {
  url: string;
  title: string;
  text: string;
  links: string[];
  imageUrls?: string[];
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
  if (/(^|\.)(x\.com|twitter\.com)$/.test(hostname) && /\/(?:status|article)\/\d+/.test(pathname)) {
    return ['[data-testid="twitterArticleRichTextView"]', '[data-testid="tweetText"]', 'h1'];
  }
  if (/(^|\.)xiaohongshu\.com$/.test(hostname) && /^\/(explore|discovery\/item)\//.test(pathname)) {
    return ["#detail-desc", ".note-content .desc", "#detail-title"];
  }
  return [];
}

function isolateXArticle($: CheerioAPI, url: string) {
  const page = new URL(url);
  const post = page.pathname.match(/^\/([\w]+)\/(status|article)\/(\d+)\/?$/i);
  if (!post || !/(^|\.)(x\.com|twitter\.com)$/.test(page.hostname)) return false;
  const mediaPath = `/${post[1].toLowerCase()}/article/${post[3]}/media/`;
  const isArticleMedia = (href: string | undefined) => {
    const resolved = href && httpUrl(href, url);
    if (!resolved) return false;
    const target = new URL(resolved);
    return /(^|\.)(x\.com|twitter\.com)$/.test(target.hostname) && target.pathname.toLowerCase().startsWith(mediaPath);
  };
  const hasArticleMeta = post[2].toLowerCase() === "article" || $('meta[property="og:type"]').attr("content") === "article";
  const metaTitle = $('meta[property="og:title"]').attr("content") || $("title").first().text();
  for (const heading of $("h1").toArray()) {
    const title = $(heading).text().trim();
    const ancestors = $(heading).parents('[hidden],[aria-hidden=true]').toArray();
    // X sends public article markup in a React streaming segment, before the
    // browser moves it into the matching template. Leave other hidden DOM alone.
    const isPublic = ancestors.every(node => {
      const segment = $(node).attr("id")?.match(/^S:([a-z\d]+)$/i);
      return Boolean(segment && $(node).is("div[hidden]") && $(`template[id="B:${segment[1]}"]`).length);
    });
    if (!isPublic || !title) continue;
    const parents = $(heading).parents().toArray();
    const legacyView = parents.find(node => $(node).is('[data-testid="twitterArticleReadView"]') &&
      $(node).find('[data-testid="twitterArticleRichTextView"]').length);
    const candidates = legacyView ? [legacyView, ...parents.filter(node => node !== legacyView)] : parents;
    for (const parent of candidates) {
      const root = $(parent);
      if (root.is("main,body,html,[hidden]")) break;
      if (!root.find('p,h2,h3,h4,[data-testid="twitterArticleRichTextView"]').text().trim()) continue;
      const media = root.find("a[href]").filter((_, link) => isArticleMedia($(link).attr("href")));
      if (!media.length && parent !== legacyView && !(hasArticleMeta && metaTitle.includes(title) && root.find("p").length > 1)) continue;
      if (media.length) {
        root.find("img").filter((_, img) => !isArticleMedia($(img).closest("a[href]").attr("href"))).remove();
      }
      $("body").html(root.html() ?? "");
      return true;
    }
  }
  return false;
}

export function extractHtml(html: string | Buffer, url: string, encoding?: string): WebPage {
  const $ = typeof html === "string" ? load(html) : loadBuffer(html, { encoding: { transportLayerEncodingLabel: encoding } });
  const title = $("title").first().text().trim();
  const base = httpUrl($("base[href]").first().attr("href") || url, url) ?? url;
  const xArticle = isolateXArticle($, url);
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
  const candidate = xArticle ? body : [...selectors.filter(selector => selector !== "h1"), "article", "main", '[role="main"]']
    .map(selector => $(selector).filter((_, node) => Boolean($(node).text().trim())).first())
    .find(element => element.length) ?? body;
  const text = markdown.turndown(candidate.html() ?? "").trim();
  const problem = pageContentProblem(title, body.text().trim()) ?? pageContentProblem(title, text);
  if (problem) throw new WebContentError(problem);
  if (/^(?:loading|加载中|正在加载)[.…\s]*$/i.test(text)) throw new WebContentError("网页正文仍在加载");
  const imageUrls = xArticle ? candidate.find("img[src]").toArray().map(image => $(image).attr("src")!).filter(Boolean) : undefined;
  return { url, title, text, links: [...links], ...(imageUrls?.length ? { imageUrls } : {}) };
}
