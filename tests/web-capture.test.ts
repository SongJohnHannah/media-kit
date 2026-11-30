import { once } from "node:events";
import { mkdtemp, readFile, readdir, rm } from "node:fs/promises";
import { createServer, type Server } from "node:http";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { archiveSite, readWebPage } from "../src/web-capture.js";

describe("MediaKit web capture", () => {
  let server: Server;
  let site: string;
  let output: string;
  const visited = new Set<string>();

  beforeAll(async () => {
    server = createServer((request, response) => {
      const url = request.url ?? "/";
      visited.add(url);
      if (url === "/robots.txt") {
        return response.writeHead(200, { "Content-Type": "text/plain" }).end("User-agent: *\nDisallow: /docs/private\n");
      }
      if (url === "/docs/move") return response.writeHead(302, { Location: "/docs/private" }).end();
      const pages: Record<string, string> = {
        "/docs/": "<nav><a href='move'>Other page</a></nav><article><h1>Research</h1><p>The <b>result</b> is in the <a href='child'>appendix</a>.</p></article>",
        "/docs/child": "<article><p>Appendix text.</p><a href='deeper'>Another level</a></article>",
        "/docs/private": "<article>Excluded</article>",
        "/docs/deeper": "<article>Too deep</article>",
      };
      if (!pages[url]) return response.writeHead(404).end();
      response.writeHead(200, { "Content-Type": "text/html; charset=utf-8" }).end(pages[url]);
    });
    await once(server.listen(0, "127.0.0.1"), "listening");
    const address = server.address();
    if (!address || typeof address === "string") throw new Error("Expected an HTTP test port");
    site = "http://127.0.0.1:" + address.port + "/docs/";
    output = await mkdtemp(path.join(tmpdir(), "mediakit-test-"));
  });

  afterEach(() => vi.unstubAllEnvs());
  afterAll(async () => {
    server?.closeAllConnections();
    server?.close();
    if (output) await rm(output, { recursive: true, force: true });
  });

  it("returns readable Markdown and refuses private endpoints by default", async () => {
    vi.stubEnv("MEDIAKIT_ALLOW_PRIVATE", "0");
    await expect(readWebPage(site, "auto")).rejects.toThrow("不允许访问内网");
    expect(visited.has("/docs/")).toBe(false);
    vi.stubEnv("MEDIAKIT_ALLOW_PRIVATE", "1");
    const page = await readWebPage(site, "auto");
    expect(page.engine).toBe("http");
    expect(page.text).toBe("# Research\n\nThe **result** is in the [appendix](" + site + "child).");
  });

  it("archives direct pages and applies robots.txt to redirect targets", async () => {
    vi.stubEnv("MEDIAKIT_ALLOW_PRIVATE", "1");
    const result = await archiveSite(site, 10, output);
    expect(result).toMatchObject({ saved: 2, errors: 0, robotsBlocked: 1 });
    expect(visited.has("/docs/private")).toBe(false);
    expect(visited.has("/docs/deeper")).toBe(false);
    expect(await readdir(result.folder)).toEqual(["001.md", "002.md", "index.json"]);
    const index = JSON.parse(await readFile(path.join(result.folder, "index.json"), "utf8"));
    expect(index.pages.map((entry: { url: string }) => entry.url)).toEqual([site, site + "child"]);
  });
});
