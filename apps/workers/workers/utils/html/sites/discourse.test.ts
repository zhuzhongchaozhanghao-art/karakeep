import { describe, expect, test } from "vitest";

import { isValidMetadataValue, normalizeMetadata } from "../htmlMetadata";
import { preprocessHtmlForMetadata } from "../htmlPreprocess";
import { buildMetascraperParser } from "../metascraperParser";
import { extractReadableContent } from "../readableContent";
import { getSiteAdaptersForHtml } from "./index";
import { cleanDiscourseTitle } from "./discourse";

// Large enough (> 200 chars) to be treated as a real SingleFile inlined PNG
// rather than a 1x1 lazy-load placeholder.
const REAL_INLINED_PNG = `data:image/png;base64,${"A".repeat(260)}`;
const TINY_PLACEHOLDER_GIF =
  "data:image/gif;base64,R0lGODlhAQABAAAAACwAAAAAAQABAAA=";

function buildLinuxDoSingleFileHtml(): string {
  return `<!doctype html>
<html lang="zh-CN">
<head>
  <meta charset="utf-8">
  <title>Linux Do 自托管反向代理实战指南 - 开发调优 - LINUX DO</title>
  <meta name="generator" content="Discourse 3.4.0.beta3-dev">
  <meta property="og:site_name" content="LINUX DO">
  <meta property="og:type" content="article">
  <meta property="og:title" content="Linux Do 自托管反向代理实战指南 - 开发调优 - LINUX DO">
  <meta property="og:image" content="https://linux.do/uploads/default/original/1X/site-logo.png">
  <meta property="og:description" content="分享一套稳定的 Nginx 与 Caddy 反向代理配置方案。">
  <link rel="icon" href="https://linux.do/uploads/default/original/1X/site-logo.png">
</head>
<body class="docked">
  <a id="skip-link" class="skip-link" href="#main-container">跳至主要内容</a>

  <div class="d-header-wrap">
    <header class="d-header">
      <img id="site-logo" src="https://linux.do/uploads/default/original/1X/site-logo.png" alt="LINUX DO">
      <nav>
        <button>搜索</button>
        <button>登录</button>
        <button>注册</button>
      </nav>
    </header>
  </div>

  <div class="sidebar-wrapper">
    <aside class="d-sidebar">
      <button>最新</button>
      <button>热门</button>
      <a href="/c/develop/4">开发调优</a>
    </aside>
  </div>

  <main id="main-outlet">
    <div class="signup-cta">
      <h3>欢迎来到 LINUX DO</h3>
      <button>立即加入</button>
    </div>

    <div id="topic-title" data-topic-id="3271436">
      <h1>
        <a class="fancy-title" href="/t/topic/3271436">Linux Do 自托管反向代理实战指南</a>
      </h1>
      <div class="topic-category">
        <span class="badge-category__name">开发调优</span>
        <div class="discourse-tags">
          <a class="discourse-tag" href="/tag/nginx">nginx</a>
          <a class="discourse-tag" href="/tag/docker">docker</a>
        </div>
      </div>
    </div>

    <div class="topic-timeline">
      <div class="timeline-scrollarea">1 / 3</div>
      <button>跳到底部</button>
    </div>

    <div class="post-stream">
      <div class="topic-post">
        <article id="post_1" data-post-id="10001" data-post-number="1" class="boxed onscreen-post">
          <div class="topic-avatar">
            <img class="avatar" src="https://linux.do/user_avatar/linux.do/op_author/96/1_2.png" width="48" height="48" alt="op_author">
          </div>
          <div class="topic-body">
            <div class="topic-meta-data">
              <div class="names">
                <span class="first username"><a href="/u/op_author" data-user-card="op_author">op_author</a></span>
              </div>
              <div class="post-infos">
                <div class="post-info post-date">
                  <a class="post-date" href="/t/topic/3271436/1">
                    <span class="relative-date" data-time="1740825600000" title="2025年3月1日 10:40">2天前</span>
                  </a>
                </div>
              </div>
            </div>

            <div class="cooked">
              <p>最近把家里的自托管服务统一迁移到了反向代理后面，记录一下踩坑过程 <img src="/images/emoji/twemoji/rocket.png" title=":rocket:" class="emoji" alt=":rocket:" width="20" height="20">。</p>

              <h2><a name="architecture" class="anchor" href="#architecture"></a>架构图</h2>

              <div class="lightbox-wrapper">
                <a class="lightbox" href="/uploads/default/original/4X/a/b/c/arch-full.png" title="架构示意图">
                  <img src="${REAL_INLINED_PNG}" alt="架构示意图" width="690" height="388" srcset="/uploads/default/optimized/4X/a/b/c/arch_2_690x388.png 1x, /uploads/default/original/4X/a/b/c/arch-full.png 2x">
                  <div class="meta">
                    <svg class="fa d-icon d-icon-far-image svg-icon"><use href="#far-image"></use></svg>
                    <span class="filename">arch-full.png</span>
                    <span class="informations">1920×1080 245 KB</span>
                    <svg class="fa d-icon d-icon-discourse-expand svg-icon"><use href="#discourse-expand"></use></svg>
                  </div>
                </a>
              </div>

              <p>另外放一张懒加载的拓扑图和相对路径图片：</p>
              <p><img src="${TINY_PLACEHOLDER_GIF}" data-orig-src="/uploads/default/original/4X/lazy-topology.webp" alt="拓扑图"></p>

              <aside class="quote no-group" data-username="docs_ref" data-post="1">
                <div class="title">
                  <div class="quote-controls"><button>展开</button></div>
                  <img class="avatar" src="/user_avatar/linux.do/docs_ref/48/2_2.png" width="24" height="24" alt="">
                  docs_ref:
                </div>
                <blockquote>
                  <p>务必开启 HTTP/2 与合理的上游 keepalive 连接池。</p>
                </blockquote>
              </aside>

              <aside class="onebox allowlistedgeneric" data-onebox-src="https://caddyserver.com/docs/">
                <header class="source">
                  <img src="https://caddyserver.com/favicon.ico" class="site-icon" width="16" height="16">
                  <a href="https://caddyserver.com/docs/" target="_blank" rel="noopener">caddyserver.com</a>
                </header>
                <article class="onebox-body">
                  <h3><a href="https://caddyserver.com/docs/">Caddy Official Documentation</a></h3>
                  <p>Caddy 2 is a powerful, enterprise-ready, open source web server with automatic HTTPS.</p>
                </article>
                <div class="onebox-metadata"></div>
                <div style="clear: both"></div>
              </aside>

              <div class="codeblock-button-wrapper">
                <div class="codeblock-buttons">
                  <button class="btn copy-cmd">复制代码</button>
                </div>
                <pre><code class="lang-nginx">upstream app_backend {
  server 127.0.0.1:3000;
  keepalive 32;
}</code></pre>
              </div>

              <details>
                <summary>查看完整 docker-compose.yml</summary>
                <p>这里包含完整的容器网络与健康检查配置细节。</p>
              </details>

              <div class="fullscreen-table-wrapper">
                <div class="fullscreen-table-wrapper__buttons">
                  <button class="open-popup-link">全屏查看</button>
                </div>
                <div class="md-table">
                  <table>
                    <thead><tr><th>组件</th><th>内存占用</th></tr></thead>
                    <tbody><tr><td>Nginx</td><td>18 MB</td></tr><tr><td>Caddy</td><td>34 MB</td></tr></tbody>
                  </table>
                </div>
              </div>
            </div>

            <div class="topic-map">
              <h4>主题统计</h4>
              <span>浏览 1.2k</span>
              <span>点赞 88</span>
            </div>

            <section class="post-menu-area">
              <nav class="post-controls">
                <div class="discourse-reactions">
                  <button>点赞 88</button>
                </div>
                <button>回复</button>
                <button>书签</button>
              </nav>
            </section>
          </div>
        </article>
      </div>

      <div class="topic-post small-action">
        <div class="small-action-desc">op_author 将此主题设为置顶</div>
      </div>

      <div class="topic-post">
        <article id="post_2" data-post-id="10002" data-post-number="2" class="boxed onscreen-post">
          <div class="topic-avatar">
            <img class="avatar" src="/user_avatar/linux.do/helper_dev/96/3_2.png" width="48" height="48" alt="helper_dev">
          </div>
          <div class="topic-body">
            <div class="topic-meta-data">
              <div class="names">
                <span class="first username"><a href="/u/helper_dev" data-user-card="helper_dev">helper_dev</a></span>
              </div>
              <div class="post-infos">
                <div class="post-info post-date">
                  <a class="post-date" href="/t/topic/3271436/2">
                    <span class="relative-date" data-time="1740832800000" title="2025年3月1日 12:40">1天前</span>
                  </a>
                </div>
              </div>
            </div>
            <div class="cooked">
              <p>感谢 <a class="mention" href="/u/op_author">@op_author</a> 分享！补充一点：如果前面套了 CDN，记得配置 <code>real_ip_header</code>。</p>
            </div>
            <section class="post-menu-area">
              <nav class="post-controls"><button>点赞 12</button></nav>
            </section>
          </div>
        </article>
      </div>

      <div class="topic-post">
        <article id="post_3" data-post-id="10003" data-post-number="3" class="boxed onscreen-post">
          <div class="topic-body">
            <div class="topic-meta-data">
              <div class="names">
                <span class="first username"><a href="/u/op_author" data-user-card="op_author">op_author</a></span>
              </div>
              <div class="post-infos">
                <div class="post-info post-date">
                  <a class="post-date" href="/t/topic/3271436/3">
                    <span class="relative-date" data-time="1740836400000" title="2025年3月1日 13:40">20小时前</span>
                  </a>
                </div>
              </div>
            </div>
            <div class="cooked">
              <p>好建议，已经在主楼对应的配置里加上了 <img src="/images/emoji/twemoji/thumbsup.png" class="emoji" alt=":+1:" width="20" height="20"></p>
            </div>
          </div>
        </article>
      </div>
    </div>

    <div id="topic-footer-buttons" class="topic-footer-main-buttons">
      <button>回复主题</button>
      <button>分享</button>
    </div>

    <div class="more-topics__container">
      <div class="suggested-topics">
        <h3>推荐主题</h3>
        <a href="/t/topic/999999">无关推荐帖子一</a>
        <a href="/t/topic/888888">无关推荐帖子二</a>
      </div>
    </div>
  </main>
</body>
</html>`;
}

