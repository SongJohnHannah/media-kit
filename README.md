# MediaKit

MediaKit 1.5.3 provides media downloads and local web capture through MCP, with a Node.js library for media downloads and Chrome control.

支持使用 yt-dlp 和 Chrome 下载媒体，通过 MCP 读取网页正文、归档 Markdown、搜索和截图。

## Features

- **1800+ platforms** via yt-dlp (YouTube, Twitter/X, Instagram, TikTok, etc.)
- **Chinese platforms** via CDP browser (Douyin, Xiaohongshu, Bilibili, etc.)
- **DuckDuckGo search** — parallel multi-keyword query, markdown output, uddg-decoded URLs
- **Web extraction** — extract HTML as Markdown and archive linked pages locally
- **Audio extraction** from video via ffmpeg
- **Whisper transcription** via local GPU
- **MCP server** — exposes tools to Claude Code

## MCP Server

| Tool | Purpose | When to use |
|------|---------|-------------|
| `download` | Download video, audio and images | Save media, extract audio or get a transcript |
| `read` | Read a page or archive public pages as Markdown | Default tool for reading, summarizing, and archiving links |
| `crawl` | Archive the entry page and its direct links as Markdown | Call the crawler directly |
| `browse` | Open URL in Chrome browser | When you need to see/interact with a page manually; returns the 1-based tab number |
| `screenshot` | Capture webpage screenshot | To preview page layout or save a snapshot |
| `search` | Search multiple keywords on DuckDuckGo | When you need to find URLs by keyword |

`browse`, `screenshot`, `search` and the browser mode of `read` use Playwright with the configured Chrome CDP endpoint (default `http://127.0.0.1:9333`). `download` uses yt-dlp and CDP.

### Local reading and archiving

The built-in HTTP reader and Chrome share the same content extraction and Markdown conversion.

- For a single page, `read` accepts a `url` and returns up to 5,000 characters. The default `auto` engine tries HTTP, then Chrome when JavaScript rendering or a browser session is needed. Set `engine` to `browser` to use your signed-in Chrome session, or `http` for direct reading. Recognized access pages are returned as errors.
- For X articles, `read` preserves the cover and inline image order and exposes the ordered URLs in `structuredContent.imageUrls`. If the text is truncated, the response also lists all article images in that order.
- To archive an entry page and its direct links, ask your MCP client to archive the URL. It can use the same `read` tool and pass `archive: {}` for the default limit of 10 pages, or `archive: { limit: 5 }` to save up to five pages. The `crawl` tool remains available with its existing `url` and `limit` arguments.
- Archives use public HTTP, follow links within the starting directory, and respect `robots.txt`. MediaKit saves full Markdown files and an `index.json` with source URLs and errors under `MEDIAKIT_OUTPUT_DIR`. Supported page formats are HTML, Markdown, and plain text. The page limit is 30.

In 1.5.1, a client can use the same `read` tool for both requests. A plain URL reads one page.

```json
{"url":"https://example.org/docs/"}
```

Pass `archive` when you want MediaKit to save multiple pages as Markdown.

```json
{"url":"https://example.org/docs/","archive":{"limit":5}}
```

## Quick Start

### 1. Install

```bash
git clone https://github.com/SongJohnHannah/media-kit.git
cd media-kit
npm ci
npm run build
```

### 2. Configure MCP (for Claude Code)

