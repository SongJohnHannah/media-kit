import { describe, it, expect } from "vitest";
import { safeFilename, safeJoinPath } from "../../src/safe-path.js";

describe("safeFilename", () => {
  it("passes through plain ASCII", () => {
    expect(safeFilename("hello world.mp4")).toBe("hello world.mp4");
  });

  it("strips path separators", () => {
    expect(safeFilename("foo/bar")).toBe("foo_bar");
    expect(safeFilename("foo\\bar")).toBe("foo_bar");
    expect(safeFilename("a/b\\c/d")).toBe("a_b_c_d");
  });

  it("strips Windows-forbidden chars", () => {
    expect(safeFilename('a<b>c:d"e/f\\g|h?i*j')).toBe("a_b_c_d_e_f_g_h_i_j");
  });

  it("strips control chars", () => {
    expect(safeFilename("foo\x00\x01\x1fbar")).toBe("foobar");
  });

  it("blocks .. traversal", () => {
    expect(safeFilename("..")).toBe("untitled");
    // Leading traversal + separators all collapsed to nothing meaningful.
    expect(safeFilename("../etc/passwd")).toBe("etc_passwd");
    expect(safeFilename("foo/../bar")).toBe("foo_bar");
    expect(safeFilename(".../etc")).toBe("etc");
  });

  it("blocks absolute paths", () => {
    expect(safeFilename("/etc/passwd")).toBe("etc_passwd");
    expect(safeFilename("\\Windows\\System32")).toBe("Windows_System32");
    expect(safeFilename("C:\\Users\\foo")).toBe("C_Users_foo");
  });

  it("rejects Windows reserved device names", () => {
    expect(safeFilename("CON")).toBe("_CON");
    expect(safeFilename("nul")).toBe("_nul");
    expect(safeFilename("COM1.txt")).toBe("_COM1.txt");
    expect(safeFilename("lpt9.log")).toBe("_lpt9.log");
  });

  it("truncates to maxLen", () => {
    const long = "a".repeat(200);
    expect(safeFilename(long, 50).length).toBeLessThanOrEqual(50);
  });

  it("returns 'untitled' for empty / all-stripped inputs", () => {
    expect(safeFilename("")).toBe("untitled");
    expect(safeFilename("///")).toBe("untitled");
    expect(safeFilename("...")).toBe("untitled");
  });

  it("collapses underscores", () => {
    expect(safeFilename("a___b")).toBe("a_b");
    // Spaces are not collapsed (legitimate in filenames)
    expect(safeFilename("a   b")).toBe("a   b");
  });

  it("strips leading/trailing dots and underscores", () => {
    expect(safeFilename(".foo.")).toBe("foo");
    expect(safeFilename("__foo__")).toBe("foo");
  });
});

describe("safeJoinPath", () => {
  it("joins normally for safe names", () => {
    expect(safeJoinPath("/tmp", "video.mp4")).toBe(path.resolve("/tmp", "video.mp4"));
  });

  it("neutralizes .. traversal (result stays inside baseDir)", () => {
    // safeFilename() collapses "..", so the joined path cannot escape.
    const r = safeJoinPath("/tmp", "../etc/passwd");
    expect(r).not.toBeNull();
    expect(r!.startsWith(path.resolve("/tmp"))).toBe(true);
    expect(r!.includes("..")).toBe(false);
  });

  it("neutralizes ../../../ chain", () => {
    const r = safeJoinPath("/tmp", "subdir/../../../etc/passwd");
    expect(r).not.toBeNull();
    expect(r!.startsWith(path.resolve("/tmp"))).toBe(true);
  });

  it("neutralizes absolute paths", () => {
    const r = safeJoinPath("/tmp", "/etc/passwd");
    expect(r).not.toBeNull();
    expect(r!.startsWith(path.resolve("/tmp"))).toBe(true);
  });
});

// Need path for the safeJoinPath tests
import path from "node:path";