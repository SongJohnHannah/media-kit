# MediaKit

Standalone media download toolkit + MCP server for Claude Code.

CDP 浏览器 + yt-dlp 双引擎，支持 1800+ 平台视频/音频/图片/文字下载。通过 MCP 协议暴露给 Claude Code，作为 web_fetch 被拦截时的兜底方案。

## Features

- **1800+ platforms** via yt-dlp (YouTube, Twitter/X, Instagram, TikTok, etc.)
- **Chinese platforms** via CDP browser (Douyin, Xiaohongshu, Bilibili, etc.)
- **Anti-blocking** — CDP real browser bypasses most anti-scraping measures
- **DuckDuckGo search** — parallel multi-keyword query, markdown output, uddg-decoded URLs
- **Web extraction** — extract HTML as Markdown and archive linked pages locally
- **Audio extraction** from video via ffmpeg
- **Whisper transcription** via local GPU
- **Video frame analysis** via Ollama/Gemma 4 vision model
- **MCP server** — exposes tools to Claude Code

## MCP Server

| Tool | Purpose | When to use |
|------|---------|-------------|
| `download` | Download videos/audio/images | Last resort — use when web_fetch gets blocked |
| `read` | Read a page directly or through Chrome | Public pages and pages visible in your Chrome session |
| `crawl` | Archive the entry page and its direct links as Markdown | Save public articles or documentation for local search |
| `browse` | Open URL in Chrome browser | When you need to see/interact with a page manually; returns the 1-based tab number |
| `screenshot` | Capture webpage screenshot | To preview page layout or save a snapshot |
| `search` | Search multiple keywords on DuckDuckGo | When you need to find URLs by keyword |

`browse`, `screenshot`, `search` and the browser mode of `read` use Playwright with the configured Chrome CDP endpoint (default `http://127.0.0.1:9333`). `download` uses yt-dlp and CDP.

### Local reading and archiving

- `read` takes a `url` and returns up to 5,000 characters of Markdown. It tries HTTP first and uses Chrome when the page needs rendering or a session. Set `engine` to `browser` for your Chrome session, or `http` for direct reading.
- `crawl` takes a `url` and optional `limit` (10 by default, up to 30). It uses HTTP to follow direct links within the starting path, respects robots.txt, and saves full Markdown files and `index.json` under `MEDIAKIT_OUTPUT_DIR`. It supports HTML, Markdown and plain text.

## Quick Start

### 1. Install

```bash
cd ~/www/mediaKit
npm install
npm run build        # build dist/
npm link             # register media-kit-mcp command globally
```

### 2. Configure MCP (for Claude Code)

In `~/.claude/settings.local.json`:

```json
{
  "mcpServers": {
    "media-kit": {
      "command": "media-kit-mcp"
    }
  }
}
```

### 3. Use in Claude

```
你: 这个 X 帖子被拦截了，用 read 工具看看
→ Claude 自动调 mediaKit read 通过 CDP 浏览器读取

你: 下载这个抖音视频
→ Claude 自动调 mediaKit download
```

## Library Usage

```ts
import { MediaKit } from "media-kit";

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
const text = await kit.download({
  url: "https://x.com/user/status/xxx",
  mediaType: "text",
});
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
| `analyze` | `false` | Analyze video frames via Ollama vision model |

## Browser Management

- **Preference**: Windows Chrome (for WSL2 login sessions) → Linux Chrome (headless)
- **Cold start**: ~15s (retry×3 → launch Chrome → ready)
- **Reuse**: ~8ms (CDP check only, no polling)
- **Lifetime**: Chrome stays running until manually killed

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
- (Optional) Ollama with vision model for `analyze`
- (Optional) Whisper for `transcribe`

## Development

```bash
npm test    # 15 unit tests (parser + markdown formatter)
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
} from "media-kit";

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
import { cdpOpenTab, cdpCloseTab, cdpFetch, cdpGetCookies, cdpEvaluate } from "media-kit";
```

## License

MIT
