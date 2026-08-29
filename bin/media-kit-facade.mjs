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
import { browserCdpUrl, isBrowserReady, ensureBrowser } from "../dist/index.js";

const FN = process.argv[2];
const VALID = { browserCdpUrl, isBrowserReady, ensureBrowser };
if (!Object.prototype.hasOwnProperty.call(VALID, FN)) {
  console.error(`usage: media-kit-facade {${Object.keys(VALID).join("|")}}`);
  process.exit(2);
}

try {
  const value = await VALID[FN]();
  process.stdout.write(JSON.stringify(value));
} catch (err) {
  console.error(err?.message ?? String(err));
  process.exit(1);
}