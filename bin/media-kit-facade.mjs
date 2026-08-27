#!/usr/bin/env node
/**
 * media-kit facade CLI — exposes lifecycle functions to other tools.
 *
 * Usage:
 *   media-kit-facade browserCdpUrl
 *   media-kit-facade isBrowserReady
 *   media-kit-facade ensureBrowser
 *
 * Output: JSON value on stdout (e.g. "http://127.0.0.1:9333" or true/false)
 *         Errors on stderr with non-zero exit code.
 */
import { spawn } from "node:child_process";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";

const __dirname = dirname(fileURLToPath(import.meta.url));
const FN = process.argv[2];
const VALID = ["browserCdpUrl", "isBrowserReady", "ensureBrowser"];
if (!VALID.includes(FN)) {
  console.error(`usage: media-kit-facade {${VALID.join("|")}}`);
  process.exit(2);
}

// Reuse the same tsx resolution trick as bin/media-kit-mcp.js so this works
// whether or not npx is on PATH.
const require = createRequire(import.meta.url);
let tsxCli;
try { tsxCli = require.resolve("tsx/cli"); }
catch { tsxCli = require.resolve("tsx/dist/cli.mjs"); }

const source = `
(async () => {
  const m = await import("./src/index.js");
  Promise.resolve(m.${FN}()).then((v) => process.stdout.write(JSON.stringify(v)));
})();
`;

const proc = spawn(process.execPath, [tsxCli, "-e", source], {
  cwd: resolve(__dirname, ".."),
  stdio: ["ignore", "pipe", "inherit"],
});
let buf = "";
proc.stdout.on("data", (d) => { buf += d.toString(); });
proc.on("exit", (code) => {
  if (code !== 0) process.exit(code ?? 1);
  process.stdout.write(buf);
});