To register the server for your Claude Code account, replace the example path with the absolute path to your checkout. [Claude Code MCP documentation](https://code.claude.com/docs/en/mcp)

```sh
claude mcp add --transport stdio --scope user media-kit -- node "/absolute/path/to/media-kit/bin/media-kit-mcp.js"
```

For a project configuration, use the same absolute path in the project’s `.mcp.json`.

```json
{
  "mcpServers": {
    "media-kit": {
      "command": "node",
      "args": ["/absolute/path/to/media-kit/bin/media-kit-mcp.js"]
    }
  }
}
```

### 3. Use in Claude

```
用 MediaKit 读取这条 X 帖子，把正文转成 Markdown。

用 MediaKit 将这个文档入口页和它直接链接的页面归档，最多保存 10 页。
```

## Update an existing installation

Run these commands from the MediaKit checkout.

```sh
git pull --ff-only
npm ci
npm run build
```

Reconnect the MCP client to load the rebuilt server. If your setup uses the global `media-kit-mcp` command, run `npm link` from the checkout you want it to use. Applications that install MediaKit from a local path can reinstall from that checkout. Applications that vendor its source need to regenerate their bundled copy.

## Library Usage

```ts
import { MediaKit } from "@songf/media-kit";

const kit = new MediaKit({
  browserBaseUrl: "http://127.0.0.1:9333",
});

// Download video + transcribe
const result = await kit.download({
  url: "https://v.douyin.com/xxx/",
  transcribe: true,
});
if (result.ok) {
  console.log("Files:", result.files);
  console.log("Transcript:", result.text);
}

// Read webpage text
const page = await kit.download({
  url: "https://x.com/user/status/xxx",
  mediaType: "text",
});
if (page.ok) console.log(page.text);
```

## Config

### Constructor options

| Option | Default | Description |
|--------|---------|-------------|
| `browserBaseUrl` | `http://127.0.0.1:9333` | Chrome CDP address |
| `proxyUrl` | `""` | HTTP proxy URL |
| `outputDir` | `/mnt/d/Download/original_video` | Default download directory (only used when imported directly as a library; MCP server mode uses `MEDIAKIT_OUTPUT_DIR`) |
| `chromeExecutablePath` | auto-detected | Chrome/Edge/Brave binary |
| `chromeExtraArgs` | `[]` | Extra Chrome flags |
| `chromeUserDataDir` | `~/.media-kit/browser/user-data` | Chrome profile directory |

### Environment variables (MCP server)

| Variable | Default | Description |
|----------|---------|-------------|
| `MEDIAKIT_BROWSER_URL` | `http://127.0.0.1:9333` | CDP URL |
| `MEDIAKIT_PROXY_URL` | none | HTTP proxy |
| `MEDIAKIT_OUTPUT_DIR` | `/mnt/d/Download` | Download directory |
| `MEDIAKIT_CHROME_USER_DATA_DIR` | `~/.media-kit/browser/user-data` | Chrome profile directory for the shared session |
| `CHROME_PATH` | auto-detect | Chrome executable path |

### download() options

| Option | Default | Description |
|--------|---------|-------------|
| `url` | required | URL to download |
| `mediaType` | `"auto"` | `"video"` / `"audio"` / `"image"` / `"text"` |
| `title` | auto | Title for file naming |
| `format` | auto | Video format: `"best"`, `"mp4"`, `"720p"` |
| `extractAudio` | `false` | Extract audio only (mp3) |
| `extractAudioTrack` | `false` | Also extract mp3 from video |
| `transcribe` | `false` | Transcribe audio via Whisper |

## Browser Management

- **Preference**: Windows Chrome (for WSL2 login sessions) → Linux Chrome (headless)
- A running Chrome instance can be reused across tool calls.

Supported browsers: Chrome, Chromium, Edge, Brave (auto-detected).

## Safety

- Blocks `file://` / `data://` / `ftp://` protocols
- Blocks private IP ranges (SSRF protection)
- Blocks localhost access
- Only public HTTP/HTTPS URLs allowed
- Local file paths masked in output

## Requirements

- Node.js 22+
- `yt-dlp` binary (for video downloads)
- `ffmpeg` / `ffprobe` binary (for audio extraction)
- Chrome / Edge / Chromium / Brave (for CDP browser mode)
- (Optional) Whisper for `transcribe`

## Development

```bash
npm test
```

## For Other Skills

`media-kit` is also a Chrome lifecycle manager. Other skills / scripts can drive
the same Chrome instance (with its logged-in sessions) without re-implementing
launch/connect logic.

```ts
import {
  browserCdpUrl,
  isBrowserReady,
  ensureBrowser,
  openBrowser,
} from "@songf/media-kit";

// Inspect / ensure the shared Chrome
const url = browserCdpUrl();                       // "http://127.0.0.1:9333"
if (!(await isBrowserReady())) {
  await ensureBrowser();                            // launches Chrome if missing
}

// Open a URL. Same hostname reuses an existing tab; otherwise opens a new one.
// Returns the 1-based tab number (its position in Chrome's tab bar, left→right).
// Example: tab #1 = leftmost tab, tab #5 = 5th from left.
const tab = await openBrowser("https://example.com");
console.log(`Opened in tab #${tab}`);    // e.g. "Opened in tab #3"
```

Underlying primitives are also re-exported for finer control:

```ts
import { cdpOpenTab, cdpCloseTab, cdpFetch, cdpGetCookies, cdpEvaluate } from "@songf/media-kit";
```

## License

MIT
