import { describe, expect, it } from "vitest";
import { extractHtml } from "../src/web-content.js";

const post = "https://x.com/example/status/12345";
const focus = "https://x.com/example/article/12345";
const image = (id: string, url: string, alt = "") =>
  `<a href="/example/article/12345/media/${id}"><img src="${url}" alt="${alt}"></a>`;
const cover = "https://pbs.twimg.com/media/cover?format=jpg&name=medium";
const fourth = "https://pbs.twimg.com/media/fourth.jpg";
const fifth = "https://pbs.twimg.com/media/fifth.jpg";
const images = (text: string) => [...text.matchAll(/!\[[^\]]*\]\((https?:[^)]+)\)/g)].map(match => match[1]);

describe("X long articles", () => {
  it.each([post, focus])("preserves the cover and inline images in the rendered public article at %s", url => {
    const html = `<main><article>
      <img src="https://pbs.twimg.com/profile_images/1/avatar.jpg">
      <div>${image("11", cover, "Article cover image")}<h1>Example article</h1>
        <img src="https://pbs.twimg.com/profile_images/9/inline-avatar.jpg"><p>Introduction.</p><h3>IV – Fourth section</h3><p>Before the first diagram.</p>
        <figure><div>${image("12", fourth)}</div></figure>
        <h3>V – Fifth section</h3><p>Before the second diagram.</p>
        <figure><div>${image("13", fifth)}</div></figure><h3>VI – Closing section</h3>
      </div><footer><img src="https://pbs.twimg.com/profile_images/2/other.jpg"></footer>
    </article><article><h1>Unrelated reply</h1><img src="https://pbs.twimg.com/media/reply.jpg"></article></main>`;
    const result = extractHtml(html, url);
    expect(images(result.text)).toEqual([cover, fourth, fifth]);
    expect(result.imageUrls).toEqual([cover, fourth, fifth]);
    expect(result.text).toMatch(/cover[\s\S]*Fourth section[\s\S]*fourth\.jpg[\s\S]*Fifth section[\s\S]*fifth\.jpg[\s\S]*Closing section/);
    expect(result.text).not.toContain("Unrelated reply");
  });

  it("keeps the cover when the older layout renders it beside the rich text", () => {
    const html = `<article><div data-testid="twitterArticleReadView">
      ${image("11", cover)}<section><h1>Example article</h1>
      <div data-testid="twitterArticleRichTextView"><p>Actual text.</p>${image("12", fourth)}</div></section>
    </div></article>`;
    expect(images(extractHtml(html, post).text)).toEqual([cover, fourth]);
  });

  it("reads the streamed article before discarding hidden layout containers", () => {
    const html = `<head><meta property="og:type" content="article"><title>Example article</title></head>
      <body><main><p>Short public preview.</p><template id="B:0"></template></main>
      <div hidden id="S:0"><div>${image("11", cover)}<h1>Example article</h1>
        <p>Introduction.</p><h3>IV – Fourth section</h3><p>Explanation.</p>${image("12", fourth)}
        <h3>V – Fifth section</h3><p>Further explanation.</p>${image("13", fifth)}
        <div hidden>${image("14", "https://pbs.twimg.com/media/hidden.jpg")}</div>
      </div></div><script>$RC("B:0","S:0")</script></body>`;
    const result = extractHtml(html, post);
    expect(images(result.text)).toEqual([cover, fourth, fifth]);
    expect(result.text).not.toContain("Short public preview");
    expect(extractHtml(html.replace('id="B:0"', 'id="B:1"'), post).imageUrls).toBeUndefined();
  });

  it("continues reading ordinary posts through their text container", () => {
    expect(extractHtml('<main><article><div data-testid="tweetText">Ordinary post.</div></article></main>', post).text).toBe("Ordinary post.");
  });
});
