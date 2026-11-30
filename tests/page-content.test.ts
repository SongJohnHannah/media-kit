import { describe, expect, it } from "vitest";
import { pageContentProblem } from "../src/page-content.js";

describe("page content checks", () => {
  it("rejects the HTTP 200 placeholder Firecrawl received for a Xiaohongshu note", () => {
    expect(pageContentProblem("小红书 - 你访问的页面不见了", "更多\n关于我们\n法律声明"))
      .toBe("小红书 - 你访问的页面不见了");
  });

  it("rejects the browser's restricted note response", () => {
    const shell = '安全限制 [ "当前笔记暂时无法浏览", "当前网络存在风险，请切换可靠网络后重试" ]';
    expect(pageContentProblem("小红书", shell)).toBe("当前笔记暂时无法浏览");
  });

  it("keeps public posts that contain a nearby sign-in link", () => {
    const post = "## Post\n[Log in](https://x.com/i/flow/login)\nHello, world.";
    expect(pageContentProblem("A public post / X", post)).toBeUndefined();
  });

  it("keeps short text and articles that mention an access message", () => {
    expect(pageContentProblem("A short post", "Hi!")).toBeUndefined();
    expect(pageContentProblem("排查笔记访问问题", "如果看到“当前笔记暂时无法浏览”，请联系作者。"))
      .toBeUndefined();
    expect(pageContentProblem("Untitled", " \n ")).toBe("没有提取到正文");
  });
});
