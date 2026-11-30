import { chromium, type Browser } from "playwright-core";
import path from "node:path";
import fs from "node:fs";
import { ensureChromeRunning, isCdpReady } from "./cdp-client.js";
import { toNativeOutputDir } from "./native-path.js";
import { parseDuckDuckGoHtml } from "./search/ddg-parser.js";
import { formatSearchMarkdown } from "./search/markdown.js";
import type { SearchSection } from "./search/types.js";
import { logWarn } from "./utils.js";
import { extractHtml, postSelectors } from "./web-content.js";
import { validateNetworkTarget, validateResolvedHost } from "./network-policy.js";

const BROWSER_BASE_URL = process.env.MEDIAKIT_BROWSER_URL ?? "http://127.0.0.1:9333";
const OUTPUT_DIR = toNativeOutputDir(process.env.MEDIAKIT_OUTPUT_DIR ?? "/mnt/d/Download");
const CHROME_PATH = process.env.CHROME_PATH ?? "";
const CHROME_USER_DATA_DIR = process.env.MEDIAKIT_CHROME_USER_DATA_DIR ?? "";

async function withRetry<T>(fn: () => Promise<T>, label: string): Promise<T> {
  try { return await fn(); }
  catch (err) {
    logWarn(`[playwright] ${label} failed once, retrying:`, err);
    await new Promise((r) => setTimeout(r, 500));
    return await fn();
  }
}

async function connect(): Promise<Browser> {
  const port = parseInt(new URL(BROWSER_BASE_URL).port || "9333", 10);
  await ensureChromeRunning(port, {
    chromeUserDataDir: CHROME_USER_DATA_DIR || undefined,
    chromeExecutablePath: CHROME_PATH || undefined,
  });
  try {
    return await chromium.connectOverCDP(BROWSER_BASE_URL, { timeout: 10000 });
  } catch (err) {
    throw new Error(
      `playwright connect to ${BROWSER_BASE_URL} failed (Chrome may be in zombie state): ${String(err)}. ` +
      `Try restarting Claude Code to trigger ensureChromeRunning restart.`,
    );
  }
}

function findPageForHost(context: ReturnType<Browser["contexts"]>[0], host: string) {
  return context.pages().find((p) => {
    try { return new URL(p.url()).hostname === host; } catch { return false; }
  });
}

export async function pwBrowse(url: string): Promise<number> {
  return await withRetry(async () => {
    const browser = await connect();
    try {
      const context = browser.contexts()[0] ?? (await browser.newContext());
      const host = new URL(url).hostname;
      const page = findPageForHost(context, host) ?? (await context.newPage());
      await page.goto(url, { waitUntil: "domcontentloaded", timeout: 30000 });
      return context.pages().indexOf(page) + 1;
    } finally {
      await browser.close();
    }
  }, "browse");
}

export async function pwRead(url: string) {
  const rejected = await validateResolvedHost(url);
  if (rejected) throw new Error(rejected);
  const result = await withRetry(async () => {
    const browser = await connect();
    try {
      const context = browser.contexts()[0] ?? (await browser.newContext());
      const page = await context.newPage();
      try {
        const response = await page.goto(url, { waitUntil: "domcontentloaded", timeout: 30000 });
        if (response && response.status() >= 400) return { problem: "网页返回 HTTP " + response.status() };
        const selectors = postSelectors(page.url());
        if (selectors.length) {
          await page.waitForSelector(selectors.join(", "), { timeout: 5000 }).catch(() => {});
        } else {
          await page.waitForFunction(() => {
            const content = document.body?.innerText.trim() ?? "";
            return content && !/^(?:loading|加载中|正在加载)[.…\s]*$/i.test(content);
          }, undefined, { timeout: 5000 }).catch(() => {});
        }
        const finalUrl = page.url();
        const problem = validateNetworkTarget(finalUrl);
        return problem ? { problem } : { html: await page.content(), url: finalUrl };
      } finally {
        await page.close();
      }
    } finally {
      await browser.close();
    }
  }, "read");
  if (!result.html) throw new Error(result.problem || "没有提取到正文");
  return extractHtml(result.html, result.url);
}

export async function pwScreenshot(url: string): Promise<string> {
  return await withRetry(async () => {
    const browser = await connect();
    try {
      const context = browser.contexts()[0] ?? (await browser.newContext());
      const host = new URL(url).hostname;
      const page = findPageForHost(context, host) ?? (await context.newPage());
      await page.goto(url, { waitUntil: "domcontentloaded", timeout: 30000 });
      await page.waitForLoadState("networkidle", { timeout: 5000 }).catch(() => {});
      const date = new Date().toISOString().slice(0, 10);
      const safeHost = host.replace(/[^a-z0-9]/gi, "_");
      const filePath = path.join(OUTPUT_DIR, date, `${safeHost}.png`);
      await fs.promises.mkdir(path.dirname(filePath), { recursive: true });
      await page.screenshot({ path: filePath, fullPage: true, timeout: 30000 });
      return filePath;
    } finally {
      await browser.close();
    }
  }, "screenshot");
}

export async function pwSearch(queries: string[], limit: number): Promise<string> {
  return await withRetry(async () => {
    const browser = await connect();
    try {
      const context = browser.contexts()[0] ?? (await browser.newContext());
      const searchHost = "html.duckduckgo.com";

      const sections: SearchSection[] = await Promise.all(queries.map(async (query) => {
        const page = await context.newPage();
        try {
          await page.goto(
            `https://${searchHost}/html/?q=${encodeURIComponent(query)}`,
            { waitUntil: "domcontentloaded", timeout: 30000 },
          );
          await page.waitForSelector(".result", { timeout: 10000 }).catch(() => {});
          const html = await page.content();
          return { query, items: parseDuckDuckGoHtml(html, limit) };
        } finally {
          await page.close();
        }
      }));

      return formatSearchMarkdown(sections);
    } finally {
      await browser.close();
    }
  }, "search");
}

// ── Facade for external skills ───────────────────────────────────────
// Other skills / scripts can use these to drive the same Chrome instance
// without reimplementing launch/connect lifecycle.

export function browserCdpUrl(): string {
  return BROWSER_BASE_URL;
}

export async function isBrowserReady(): Promise<boolean> {
  const port = parseInt(new URL(BROWSER_BASE_URL).port || "9333", 10);
  return await isCdpReady(port);
}

export async function ensureBrowser(): Promise<string> {
  const port = parseInt(new URL(BROWSER_BASE_URL).port || "9333", 10);
  const ready = await ensureChromeRunning(port, {
    chromeUserDataDir: CHROME_USER_DATA_DIR || undefined,
    chromeExecutablePath: CHROME_PATH || undefined,
  });
  if (!ready) throw new Error(`Chrome CDP failed to start at ${BROWSER_BASE_URL}`);
  return BROWSER_BASE_URL;
}
