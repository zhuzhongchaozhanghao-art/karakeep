import assert from "node:assert/strict";
import test from "node:test";

import {
  auditStaticHtmlSafety,
  buildClipBookmarkTarget,
  buildClipFilename,
  buildClipUploadFilename,
  buildStandaloneClipDocument,
  convertResolvedGridTracks,
  extractCssUrls,
  sanitizeHrefUrl,
  sanitizeImageDataUrl,
  sanitizeImageSrcUrl,
  sanitizeSvgMarkup,
} from "../src/utils/elementClipSanitize.ts";

test("sanitizeHrefUrl resolves safe links and strips dangerous schemes", () => {
  const base = "https://example.org/docs/article.html";

  assert.deepEqual(sanitizeHrefUrl("/tags/design", base), {
    safeHref: "https://example.org/tags/design",
    strippedDangerous: false,
    isExternal: true,
  });

  assert.deepEqual(sanitizeHrefUrl("#section-2", base), {
    safeHref: "#section-2",
    strippedDangerous: false,
    isExternal: false,
  });

  assert.deepEqual(sanitizeHrefUrl("mailto:hi@example.org", base), {
    safeHref: "mailto:hi@example.org",
    strippedDangerous: false,
    isExternal: false,
  });

  for (const bad of [
    "javascript:alert(1)",
    "  JaVaScRiPt:void(0)",
    "vbscript:msgbox(1)",
    "data:text/html,<script>alert(1)</script>",
    "file:///C:/Windows/win.ini",
  ]) {
    const res = sanitizeHrefUrl(bad, base);
    assert.equal(res.safeHref, null, `Expected stripped for ${bad}`);
    assert.equal(
      res.strippedDangerous,
      true,
      `Expected dangerous flag for ${bad}`,
    );
  }
});

test("sanitizeImageDataUrl and sanitizeImageSrcUrl keep safe images and strip SVG scripts", () => {
  const dirtySvg =
    '<svg xmlns="http://www.w3.org/2000/svg" onload="alert(1)"><script>evil()</script><rect width="10" height="10" onclick="x()"/></svg>';
  const cleanedSvg = sanitizeSvgMarkup(dirtySvg);
  assert.ok(!/<script/i.test(cleanedSvg));
  assert.ok(!/onload=/i.test(cleanedSvg));
  assert.ok(!/onclick=/i.test(cleanedSvg));
  assert.ok(cleanedSvg.includes("<rect"));

  const dataSvg = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(dirtySvg)}`;
  const safeDataSvg = sanitizeImageDataUrl(dataSvg);
  assert.ok(safeDataSvg?.startsWith("data:image/svg+xml"));
  assert.ok(!decodeURIComponent(safeDataSvg!).includes("<script"));
  assert.ok(!decodeURIComponent(safeDataSvg!).includes("onload="));

  assert.equal(
    sanitizeImageDataUrl("data:text/html,<script>alert(1)</script>"),
    null,
  );

  const relImg = sanitizeImageSrcUrl(
    "../img/photo.png",
    "https://site.test/a/b",
  );
  assert.deepEqual(relImg, {
    safeSrc: "https://site.test/img/photo.png",
    isDataUrl: false,
    strippedDangerous: false,
  });

  const badImg = sanitizeImageSrcUrl(
    "javascript:alert(1)",
    "https://site.test/",
  );
  assert.equal(badImg.safeSrc, null);
  assert.equal(badImg.strippedDangerous, true);
});

test("convertResolvedGridTracks preserves desktop proportions and narrow-screen responsiveness", () => {
  assert.equal(
    convertResolvedGridTracks("158.656px 158.656px 158.656px"),
    "repeat(3, minmax(0, 1fr))",
  );
  assert.equal(
    convertResolvedGridTracks("24px 312.4px"),
    "24px minmax(0, 312fr)",
  );
  assert.equal(
    convertResolvedGridTracks("240px 480px"),
    "minmax(0, 240fr) minmax(0, 480fr)",
  );
  assert.equal(convertResolvedGridTracks("none"), "none");
  assert.equal(convertResolvedGridTracks("1fr 2fr"), "1fr 2fr");
});

test("extractCssUrls extracts quoted and unquoted CSS url() references", () => {
  assert.deepEqual(
    extractCssUrls(
      "linear-gradient(#000,#fff), url(\"https://a.test/1.png\"), url('/2.webp')",
    ),
    ["https://a.test/1.png", "/2.webp"],
  );
});

test("buildClipBookmarkTarget preserves original URL and avoids clobbering existing bookmarks", () => {
  assert.deepEqual(
    buildClipBookmarkTarget("https://example.com/post/1", false, "abc123"),
    { mode: "link", url: "https://example.com/post/1" },
  );

  assert.deepEqual(
    buildClipBookmarkTarget("https://example.com/post/1", true, "abc123"),
    {
      mode: "link-fragment",
      url: "https://example.com/post/1#karakeep-clip-abc123",
    },
  );

  assert.deepEqual(
    buildClipBookmarkTarget("https://spa.example.com/#/doc/42", true, "abc123"),
    { mode: "text-attachment", sourceUrl: "https://spa.example.com/#/doc/42" },
  );
});

test("buildStandaloneClipDocument and auditStaticHtmlSafety enforce static output", () => {
  const html = buildStandaloneClipDocument({
    title: "测试局部区块",
    sourceUrl: "https://example.com/page",
    clipLabel: "工具栏",
    clipSelector: "div.toolbar",
    capturedAt: "2026-12-04T08:00:00.000Z",
    capturedWidth: 520,
    rootColor: "#18181b",
    rootFontFamily: "sans-serif",
    rootFontSize: "14px",
    rootLineHeight: "1.5",
    surfaceBackground: "#ffffff",
    needsSurfaceBackfill: false,
    extractedCss: ".kc-1{display:flex;gap:12px}",
    svgDefsMarkup: "",
    clippedBodyMarkup:
      '<div class="kc-1"><a href="https://example.com/ok" target="_blank" rel="noopener noreferrer">链接</a><button type="button">采集</button></div>',
  });

  assert.ok(
    html.includes(
      'name="karakeep-clip-source" content="https://example.com/page"',
    ),
  );
  assert.deepEqual(auditStaticHtmlSafety(html), { safe: true, issues: [] });

  const unsafe =
    '<div onclick="alert(1)"><script>x()</script><a href="javascript:bad()">x</a></div>';
  const unsafeAudit = auditStaticHtmlSafety(unsafe);
  assert.equal(unsafeAudit.safe, false);
  assert.ok(unsafeAudit.issues.length >= 3);

  assert.equal(
    buildClipFilename("花瓣 / 工具栏: 采集"),
    "karakeep-clip-花瓣-工具栏-采集.html",
  );
  assert.equal(
    buildClipUploadFilename("花瓣 Toolbar 123"),
    "karakeep_clip_Toolbar_123.html",
  );
});
