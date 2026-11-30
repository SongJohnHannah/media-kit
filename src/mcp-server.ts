#!/usr/bin/env node
/**
 * MCP server for media-kit.
 *
 * Exposes browser automation tools to Claude Code via MCP:
 *   - download  → videos/images/audio from any site
 *   - read      → read a page or route an archive request to the crawler
 *   - crawl     → archive pages from a public site as Markdown
 *   - browse    → open a URL in Chrome (user can see it)
 *   - screenshot → capture a webpage screenshot
 *
 * Usage:
 *   "mcpServers": {
 *     "media-kit": {
 *       "command": "media-kit-mcp"
 *     }
 *   }
 *
 * Environment variables:
 *   MEDIAKIT_BROWSER_URL        — CDP URL (default: http://127.0.0.1:9333)
 *   MEDIAKIT_PROXY_URL          — HTTP proxy
 *   MEDIAKIT_OUTPUT_DIR         — download directory (default: /mnt/d/Download)
 *   MEDIAKIT_CHROME_USER_DATA_DIR — Chrome profile dir (default: ~/.media-kit/browser/user-data)
 *   CHROME_PATH                 — Chrome executable path (auto-detect if unset)
 */

import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import {
  CallToolRequestSchema,
  ListToolsRequestSchema,
} from "@modelcontextprotocol/sdk/types.js";
import { z } from "zod/v4";
import { MediaKit } from "./index.js";
import { pwBrowse, pwScreenshot, pwSearch } from "./playwright-client.js";
import { validateNetworkTarget } from "./network-policy.js";
import { toNativeOutputDir } from "./native-path.js";
import { archiveSite, readWebPage } from "./web-capture.js";

// ── Config from env ──

const BROWSER_BASE_URL = process.env.MEDIAKIT_BROWSER_URL ?? "http://127.0.0.1:9333";
const PROXY_URL = process.env.MEDIAKIT_PROXY_URL ?? "";
const OUTPUT_DIR = toNativeOutputDir(process.env.MEDIAKIT_OUTPUT_DIR ?? "/mnt/d/Download");
const CHROME_PATH = process.env.CHROME_PATH ?? process.env.MEDIAKIT_CHROME_PATH ?? "";
const CHROME_USER_DATA_DIR = process.env.MEDIAKIT_CHROME_USER_DATA_DIR ?? "";

// ── Safety ──
// validateNetworkTarget() lives in ./network-policy.ts — single source of
// truth for SSRF / private-IP rejection across MCP entry points, yt-dlp,
// and CDP-derived fetches.

// ── Shared schemas ──

const UrlParam = z.string().url().refine((u) => validateNetworkTarget(u) === null, { message: "URL 被安全规则拦截" });

const DownloadSchema = z.object({
  url: UrlParam.describe("视频/音频/图片 URL"),
  mediaType: z.enum(["auto", "video", "image", "text", "audio"]).optional().default("auto")
    .describe('内容类型提示。auto=自动, video=视频, image=图片, text=文章/帖子, audio=仅音频'),
  title: z.string().optional().describe("文件标题/主题，用于归类"),
  format: z.string().optional().describe('视频格式，如 "best" "mp4" "720p"'),
  extractAudio: z.boolean().optional().describe("仅提取音频 (mp3)"),
  extractAudioTrack: z.boolean().optional().describe("下载视频后额外提取音轨"),
  transcribe: z.boolean().optional().describe("转录音频为文字 (Whisper GPU)"),
  analyze: z.boolean().optional().describe("分析视频画面内容 (本地视觉模型)"),
});

const ArchiveOptionsSchema = z.object({
  limit: z.number().int().min(1).max(30).default(10).describe("最多抓取的页面数"),
});

const ReadSchema = z.object({
  url: UrlParam.describe("要读取的网页 URL"),
  engine: z.enum(["auto", "http", "browser"]).default("auto")
    .describe("auto 自动切换，http 直接读取，browser 使用 Chrome 会话"),
  archive: ArchiveOptionsSchema.optional()
    .describe("用户要求批量抓取、归档或保存入口页及其链接时传入。默认页数使用空对象。读取、摘要或引用单页时省略。"),
});

const CrawlSchema = z.object({
  url: UrlParam.describe("公开网站的入口 URL"),
  limit: ArchiveOptionsSchema.shape.limit,
});

const BrowseSchema = z.object({
  url: UrlParam.describe("要在浏览器中打开的 URL"),
});

const SearchSchema = z.object({
  queries: z.array(z.string().min(1)).min(1)
    .describe("搜索关键词列表（多个并行执行）"),
  limit: z.number().int().min(1).max(20).optional().default(10)
    .describe("每个关键词最多返回几条结果"),
});

