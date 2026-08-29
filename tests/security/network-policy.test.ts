import { describe, it, expect } from "vitest";
import { validateNetworkTarget, validateResolvedHost } from "../../src/network-policy.js";

describe("validateNetworkTarget", () => {
  describe("blocks loopback", () => {
    it.each([
      "http://127.0.0.1/x",
      "http://127.0.0.53:53/x",
      "http://127.255.255.254/x",
    ])("rejects %s", (url) => {
      expect(validateNetworkTarget(url)).toMatch(/内网地址/);
    });

    it.each([
      "http://localhost/x",
      "http://localhost.localdomain/x",
      "http://ip6-localhost/x",
      "http://ip6-loopback/x",
    ])("rejects hostname %s", (url) => {
      expect(validateNetworkTarget(url)).toMatch(/内网地址/);
    });
  });

  describe("blocks private IPv4", () => {
    it.each([
      "http://10.0.0.1/x",
      "http://10.255.255.254/x",
      "http://172.16.0.1/x",
      "http://172.31.255.254/x",
      "http://192.168.1.1/x",
      "http://192.168.255.254/x",
    ])("rejects RFC1918 %s", (url) => {
      expect(validateNetworkTarget(url)).toMatch(/内网地址/);
    });

    it("rejects 169.254.169.254 (cloud metadata)", () => {
      expect(validateNetworkTarget("http://169.254.169.254/latest/meta-data"))
        .toMatch(/内网地址/);
    });

    it("rejects 0.0.0.0", () => {
      expect(validateNetworkTarget("http://0.0.0.0/x")).toMatch(/内网地址/);
    });

    it("rejects CGNAT 100.64.0.0/10", () => {
      expect(validateNetworkTarget("http://100.64.0.1/x")).toMatch(/内网地址/);
      expect(validateNetworkTarget("http://100.127.255.254/x")).toMatch(/内网地址/);
    });

    it("rejects multicast 224.0.0.0/4", () => {
      expect(validateNetworkTarget("http://224.0.0.1/x")).toMatch(/内网地址/);
      expect(validateNetworkTarget("http://239.255.255.255/x")).toMatch(/内网地址/);
    });

    it("rejects reserved 240.0.0.0/4", () => {
      expect(validateNetworkTarget("http://240.0.0.1/x")).toMatch(/内网地址/);
      expect(validateNetworkTarget("http://255.255.255.255/x")).toMatch(/内网地址/);
    });
  });

  describe("blocks 172.16/12 boundaries correctly", () => {
    it("rejects 172.15.255.255 should NOT be blocked (it's public)", () => {
      // 172.15.x is NOT in 172.16/12 — public address space
      expect(validateNetworkTarget("http://172.15.255.255/x")).toBeNull();
    });

    it("rejects 172.32.0.0 (above range, should be public)", () => {
      expect(validateNetworkTarget("http://172.32.0.0/x")).toBeNull();
    });
  });

  describe("blocks private IPv6", () => {
    it.each([
      "http://[::1]/x",
      "http://[fc00::1]/x",
      "http://[fd12:3456:789a::1]/x",
      "http://[fe80::1]/x",
      "http://[fe90::1]/x",
      "http://[feb0::1]/x",
      "http://[ff00::1]/x",
    ])("rejects %s", (url) => {
      expect(validateNetworkTarget(url)).toMatch(/内网地址/);
    });

    it("rejects IPv4-mapped IPv6 ::ffff:127.0.0.1", () => {
      expect(validateNetworkTarget("http://[::ffff:127.0.0.1]/x")).toMatch(/内网地址/);
    });

    it("rejects IPv4-mapped IPv6 ::ffff:10.0.0.1", () => {
      expect(validateNetworkTarget("http://[::ffff:10.0.0.1]/x")).toMatch(/内网地址/);
    });

    it("rejects IPv4-mapped IPv6 ::ffff:169.254.169.254", () => {
      expect(validateNetworkTarget("http://[::ffff:169.254.169.254]/x"))
        .toMatch(/内网地址/);
    });
  });

  describe("blocks dangerous protocols", () => {
    it.each([
      "file:///etc/passwd",
      "file://localhost/etc/passwd",
      "data:text/html,<script>alert(1)</script>",
      "ftp://example.com/x",
      "javascript:alert(1)",
      "blob:http://example.com/abc",
      "chrome://settings",
      "about:blank",
    ])("rejects %s", (url) => {
      expect(validateNetworkTarget(url)).toMatch(/不允许的协议/);
    });
  });

  describe("accepts public URLs", () => {
    it.each([
      "http://example.com/x",
      "https://www.youtube.com/watch?v=abc",
      "https://x.com/user/status/123",
      "https://api.github.com/repos/foo",
      "http://1.1.1.1/x",
      "http://8.8.8.8/x",
      "http://172.15.0.0/x", // boundary just below private range
      "http://172.32.0.0/x", // boundary just above private range
      "http://223.255.255.255/x",
    ])("accepts %s", (url) => {
      expect(validateNetworkTarget(url)).toBeNull();
    });
  });

  describe("rejects malformed URLs", () => {
    it.each([
      "",
      "not a url",
      "http://",
    ])("rejects %s", (url) => {
      expect(validateNetworkTarget(url)).toBeTruthy();
    });
  });
});

describe("validateResolvedHost (DNS-resolved SSRF guard)", () => {
  it("rejects URL whose hostname fails DNS lookup", async () => {
    const r = await validateResolvedHost("https://this-host-should-not-exist-12345.invalid/x");
    expect(r).toMatch(/不允许访问|DNS|失败/);
  });

  it("accepts a public hostname that resolves to a public IP", async () => {
    // example.com → 23.215.0.136/23.192.228.80 (public)
    const r = await validateResolvedHost("https://example.com/");
    expect(r).toBeNull();
  });

  it("rejects a hostname that resolves to loopback (DNS rebinding)", async () => {
    // localhost resolves to 127.0.0.1 / ::1 — should be rejected by IP check
    const r = await validateResolvedHost("http://localhost/x");
    expect(r).toBeTruthy();
  });

  it("rejects URL with literal private IP (no DNS needed)", async () => {
    const r = await validateResolvedHost("http://127.0.0.1/x");
    expect(r).toMatch(/不允许访问/);
  });

  it("rejects non-http(s) protocol", async () => {
    const r = await validateResolvedHost("file:///etc/passwd");
    expect(r).toMatch(/不允许的协议/);
  });
});