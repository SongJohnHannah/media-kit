import { describe, it, expect } from "vitest";
import { toNativeOutputDir } from "../../src/native-path.js";

const IS_WIN = process.platform === "win32";

describe("toNativeOutputDir", () => {
  describe("on Windows", () => {
    const itWin = IS_WIN ? it : it.skip;

    itWin("translates /mnt/<drive>/rest → <Drive>:\\rest", () => {
      expect(toNativeOutputDir("/mnt/d/Download")).toBe("D:\\Download");
    });

    itWin("uppercases the drive letter", () => {
      expect(toNativeOutputDir("/mnt/c/Users/foo")).toBe("C:\\Users\\foo");
      expect(toNativeOutputDir("/mnt/e/work")).toBe("E:\\work");
    });

    itWin("translates /<letter>/rest (Git-Bash form) → <Drive>:\\rest", () => {
      expect(toNativeOutputDir("/c/Users/foo/Downloads")).toBe("C:\\Users\\foo\\Downloads");
    });

    itWin("handles root path /mnt/<drive>/ (trailing slash)", () => {
      expect(toNativeOutputDir("/mnt/d/")).toBe("D:\\");
    });

    itWin("handles bare drive prefix /mnt/<drive>", () => {
      expect(toNativeOutputDir("/mnt/d")).toBe("D:\\");
    });

    itWin("passes through native Windows paths unchanged", () => {
      expect(toNativeOutputDir("C:\\Users\\foo")).toBe("C:\\Users\\foo");
      expect(toNativeOutputDir("D:\\Downloads\\media")).toBe("D:\\Downloads\\media");
    });

    itWin("returns empty string unchanged", () => {
      expect(toNativeOutputDir("")).toBe("");
    });
  });

  describe("on Linux/macOS", () => {
    const itUnix = !IS_WIN ? it : it.skip;

    itUnix("passes /mnt/<drive>/rest through unchanged", () => {
      expect(toNativeOutputDir("/mnt/d/Download")).toBe("/mnt/d/Download");
    });

    itUnix("passes /c/Users/foo through unchanged", () => {
      expect(toNativeOutputDir("/c/Users/foo/Downloads")).toBe("/c/Users/foo/Downloads");
    });

    itUnix("passes absolute Unix paths through unchanged", () => {
      expect(toNativeOutputDir("/home/user/Downloads")).toBe("/home/user/Downloads");
      expect(toNativeOutputDir("/tmp/work")).toBe("/tmp/work");
    });
  });
});