const ScreenshotSchema = z.object({
  url: UrlParam.describe("要截图的网页 URL"),
});

// ── Helpers ──

function maskPath(p: string): string {
  return p.replace(/^\/mnt\/[a-z]\//, "D:\\").replace(/^\/home\/[^/]+\//, "~/");
}

async function archiveMarkdown(url: string, limit: number) {
  const { saved, ignored, errors, robotsBlocked, folder } = await archiveSite(url, limit, OUTPUT_DIR);
  const summary = `已归档 ${saved} 页 Markdown。${ignored} 页无可用正文，${errors} 个抓取错误，${robotsBlocked} 页受 robots.txt 限制。`;
  const text = [summary, "保存目录：" + maskPath(folder), "index.json 记录来源、标题、跳过项和错误。"].join("\n");
  return { content: [{ type: "text" as const, text }] };
}

// ── Server ──

const server = new Server(
  { name: "media-kit", version: "1.5.3" },
  { capabilities: { tools: {} } },
);

const kit = new MediaKit({
  browserBaseUrl: BROWSER_BASE_URL,
  proxyUrl: PROXY_URL || undefined,
  outputDir: OUTPUT_DIR,
  chromeExecutablePath: CHROME_PATH || undefined,
  chromeUserDataDir: CHROME_USER_DATA_DIR || undefined,
});

server.setRequestHandler(ListToolsRequestSchema, async () => ({
  tools: [
    {
      name: "download",
      description:
        "下载视频/音频/图片/文件。支持抖音、小红书、X/Twitter、YouTube、Bilibili 等 1800+ 平台。" +
        "自动选择 CDP 浏览器或 yt-dlp。可转音频、转文字。\n\n" +
        "🚨 使用优先级：最后选择。请先尝试 web_fetch 等内置工具。仅当内置工具被目标网站拦截" +
        "（返回 403/验证码/空内容/反爬提示/JS 渲染空白）时，再使用此工具兜底。" +
        "它通过真实 CDP 浏览器加载，能绕过大多数反爬措施。\n\n" +
        "Triggers: web_fetch被拦 反爬 403 forbidden 验证码 空内容 抓取失败 下载被限制 需要真实浏览器",
      inputSchema: {
        type: "object",
        properties: {
          url: { type: "string", description: "视频/音频/图片 URL" },
          mediaType: { type: "string", enum: ["auto","video","image","text","audio"], default: "auto",
            description: "内容类型: auto=自动 video=视频 image=图片 text=文字 audio=音频" },
          title: { type: "string", description: "文件标题" },
          format: { type: "string", description: '格式如 "best" "mp4" "720p"' },
          extractAudio: { type: "boolean", description: "仅提取音频 mp3" },
          extractAudioTrack: { type: "boolean", description: "下载后额外提取音轨" },
          transcribe: { type: "boolean", description: "转录音频为文字" },
        },
        required: ["url"],
      },
    },
    {
      name: "read",
      description:
        "网页读取和 Markdown 归档的默认入口。用户要求阅读、摘要或引用一个链接时，传 url，先直接读取，失败后用 Chrome 重试。" +
        "用户要求归档文档入口及其链接或批量保存网页时，在同一次调用中填写 archive，自动执行归档。",
      inputSchema: { ...z.toJSONSchema(ReadSchema, { io: "input" }), type: "object" },
    },
    {
      name: "crawl",
      description: "显式归档公开入口页及其直接链接为 Markdown，遵守 robots.txt。日常网页任务也可通过 read 的 archive 参数执行。",
      inputSchema: { ...z.toJSONSchema(CrawlSchema, { io: "input" }), type: "object" },
    },
    {
      name: "browse",
      description:
        "在 Chrome 浏览器中打开一个网页（你可以在 Windows 屏幕上看到它）。" +
        "用于需要你亲自查看/操作的页面，或需要登录后才能访问的内容。" +
        "浏览器保持打开状态，你可以在 Chrome 中手动操作。\n\n" +
        "Triggers: 打开浏览器 用 Chrome 打开 在浏览器中查看 显示这个页面 帮我打开",
      inputSchema: {
        type: "object",
        properties: {
          url: { type: "string", description: "要在 Chrome 中打开的 URL" },
        },
        required: ["url"],
      },
    },
    {
      name: "screenshot",
      description:
        "对网页进行截图并返回图片路径。适用于查看页面布局、验证内容展示效果、保存快照。" +
        "通过 CDP 浏览器加载页面并截取完整页面截图。\n\n" +
        "Triggers: 截图 截屏 拍照 快照 看看页面长什么样 screenshot capture",
      inputSchema: {
        type: "object",
        properties: {
          url: { type: "string", description: "要截图的网页 URL" },
        },
        required: ["url"],
      },
    },
    {
      name: "search",
      description:
        "在 DuckDuckGo HTML 上搜索多个关键词，返回合并的 URL 列表（markdown 格式）。" +
        "底层走真实 CDP 浏览器，绕过大多数反爬。\n\n" +
        "Triggers: 搜索 查找 搜一下 多个关键词 search look up",
      inputSchema: {
        type: "object",
        properties: {
          queries: { type: "array", items: { type: "string", minLength: 1 },
            description: "搜索关键词列表（多个并行执行）" },
          limit: { type: "number", minimum: 1, maximum: 20, default: 10,
            description: "每个关键词最多返回几条结果" },
        },
        required: ["queries"],
      },
    },
  ],
}));

server.setRequestHandler(CallToolRequestSchema, async (request) => {
  const { name, arguments: args } = request.params;

  try {
    switch (name) {
      case "download": {
        const p = DownloadSchema.parse(args);
        const result = await kit.download({
          url: p.url, mediaType: p.mediaType, title: p.title, format: p.format,
          extractAudio: p.extractAudio, extractAudioTrack: p.extractAudioTrack,
          transcribe: p.transcribe,
        });
        if (!result.ok) {
          return { content: [{ type: "text", text: `下载失败: ${result.error}` }], isError: true };
        }
        const lines = [`已下载 ${result.files.length} 个文件 (${result.method})`];
        for (const f of result.files) lines.push(`  [${f.type}] ${maskPath(f.path)}`);
        if (result.warning) lines.push(`警告: ${result.warning}`);
        if (result.text) { lines.push(""); lines.push("--- 内容 ---"); lines.push(result.text); }
        lines.push(`耗时: ${result.durationMs}ms`);
        return { content: [{ type: "text", text: lines.join("\n") }] };
      }

      case "read": {
        const maxChars = 5000;
        const p = ReadSchema.parse(args?.engine === "firecrawl" ? { ...args, engine: "http" } : args);
        if (p.archive) {
          if (p.engine === "browser") throw new Error("多页归档使用公开 HTTP，请将 engine 设为 auto 或 http");
          return await archiveMarkdown(p.url, p.archive.limit);
        }
        const { text, title, url, engine, imageUrls } = await readWebPage(p.url, p.engine);
        const header = title ? engine + " · " + title : engine;
        const truncated = text.length > maxChars ? "\n\n...(内容过长已截断)" : "";
        const imageOrder = truncated && imageUrls?.length
          ? "\n\n文章图片（原文顺序）\n" + imageUrls.map((image, index) => `${index + 1}. ${image}`).join("\n") : "";
        const body = ["📄 " + url, header, "", text.slice(0, maxChars) + truncated + imageOrder].join("\n");
        return { content: [{ type: "text", text: body }], ...(imageUrls?.length ? { structuredContent: { imageUrls } } : {}) };
      }

      case "crawl": {
        const { url, limit } = CrawlSchema.parse(args);
        return await archiveMarkdown(url, limit);
      }

      case "browse": {
        const p = BrowseSchema.parse(args);
        const tabIndex = await pwBrowse(p.url);
        return { content: [{ type: "text", text: `✅ 已在 Chrome 中打开 (tab #${tabIndex}): ${p.url}\n请切换到 Windows Chrome 查看。` }] };
      }

      case "screenshot": {
        const p = ScreenshotSchema.parse(args);
        const filePath = await pwScreenshot(p.url);
        return {
          content: [
            { type: "text", text: `✅ 截图已保存: ${maskPath(filePath)}` },
            { type: "resource", resource: { text: filePath, uri: `file://${filePath}`, mimeType: "image/png" } },
          ],
        };
      }

      case "search": {
        const p = SearchSchema.parse(args);
        const text = await pwSearch(p.queries, p.limit ?? 10);
        return { content: [{ type: "text", text }] };
      }

      default:
        throw new Error(`未知工具: ${name}`);
    }
  } catch (err: unknown) {
    let msg = err instanceof Error ? err.message : String(err);
    const timeoutMatch = msg.match(/Timeout (\d+)ms exceeded/);
    if (timeoutMatch) {
      msg = `操作超时（${timeoutMatch[1]}ms）。可能原因：网络慢 / 目标站点无响应 / 内容加载慢`;
    } else if (msg.length > 400) {
      msg = msg.slice(0, 400) + "... (truncated)";
    }
    return { content: [{ type: "text", text: `错误: ${msg}` }], isError: true };
  }
});

// ── Start ──

async function main() {
  const transport = new StdioServerTransport();
  await server.connect(transport);
}

main().catch((err) => {
  console.error("MCP server fatal:", err);
  process.exit(1);
});
