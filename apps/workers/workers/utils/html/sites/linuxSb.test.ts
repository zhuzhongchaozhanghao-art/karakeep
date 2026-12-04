import { describe, expect, test } from "vitest";

import { isValidMetadataValue } from "../htmlMetadata";
import { preprocessHtmlForMetadata } from "../htmlPreprocess";
import { buildMetascraperParser } from "../metascraperParser";
import { extractReadableContent } from "../readableContent";
import { getSiteAdaptersForHtml } from "./index";

const TOPIC_URL = "https://linux.sb/topic/37232";
const BODY_IMAGE = "https://yegs.ye.gs/file/1796281130674_image.png";
const AVATAR = "/app/upload/avatar_upload/03/25110.jpg?v=1792987924019879";
const ARCHIVED_IMAGE = `data:image/png;base64,${"A".repeat(260)}`;

// The public topic only serves the opening post before login. Captured replies
// use the same list entries with data-floor, as used by the site's scripts.
function topicHtml(openingContent: string, replyContent = "") {
  return `<!doctype html><html lang="zh-CN">
    <head>
      <title>域名购买经历 - 烧饼社区</title>
      <meta property="og:image" content="${AVATAR}">
    </head>
    <body>
      <nav><a href="/login">登录</a><img src="${AVATAR}"></nav>
      <h1 class="post-content-title"><a href="/topic/37232">记录域名购买经历</a></h1>
      <ul class="post-list topic-post-list">
        <li class="post-item post-entry" id="post-37232">
          <div class="post-avatar"><img class="avatar-img" src="${AVATAR}"></div>
          <div class="post-body">
            <div class="post-head">
              <a class="post-author" href="/user/25110">西门庆</a>
              <span class="user-uid-badge">UID 25110</span>
            </div>
            <span class="post-time">16分钟前</span>
          </div>
          <div class="post-content">
            <div class="long-content-fold-content">
              <div class="post-readability-content">
                <div class="nb-editor-post-content">
                  <h1>域名是2014年购买,目前用在自己的独立站上</h1>
                  <ul><li>黑五这段时间每天100-200单</li></ul>
                  ${openingContent}
                </div>
              </div>
              <div class="sb-limit-edit-time-note">最后由西门庆编辑</div>
            </div>
            <div class="long-content-fold-actions"><button>展开全文</button></div>
            <footer class="post-signature-content">作者签名</footer>
          </div>
        </li>
        ${replyContent}
      </ul>
      <aside><img src="/app/upload/sidebar_promotions/ad.jpg">推荐节点</aside>
    </body>
  </html>`;
}

const REPLY = `
  <li class="post-item post-entry quote-threads-is-collapsed" id="post-5621" data-floor="1">
    <div class="post-avatar"><img src="${AVATAR}"></div>
    <div class="post-body"><a class="post-author" href="/user/5621">回复者</a></div>
    <div class="post-content">
      <p>已采集的回复，附上 <a href="/topic/37232#post-37232">主楼链接</a>。</p>
      <blockquote><p>引用的段落</p></blockquote>
      <div class="code-copy-wrap"><pre><code class="language-sh">printf test</code></pre><button class="code-copy-button">复制代码</button></div>
      <p><img src="/app/upload/reply.png" alt="回复截图"></p>
    </div>
  </li>`;

async function metadata(html: string, url = TOPIC_URL) {
  const { htmlContent } = preprocessHtmlForMetadata(html);
  const parser = await buildMetascraperParser(
    getSiteAdaptersForHtml(url, htmlContent),
    url,
  );
  return parser({
    url,
    html: htmlContent,
    validateUrl: false,
    validate: isValidMetadataValue,
  });
}

describe("Linux.SB topics", () => {
  test("uses the real topic's visible title and opening-post body image", async () => {
    const html = topicHtml(`<p><img src="${BODY_IMAGE}" alt="image.png"></p>`);
    expect(await metadata(html)).toMatchObject({
      title: "记录域名购买经历",
      image: BODY_IMAGE,
    });
    const result = extractReadableContent(html, TOPIC_URL);
    expect(result.readerViewAssessment.status).toBe("readable");
    const content = result.readableContent?.content;
    expect(content).toContain('data-discourse-op="true"');
    expect(content).toContain(
      "<h2>域名是2014年购买,目前用在自己的独立站上</h2>",
    );
    expect(content).toContain("黑五这段时间每天100-200单");
    expect(content).toContain(`src="${BODY_IMAGE}"`);
    expect(content).not.toMatch(
      /登录|展开全文|最后由|作者签名|推荐节点|avatar_upload|UID 25110/,
    );
  });

  test("keeps a SingleFile image and captured replies with their formatting", async () => {
    const html = topicHtml(
      `<p><img src="${ARCHIVED_IMAGE}" data-src="${BODY_IMAGE}" alt="主楼截图"></p>`,
      REPLY,
    );
    expect((await metadata(html)).image).toBe(ARCHIVED_IMAGE);
    const content = extractReadableContent(html, TOPIC_URL).readableContent
      ?.content;
    expect(content).toContain(`src="${ARCHIVED_IMAGE}"`);
    expect(content).toContain('data-discourse-post="2"');
    expect(content).toContain("回复 (1)");
    expect(content).toContain("<blockquote><p>引用的段落</p></blockquote>");
    expect(content).toContain(
      '<pre><code class="language-sh">printf test</code></pre>',
    );
    expect(content).toContain('href="https://linux.sb/topic/37232#post-37232"');
    expect(content).toContain('src="https://linux.sb/app/upload/reply.png"');
    expect(content).not.toMatch(/复制代码|avatar_upload/);
  });

  test("has no cover when the opening post only has decorative images", async () => {
    const html = topicHtml(
      `<p><img src="${AVATAR}"><img class="avatar-img" src="${ARCHIVED_IMAGE}">
        <img class="gacha-title-badge" src="/large-badge.png">
        <img src="/small-icon.png" width="20" height="20">
        <img src="/drawing.svg"><img src="/spacer.png"></p>
        <blockquote><img src="/quoted-image.png"></blockquote>`,
      REPLY,
    );
    expect((await metadata(html)).image ?? null).toBeNull();
  });

  test("never takes a cover from a reply-only capture", async () => {
    const html = `<ul class="topic-post-list">${REPLY}</ul>`;
    expect((await metadata(html)).image ?? null).toBeNull();
    const content = extractReadableContent(html, TOPIC_URL).readableContent
      ?.content;
    expect(content).toContain("回复 (1)");
    expect(content).not.toContain("data-discourse-op");
  });
});
