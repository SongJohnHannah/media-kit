import { mkdir, mkdtemp, writeFile } from "node:fs/promises";
import path from "node:path";
import robotsParser from "robots-parser";
import { pwRead } from "./playwright-client.js";
import { pageContentProblem } from "./page-content.js";
import { extractHtml, WebContentError, type WebPage } from "./web-content.js";
import { getWebResource, WebTargetError, webUserAgent } from "./web-http.js";
import { safeFilename } from "./safe-path.js";

type ReadEngine = "auto" | "http" | "browser";
class UnsupportedPage extends Error {}
class RobotsDenied extends Error {}

async function readHttp(url: string, check?: (url: URL) => Promise<void>, deadline?: AbortSignal): Promise<WebPage> {
  const resource = await getWebResource(url, check, deadline);
  if (resource.status < 200 || resource.status >= 300) throw new Error("网页返回 HTTP " + resource.status);
  if (!resource.data) throw new UnsupportedPage("只支持 HTML 或纯文本网页：" + (resource.type || "没有正文"));
  if (resource.type === "text/plain" || resource.type === "text/markdown") {
    const text = new TextDecoder(resource.charset || "utf-8").decode(resource.data).trim();
    const problem = pageContentProblem("", text);
    if (problem) throw new WebContentError(problem);
    return { url: resource.url, title: "", text, links: [] };
  }
  return extractHtml(resource.data, resource.url, resource.charset);
}

export async function readWebPage(url: string, engine: ReadEngine) {
  if (engine === "browser") return { ...await pwRead(url), engine };
  try {
    return { ...await readHttp(url), engine: "http" };
  } catch (httpError) {
    if (engine === "http" || httpError instanceof WebTargetError || httpError instanceof UnsupportedPage) throw httpError;
    try {
      return { ...await pwRead(url), engine: "browser" };
    } catch (browserError) {
      const http = String(httpError instanceof Error ? httpError.message : httpError).split("\n")[0];
      const browser = String(browserError instanceof Error ? browserError.message : browserError).split("\n")[0];
      throw new Error("未获得正文。HTTP：" + http + "。Chrome：" + browser);
    }
  }
}

function withoutFragment(url: string) {
  const parsed = new URL(url);
  parsed.hash = "";
  return parsed.href;
}

export async function archiveSite(url: string, limit: number, outputDir: string) {
  const seed = withoutFragment(url);
  const start = new URL(seed);
  const directory = start.pathname.endsWith("/") ? start.pathname : start.pathname.slice(0, start.pathname.lastIndexOf("/") + 1);
  const host = (target: URL) => target.host.replace(/^www\./i, "");
  const inScope = (target: URL) => host(target) === host(start) && target.pathname.startsWith(directory);
  const deadline = AbortSignal.timeout(45000);
  const rules = new Map<string, ReturnType<typeof robotsParser>>();
  async function checkCrawlTarget(target: URL) {
    if (!inScope(target)) throw new Error("重定向超出归档范围");
    if (!rules.has(target.origin)) {
      const robotsUrl = new URL("/robots.txt", target);
      const resource = await getWebResource(robotsUrl.href, redirected => {
        if (host(redirected) !== host(start)) throw new Error("robots.txt 重定向超出归档范围");
      }, deadline);
      if (resource.status >= 500 || resource.status === 429) throw new Error("暂时无法读取 robots.txt");
      rules.set(target.origin, robotsParser(robotsUrl.href, resource.data?.toString("utf8") ?? ""));
    }
    if (rules.get(target.origin)?.isAllowed(target.href, webUserAgent) === false) throw new RobotsDenied();
  }

  const pages = new Map<string, WebPage>();
  const ignored: { url: string; reason: string }[] = [];
  const errors: typeof ignored = [];
  const robotsBlocked: string[] = [];
  const queue = new Set([seed]);
  for (const target of queue) {
    if (deadline.aborted || pages.size >= limit) break;
    try {
      const page = await readHttp(target, checkCrawlTarget, deadline);
      const finalUrl = withoutFragment(page.url);
      pages.set(finalUrl, { ...page, url: finalUrl });
      if (target === seed) {
        for (const link of page.links) {
          if (inScope(new URL(link)) && !pages.has(withoutFragment(link))) queue.add(withoutFragment(link));
          if (queue.size >= 100) break;
        }
      }
    } catch (err) {
      const reason = err instanceof Error ? err.message : String(err);
      if (err instanceof RobotsDenied) robotsBlocked.push(target);
      else if (err instanceof WebContentError || err instanceof UnsupportedPage) ignored.push({ url: target, reason });
      else errors.push({ url: target, reason });
    }
  }
  if (deadline.aborted) errors.push({ url: seed, reason: "归档达到 45 秒上限" });
  if (!pages.size) {
    const reason = errors[0]?.reason ?? ignored[0]?.reason ?? "robots.txt 限制";
    throw new Error("未找到可保存的正文：" + reason);
  }

  await mkdir(outputDir, { recursive: true });
  const folder = await mkdtemp(path.resolve(outputDir, "crawl-" + safeFilename(start.hostname, 45) + "-"));
  const index: { file: string; url: string; title: string }[] = [];
  for (const { text, title, url } of pages.values()) {
    const file = String(index.length + 1).padStart(3, "0") + ".md";
    await writeFile(path.join(folder, file), text + "\n", { flag: "wx" });
    index.push({ file, url, title });
  }
  await writeFile(path.join(folder, "index.json"), JSON.stringify({ url, pages: index, ignored, errors, robotsBlocked }, null, 2), { flag: "wx" });
  return { folder, saved: index.length, ignored: ignored.length, errors: errors.length, robotsBlocked: robotsBlocked.length };
}
