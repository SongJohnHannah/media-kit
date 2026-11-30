const accessTitle = /^(?:(?:小红书\s*[-–—]\s*)?(?:你访问的页面不见了|安全限制)|just a moment[. …]*|access denied|attention required!\s*\|\s*cloudflare|verify (?:that )?you are human|log in to x)$/i;
const accessLine = /^(?:你访问的页面不见了[。！]?|当前笔记暂时无法浏览[。！]?|该笔记暂时无法浏览[。！]?|当前网络存在风险[，,].*|请完成安全验证[。！]?|these posts are protected[.!]?|log in to see (?:this post|these posts)[.!]?|something went wrong[.!]?\s*(?:try again[.!]?)?)$/i;

export function pageContentProblem(title: string, body: string): string | undefined {
  if (accessTitle.test(title.trim())) return title.trim();
  if (!body.trim()) return "没有提取到正文";

  const lines = body.trim().slice(0, 600).split(/\r?\n/);
  for (const line of lines) {
    const text = line.replace(/^[#>*\s]+/, "").trim();
    if (accessLine.test(text)) return text;
  }
  if (/安全限制[\s\S]{0,200}当前笔记暂时无法浏览/.test(body.slice(0, 600))) {
    return "当前笔记暂时无法浏览";
  }
}
