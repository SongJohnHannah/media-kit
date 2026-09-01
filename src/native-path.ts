/**
 * Output-directory path translation for cross-platform paths.
 *
 * On Windows, a path like "/mnt/d/Download" must be translated to
 * "D:\\Download" — otherwise `fs.mkdir` / `fs.writeFile` create a
 * literal `D:\mnt\d\Download` tree (the `mnt` and `d` segments become
 * real directory names instead of being recognized as the WSL/Git-Bash
 * mount-prefix).
 *
 * This affects default output paths that the media-kit MCP server used
 * to hardcode as `/mnt/d/Download`. On Windows native Node, that path
 * is not special — Node treats `/mnt/d/` as four path segments and
 * creates them verbatim under the current drive.
 *
 * On Linux/macOS the `/mnt/<drive>/...` form is a normal absolute path
 * and is returned unchanged.
 */

const WIN32 = process.platform === "win32";

/** Mount-prefix pattern: `/mnt/<letter>/rest...` (Git-Bash / WSL style). */
const MNT_PREFIX_RE = /^\/mnt\/([a-zA-Z])(\/.*)?$/;

/**
 * Translate an output-dir path to a native OS path.
 *
 * - Windows + `/mnt/d/Download` → `D:\Download`
 * - Windows + `C:\foo` → unchanged
 * - Windows + `/c/Users/foo/Downloads` → `C:\Users\foo\Downloads`
 * - Linux/macOS → unchanged
 */
export function toNativeOutputDir(p: string): string {
  if (!WIN32 || !p) return p;

  // /mnt/<letter>/rest → <Letter>:\rest
  const mnt = p.match(MNT_PREFIX_RE);
  if (mnt) {
    const drive = mnt[1].toUpperCase();
    const rest = (mnt[2] || "\\").replace(/\//g, "\\");
    return `${drive}:${rest}`;
  }

  // /c/Users/foo/rest → C:\Users\foo\rest
  const m = p.match(/^\/([a-zA-Z])(\/.*)?$/);
  if (m) {
    const drive = m[1].toUpperCase();
    const rest = (m[2] || "\\").replace(/\//g, "\\");
    return `${drive}:${rest}`;
  }

  // Already native Windows path (e.g. "C:\foo", "\\?\D:\foo")
  return p;
}