describe("Discourse / linux.do site adapter", () => {
  test("extracts OP, replies, rich Discourse elements, and strips noise from SingleFile linux.do capture", () => {
    const url = "https://linux.do/t/topic/3271436";
    const result = extractReadableContent(buildLinuxDoSingleFileHtml(), url);

    expect(result.readableContent).not.toBeNull();
    const html = result.readableContent!.content;

    // Semantic thread & post structure survives DOMPurify.
    expect(html).toContain('data-discourse-thread="true"');
    expect(html).toContain('data-discourse-post="1"');
    expect(html).toContain('data-discourse-op="true"');
    expect(html).toContain('data-discourse-replies="true"');
    expect(html).toContain('data-discourse-post="2"');
    expect(html).toContain('data-discourse-post="3"');

    // Taxonomy & post headers (badges, authors, timestamps).
    expect(html).toContain("开发调优");
    expect(html).toContain("#nginx");
    expect(html).toContain("#1 · 楼主");
    expect(html).toContain("#2");
    expect(html).toContain("#3 · 楼主");
    expect(html).toContain("op_author");
    expect(html).toContain("helper_dev");
    expect(html).toContain("2025年3月1日 10:40");
    expect(html).toContain("2025年3月1日 12:40");

    // Lightbox & lazy image repair: keeps SingleFile data URI, resolves relative paths, drops .meta noise.
    expect(html).toContain(REAL_INLINED_PNG);
    expect(html).toContain(
      "https://linux.do/uploads/default/original/4X/lazy-topology.webp",
    );
    expect(html).not.toContain("1920×1080 245 KB");
    expect(html).not.toContain("arch-full.png</span>");
    expect(html).not.toContain("d-icon-discourse-expand");
    expect(html).not.toContain("srcset=");

    // Preserves quotes, onebox, codeblock (without copy button), details, table, and inline emoji.
    expect(html).toContain('data-discourse-quote="true"');
    expect(html).toContain("docs_ref");
    expect(html).toContain("务必开启 HTTP/2 与合理的上游 keepalive 连接池。");
    expect(html).toContain('data-discourse-onebox="true"');
    expect(html).toContain("Caddy Official Documentation");
    expect(html).toContain("upstream app_backend");
    expect(html).not.toContain("复制代码");
    expect(html).toContain("<details>");
    expect(html).toContain("<summary>查看完整 docker-compose.yml</summary>");
    expect(html).toContain("<table>");
    expect(html).toContain("Nginx");
    expect(html).toContain('class="emoji"');
    expect(html).toContain("https://linux.do/images/emoji/twemoji/rocket.png");
    expect(html).toContain('href="https://linux.do/u/op_author"');

    // Strips Discourse UI chrome & noise.
    expect(html).not.toContain("欢迎来到 LINUX DO");
    expect(html).not.toContain("跳至主要内容");
    expect(html).not.toContain("主题统计");
    expect(html).not.toContain("点赞 88");
    expect(html).not.toContain("推荐主题");
    expect(html).not.toContain("无关推荐帖子一");
    expect(html).not.toContain("将此主题设为置顶");
    expect(html).not.toContain("全屏查看");

    // Reader view assessment reliably classifies as readable.
    expect(result.readerViewAssessment.status).toBe("readable");
    expect(result.readerViewAssessment.score).toBeGreaterThanOrEqual(70);
  });

  test("extracts clean metadata (title without site/category suffix, OP author, OP date, content cover image)", async () => {
    const url = "https://linux.do/t/topic/3271436";
    const { htmlContent } = preprocessHtmlForMetadata(
      buildLinuxDoSingleFileHtml(),
    );
    const adapters = getSiteAdaptersForHtml(url, htmlContent);
    expect(adapters.some((a) => a.id === "discourse")).toBe(true);

    const parser = await buildMetascraperParser(adapters, url);
    const rawMeta = await parser({
      url,
      html: htmlContent,
      validateUrl: false,
      validate: isValidMetadataValue,
    });
    const meta = normalizeMetadata(rawMeta);

    expect(meta.title).toBe("Linux Do 自托管反向代理实战指南");
    expect(meta.author).toBe("op_author");
    expect(meta.publisher).toBe("LINUX DO");
    expect(meta.datePublished).toBe(new Date(1740825600000).toISOString());
    expect(meta.image).toBe(REAL_INLINED_PNG);
  });

  test("skips the generated social card for a linux.do topic without a content image", async () => {
    const url = "https://linux.do/t/topic/3271436";
    const shareImage = "https://cdn3.ldstatic.com/original/topic-share.png";
    const html = `
      <meta property="og:image" content="${shareImage}">
      <meta property="og:image:width" content="1200">
      <meta property="og:image:height" content="630">
      <meta name="twitter:image" content="${shareImage}">
      <header class="d-header"><img id="site-logo" src="/logo.png"></header>
      <article id="post_1" data-post-id="1">
        <div class="cooked">
          <p>讨论如何整理会话记录。<img class="emoji" src="/images/emoji/smile.png"></p>
          <aside class="quote"><a class="lightbox" href="/uploads/quote.png"><img src="${REAL_INLINED_PNG}"></a></aside>
          <aside class="onebox"><img src="/uploads/link-preview.png"></aside>
        </div>
      </article>
      <article id="post_2" data-post-id="2">
        <div class="cooked"><img src="/uploads/reply.png"></div>
      </article>`;
    const parser = await buildMetascraperParser(
      getSiteAdaptersForHtml(url, html),
      url,
    );
    const meta = await parser({ url, html, validateUrl: false });
    expect(meta.image ?? null).toBeNull();
  });

  test.each([
    "",
    'data-orig-src="https://cdn3.ldstatic.com/original/post.png"',
  ])(
    "keeps an embedded SingleFile body image with attributes %s",
    async (attributes) => {
      const url = "https://linux.do/t/topic/3271436";
      const html = `<article id="post_1" data-post-id="1">
        <div class="cooked"><img src="${REAL_INLINED_PNG}" ${attributes} alt="帖子截图"></div>
      </article>`;
      const parser = await buildMetascraperParser(
        getSiteAdaptersForHtml(url, html),
        url,
      );
      const meta = await parser({ url, html, validateUrl: false });
      expect(meta.image).toBe(REAL_INLINED_PNG);
    },
  );

  test("keeps the original OP lightbox URL when only a placeholder was archived", async () => {
    const url = "https://linux.do/t/topic/3271436";
    const original = "https://cdn3.ldstatic.com/original/post.png";
    const html = `<article id="post_1" data-post-id="1">
      <div class="cooked"><a class="lightbox" href="${original}">
        <img src="${TINY_PLACEHOLDER_GIF}">
      </a></div>
    </article>`;
    const parser = await buildMetascraperParser(
      getSiteAdaptersForHtml(url, html),
      url,
    );
    const meta = await parser({ url, html, validateUrl: false });
    expect(meta.image).toBe(original);
  });

  test("does not use a reply image when the archive starts at a reply", async () => {
    const url = "https://linux.do/t/topic/3271436/2";
    const html = `<article id="post_2" data-post-id="27" class="topic-post">
      <div class="cooked"><img src="${REAL_INLINED_PNG}"></div>
    </article>`;
    const parser = await buildMetascraperParser(
      getSiteAdaptersForHtml(url, html),
      url,
    );
    const meta = await parser({ url, html, validateUrl: false });
    expect(meta.image ?? null).toBeNull();
  });

  test("keeps short CJK OP with screenshot and replies readable", () => {
    const url = "https://linux.do/t/topic/555555";
    const shortHtml = `<!doctype html>
      <html lang="zh-CN">
        <head>
          <title>请问这个报错怎么解 - 搞七捻三 - LINUX DO</title>
          <meta name="generator" content="Discourse 3.4.0">
        </head>
        <body>
          <div id="topic-title"><h1><a class="fancy-title">请问这个报错怎么解</a></h1></div>
          <div class="post-stream">
            <div class="topic-post">
              <article id="post_1" data-post-id="1">
                <div class="names"><span class="first"><a href="/u/asker">asker</a></span></div>
                <div class="cooked">
                  <p>刚升级完镜像就报 502 了，如图：</p>
                  <p><img src="${REAL_INLINED_PNG}" alt="502报错"></p>
                </div>
              </article>
            </div>
            <div class="topic-post">
              <article id="post_2" data-post-id="2">
                <div class="names"><span class="first"><a href="/u/fixer">fixer</a></span></div>
                <div class="cooked"><p>检查下容器端口映射是不是从 8080 改成了 3000。</p></div>
              </article>
            </div>
          </div>
        </body>
      </html>`;

    const result = extractReadableContent(shortHtml, url);
    expect(result.readableContent?.content).toContain(
      "刚升级完镜像就报 502 了",
    );
    expect(result.readableContent?.content).toContain("检查下容器端口映射");
    expect(result.readerViewAssessment.status).toBe("readable");
    expect(result.readerViewAssessment.score).toBeGreaterThanOrEqual(70);
  });

  test("supports generic Discourse forums on custom domains (SSR crawler HTML)", async () => {
    const url = "https://meta.discourse.org/t/new-composer-feature/98765";
    const ssrHtml = `<!doctype html>
      <html lang="en">
        <head>
          <title>New Composer Feature - Announcements - Discourse Meta</title>
          <meta name="generator" content="Discourse 3.4.0">
          <meta property="og:site_name" content="Discourse Meta">
          <meta property="og:title" content="New Composer Feature - Announcements - Discourse Meta">
        </head>
        <body>
          <div id="main-outlet">
            <div id="topic-title"><h1><a href="/t/new-composer-feature/98765">New Composer Feature</a></h1></div>
            <div id="post_1" class="topic-body crawler-post" itemscope itemtype="http://schema.org/DiscussionForumPosting">
              <div class="creator"><span itemprop="name">sam</span></div>
              <time class="post-time" datetime="2025-02-10T08:00:00Z">February 10, 2025</time>
              <span itemprop="position">1</span>
              <div class="post" itemprop="text">
                <p>We are rolling out a faster rich-text composer with better markdown table editing across all Discourse communities.</p>
                <p><img src="/uploads/default/original/1X/composer-preview.png" alt="Composer"></p>
              </div>
            </div>
            <div id="post_2" class="topic-body crawler-post" itemscope itemtype="http://schema.org/DiscussionForumPosting">
              <div class="creator"><span itemprop="name">codinghorror</span></div>
              <time class="post-time" datetime="2025-02-10T09:15:00Z">February 10, 2025</time>
              <span itemprop="position">2</span>
              <div class="post" itemprop="text">
                <p>Tables feel much smoother now, great work team!</p>
              </div>
            </div>
          </div>
        </body>
      </html>`;

    const result = extractReadableContent(ssrHtml, url);
    expect(result.readableContent?.content).toContain("#1 · OP");
    expect(result.readableContent?.content).toContain("Replies (1)");
    expect(result.readableContent?.content).toContain("codinghorror");
    expect(result.readableContent?.content).toContain(
      "https://meta.discourse.org/uploads/default/original/1X/composer-preview.png",
    );
    expect(result.readerViewAssessment.status).toBe("readable");

    const adapters = getSiteAdaptersForHtml(url, ssrHtml);
    expect(adapters.some((a) => a.id === "discourse")).toBe(true);
    const parser = await buildMetascraperParser(adapters, url);
    const meta = normalizeMetadata(
      await parser({
        url,
        html: ssrHtml,
        validateUrl: false,
        validate: isValidMetadataValue,
      }),
    );
    expect(meta.title).toBe("New Composer Feature");
    expect(meta.author).toBe("sam");
    expect(meta.publisher).toBe("Discourse Meta");
    expect(meta.datePublished).toBe("2025-02-10T08:00:00.000Z");
    expect(meta.image).toBe(
      "https://meta.discourse.org/uploads/default/original/1X/composer-preview.png",
    );
  });

  test("does not falsely treat non-topic linux.do pages as Discourse threads", () => {
    const listHtml = `<!doctype html>
      <html>
        <head>
          <title>最新主题 - LINUX DO</title>
          <meta name="generator" content="Discourse 3.4.0">
        </head>
        <body>
          <main>
            <h1>最新主题</h1>
            <ul class="topic-list">
              <li><a href="/t/topic/1">Topic One</a></li>
              <li><a href="/t/topic/2">Topic Two</a></li>
            </ul>
          </main>
        </body>
      </html>`;

    const result = extractReadableContent(listHtml, "https://linux.do/latest");
    expect(result.readableContent?.content ?? "").not.toContain(
      "data-discourse-thread",
    );
  });

  test("cleanDiscourseTitle strips LINUX DO and category suffixes without breaking normal dashes", () => {
    expect(
      cleanDiscourseTitle("帖子标题 - 开发调优 - LINUX DO", {
        siteName: "LINUX DO",
        category: "开发调优",
      }),
    ).toBe("帖子标题");
    expect(
      cleanDiscourseTitle("帖子标题 - 搞七捻三 - LINUX DO", {
        siteName: "LINUX DO",
      }),
    ).toBe("帖子标题");
    expect(cleanDiscourseTitle("关于 CI/CD - 最佳实践 - LINUX DO")).toBe(
      "关于 CI/CD",
    );
    expect(cleanDiscourseTitle("简单标题 - LINUX DO")).toBe("简单标题");
    expect(cleanDiscourseTitle("Foo - Bar Baz")).toBe("Foo - Bar Baz");
  });
});
