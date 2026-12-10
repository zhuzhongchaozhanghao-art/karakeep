import { BookmarkTypes, ZBookmark } from "../types/bookmarks";
import { getAssetUrl } from "./assetUtils";
import { isAllowedBookmarkUrl } from "./url";

/** X 适配器保存的本地媒体附件文件名前缀，用于重新抓取时精确替换与清理旧资产 */
export const X_MEDIA_ASSET_FILENAME_PREFIX = "x-media-";

const X_HOST_PATTERN = /^(?:(?:www|mobile|m)\.)?(?:twitter\.com|x\.com)$/i;
const LOCAL_ASSET_URL_PATTERN =
  /^\/api\/assets\/[A-Za-z0-9_-]+(?:\/[^?#]*)?(?:\?[^#]*)?$/;

export type XPostMediaType = "photo" | "video" | "animated_gif";

export interface XPostMediaItem {
  type: XPostMediaType;
  url: string;
  alt?: string;
  width?: number;
  height?: number;
}

export interface XPostInlineSegment {
  type: "text" | "link";
  text: string;
  href?: string;
}

export interface XPostParagraph {
  segments: XPostInlineSegment[];
}

export interface XPostQuotedData {
  tweetId?: string;
  authorName?: string;
  authorHandle?: string;
  avatarUrl?: string;
  publishedAt?: string;
  originalUrl?: string;
  text: string;
  paragraphs?: XPostParagraph[];
  media: XPostMediaItem[];
}

export interface XPostData {
  tweetId: string;
  authorName?: string;
  authorHandle?: string;
  avatarUrl?: string;
  publishedAt?: string;
  originalUrl: string;
  text: string;
  paragraphs?: XPostParagraph[];
  media: XPostMediaItem[];
  quotedPost?: XPostQuotedData;
  /** 标识内容来源：x-adapter 为结构化适配器内容，bookmark-fallback 为已有本地字段兜底 */
  source?: "x-adapter" | "bookmark-fallback";
}

function parseStatusIdFromPathname(pathname: string): string | null {
  const patterns = [
    /^\/i\/web\/status(?:es)?\/(\d+)(?:\/|$)/i,
    /^\/i\/status(?:es)?\/(\d+)(?:\/|$)/i,
    /^\/[A-Za-z0-9_]{1,50}\/status(?:es)?\/(\d+)(?:\/|$)/i,
  ];
  for (const pattern of patterns) {
    const match = pathname.match(pattern);
    if (match) {
      return match[1];
    }
  }
  return null;
}

/** 从 X / Twitter 帖子链接中提取状态 ID（同时兼容登录跳转中的 redirect_after_login 参数） */
export function extractXStatusId(url: string): string | null {
  try {
    const parsed = new URL(url);
    if (!X_HOST_PATTERN.test(parsed.hostname)) {
      return null;
    }

    const directId = parseStatusIdFromPathname(parsed.pathname);
    if (directId) {
      return directId;
    }

    // 处理未登录浏览器被重定向到 /i/flow/login?redirect_after_login=... 的场景
    const redirectAfterLogin = parsed.searchParams.get("redirect_after_login");
    if (redirectAfterLogin) {
      const normalizedPath = redirectAfterLogin.startsWith("http")
        ? new URL(redirectAfterLogin).pathname
        : redirectAfterLogin.split("?")[0];
      return parseStatusIdFromPathname(normalizedPath);
    }

    return null;
  } catch {
    return null;
  }
}

export function isXStatusUrl(url: string): boolean {
  return extractXStatusId(url) !== null;
}

/** 从 X 帖子 URL 中提取作者用户名（忽略 /i/ 占位路径） */
export function extractXHandleFromUrl(url: string): string | null {
  try {
    const parsed = new URL(url);
    if (!X_HOST_PATTERN.test(parsed.hostname)) {
      return null;
    }
    const match = parsed.pathname.match(
      /^\/([A-Za-z0-9_]{1,50})\/status(?:es)?\/\d+(?:\/|$)/i,
    );
    if (!match || match[1].toLowerCase() === "i") {
      return null;
    }
    return match[1];
  } catch {
    return null;
  }
}

/** 严格校验是否为 Karakeep 本地资产 URL，禁止外链、协议相对地址或 data/javascript URI */
export function isLocalAssetUrl(url: string | null | undefined): url is string {
  if (!url || typeof url !== "string") {
    return false;
  }
  if (url.includes("..")) {
    return false;
  }
  return LOCAL_ASSET_URL_PATTERN.test(url.trim());
}

/** 判断 HTML 是否包含 Karakeep X 适配器生成的结构化帖子标记 */
export function hasXPostMarkup(html: string | null | undefined): boolean {
  if (!html) {
    return false;
  }
  return /data-karakeep-x-post\s*=\s*["']1["']/i.test(html);
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function unescapeHtml(value: string): string {
  return value
    .replace(/&#x([0-9a-f]+);/gi, (_, hex: string) => {
      const code = Number.parseInt(hex, 16);
      return Number.isNaN(code) ? "" : String.fromCodePoint(code);
    })
    .replace(/&#(\d+);/g, (_, dec: string) => {
      const code = Number.parseInt(dec, 10);
      return Number.isNaN(code) ? "" : String.fromCodePoint(code);
    })
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&amp;/g, "&");
}

function renderInlineParagraphsHtml(
  text: string,
  paragraphs?: XPostParagraph[],
): string {
  if (paragraphs && paragraphs.length > 0) {
    return paragraphs
      .map((paragraph) => {
        const inner = paragraph.segments
          .map((segment) => {
            if (
              segment.type === "link" &&
              segment.href &&
              isAllowedBookmarkUrl(segment.href)
            ) {
              return `<a href="${escapeHtml(segment.href)}">${escapeHtml(segment.text)}</a>`;
            }
            return escapeHtml(segment.text).replace(/\n/g, "<br>");
          })
          .join("");
        return `<p>${inner}</p>`;
      })
      .join("");
  }

  const trimmed = text.trim();
  if (!trimmed) {
    return "";
  }

  return trimmed
    .split(/\n{2,}/)
    .map((block) => `<p>${escapeHtml(block).replace(/\n/g, "<br>")}</p>`)
    .join("");
}

function renderMediaSectionHtml(media: XPostMediaItem[]): string {
  if (media.length === 0) {
    return "";
  }
  const items = media
    .map((item) => {
      const widthAttr = item.width ? ` data-x-width="${item.width}"` : "";
      const heightAttr = item.height ? ` data-x-height="${item.height}"` : "";
      const alt = item.alt?.trim() ?? "";
      const role =
        item.type === "photo"
          ? "photo"
          : item.type === "animated_gif"
            ? "animated_gif-poster"
            : "video-poster";
      const caption = alt ? `<figcaption>${escapeHtml(alt)}</figcaption>` : "";
      return `<figure data-x-media="${item.type}"${widthAttr}${heightAttr}><img data-x-media-role="${role}" src="${escapeHtml(item.url)}" alt="${escapeHtml(alt)}">${caption}</figure>`;
    })
    .join("");
  return `<div data-x-section="media">${items}</div>`;
}

function renderAuthorHeaderHtml(post: {
  authorName?: string;
  authorHandle?: string;
  avatarUrl?: string;
  publishedAt?: string;
}): string {
  const parts: string[] = [];
  if (post.avatarUrl) {
    parts.push(
      `<img data-x-media-role="avatar" src="${escapeHtml(post.avatarUrl)}" alt="${escapeHtml(post.authorName || post.authorHandle || "Avatar")}">`,
    );
  }
  const authorLabelParts: string[] = [];
  if (post.authorName) {
    authorLabelParts.push(`<strong>${escapeHtml(post.authorName)}</strong>`);
  }
  if (post.authorHandle) {
    authorLabelParts.push(`<span>@${escapeHtml(post.authorHandle)}</span>`);
  }
  if (authorLabelParts.length > 0) {
    parts.push(`<p>${authorLabelParts.join(" ")}</p>`);
  }
  if (post.publishedAt) {
    parts.push(
      `<time datetime="${escapeHtml(post.publishedAt)}">${escapeHtml(post.publishedAt)}</time>`,
    );
  }
  if (parts.length === 0) {
    return "";
  }
  return `<header data-x-section="author">${parts.join("")}</header>`;
}

/** 将结构化 X 帖子序列化为语义化 HTML，供阅读器视图、全文检索和本地预览共用 */
export function renderXPostToHtml(post: XPostData): string {
  const rootAttrs = [
    `data-karakeep-x-post="1"`,
    `data-tweet-id="${escapeHtml(post.tweetId)}"`,
    post.authorName ? `data-author-name="${escapeHtml(post.authorName)}"` : "",
    post.authorHandle
      ? `data-author-handle="${escapeHtml(post.authorHandle)}"`
      : "",
    post.publishedAt
      ? `data-published-at="${escapeHtml(post.publishedAt)}"`
      : "",
    post.originalUrl
      ? `data-original-url="${escapeHtml(post.originalUrl)}"`
      : "",
  ]
    .filter(Boolean)
    .join(" ");

  const sections: string[] = [];
  const headerHtml = renderAuthorHeaderHtml(post);
  if (headerHtml) {
    sections.push(headerHtml);
  }

  const textHtml = renderInlineParagraphsHtml(post.text, post.paragraphs);
  if (textHtml) {
    sections.push(`<div data-x-section="text">${textHtml}</div>`);
  }

  const mediaHtml = renderMediaSectionHtml(post.media);
  if (mediaHtml) {
    sections.push(mediaHtml);
  }

  if (post.quotedPost) {
    const q = post.quotedPost;
    const quotedAttrs = [
      `data-x-section="quoted"`,
      q.tweetId ? `data-tweet-id="${escapeHtml(q.tweetId)}"` : "",
      q.authorName ? `data-author-name="${escapeHtml(q.authorName)}"` : "",
      q.authorHandle
        ? `data-author-handle="${escapeHtml(q.authorHandle)}"`
        : "",
      q.publishedAt ? `data-published-at="${escapeHtml(q.publishedAt)}"` : "",
      q.originalUrl ? `data-original-url="${escapeHtml(q.originalUrl)}"` : "",
    ]
      .filter(Boolean)
      .join(" ");
    const quotedSections: string[] = [];
    const quotedHeader = renderAuthorHeaderHtml(q);
    if (quotedHeader) {
      quotedSections.push(quotedHeader);
    }
    const quotedText = renderInlineParagraphsHtml(q.text, q.paragraphs);
    if (quotedText) {
      quotedSections.push(`<div data-x-section="text">${quotedText}</div>`);
    }
    const quotedMedia = renderMediaSectionHtml(q.media);
    if (quotedMedia) {
      quotedSections.push(quotedMedia);
    }
    if (quotedSections.length > 0) {
      sections.push(
        `<blockquote ${quotedAttrs}>${quotedSections.join("")}</blockquote>`,
      );
    }
  }

  return `<article ${rootAttrs}>${sections.join("")}</article>`;
}

/** 解析单个 HTML 标签起始串中的全部属性，不依赖属性顺序 */
function parseHtmlTagAttributes(tagMarkup: string): Record<string, string> {
  const attrs: Record<string, string> = {};
  const attrPattern =
    /([a-zA-Z0-9_:-]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g;
  // 跳过标签名本身
  const firstSpace = tagMarkup.search(/\s/);
  if (firstSpace === -1) {
    return attrs;
  }
  const attrSlice = tagMarkup.slice(firstSpace).replace(/\/?>$/, "");
  let match: RegExpExecArray | null;
  while ((match = attrPattern.exec(attrSlice)) !== null) {
    const name = match[1].toLowerCase();
    const rawValue = match[2] ?? match[3] ?? match[4] ?? "";
    attrs[name] = unescapeHtml(rawValue);
  }
  return attrs;
}

/** 从 X 帖子 HTML 中提取需要本地化下载的远端图片 URL 列表（去重且保持顺序） */
export function extractXPostRemoteImageUrls(html: string): string[] {
  if (!hasXPostMarkup(html)) {
    return [];
  }
  const urls: string[] = [];
  const seen = new Set<string>();
  const imgTagPattern = /<img\b[^>]*>/gi;
  let match: RegExpExecArray | null;
  while ((match = imgTagPattern.exec(html)) !== null) {
    const attrs = parseHtmlTagAttributes(match[0]);
    const src = attrs.src?.trim();
    if (!src || isLocalAssetUrl(src)) {
      continue;
    }
    if (!isAllowedBookmarkUrl(src)) {
      continue;
    }
    if (!seen.has(src)) {
      seen.add(src);
      urls.push(src);
    }
  }
  return urls;
}

/**
 * 将 X 帖子 HTML 中的远端图片重写为 Karakeep 本地 asset URL。
 * 未能成功本地化的远端图片标签会被移除，确保落盘内容中不残留外链图片。
 */
export function rewriteXPostMediaUrls(
  html: string,
  urlToLocalAssetUrl: ReadonlyMap<string, string>,
): string {
  if (!hasXPostMarkup(html)) {
    return html;
  }

  const rewrittenImgs = html.replace(/<img\b[^>]*>/gi, (tag) => {
    const attrs = parseHtmlTagAttributes(tag);
    const src = attrs.src?.trim();
    if (!src) {
      return "";
    }
    const localUrl = isLocalAssetUrl(src) ? src : urlToLocalAssetUrl.get(src);
    if (!isLocalAssetUrl(localUrl)) {
      return "";
    }
    const assetId = localUrl.replace(/^\/api\/assets\//, "").split(/[/?#]/)[0];
    const nextAttrs = Object.entries(attrs)
      .filter(([key]) => key !== "src" && key !== "data-x-source-url")
      .map(([key, value]) => `${key}="${escapeHtml(value)}"`);
    nextAttrs.push(`src="${escapeHtml(localUrl)}"`);
    if (assetId) {
      nextAttrs.push(`data-x-asset-id="${escapeHtml(assetId)}"`);
    }
    return `<img ${nextAttrs.join(" ")}>`;
  });

  // 清理因下载失败而变空的图片 figure，避免渲染空白图框
  return rewrittenImgs.replace(
    /<figure\b([^>]*)>([\s\S]*?)<\/figure>/gi,
    (fullMatch, rawAttrs: string, inner: string) => {
      if (/<img\b/i.test(inner)) {
        return fullMatch;
      }
      const attrs = parseHtmlTagAttributes(`<figure ${rawAttrs}>`);
      if (attrs["data-x-media"] === "photo") {
        return "";
      }
      return fullMatch;
    },
  );
}

function parseParagraphsFromTextSection(textSectionHtml: string): {
  text: string;
  paragraphs: XPostParagraph[];
} {
  const paragraphs: XPostParagraph[] = [];
  const pPattern = /<p\b[^>]*>([\s\S]*?)<\/p>/gi;
  let pMatch: RegExpExecArray | null;

  const parseInlineSegments = (innerHtml: string): XPostInlineSegment[] => {
    const segments: XPostInlineSegment[] = [];
    const tokenPattern = /<a\b([^>]*)>([\s\S]*?)<\/a>|<br\s*\/?>/gi;
    let lastIndex = 0;
    let tokenMatch: RegExpExecArray | null;

    const pushText = (rawChunk: string) => {
      const stripped = unescapeHtml(rawChunk.replace(/<[^>]+>/g, ""));
      if (!stripped) {
        return;
      }
      const prev = segments.at(-1);
      if (prev && prev.type === "text") {
        prev.text += stripped;
      } else {
        segments.push({ type: "text", text: stripped });
      }
    };

    while ((tokenMatch = tokenPattern.exec(innerHtml)) !== null) {
      if (tokenMatch.index > lastIndex) {
        pushText(innerHtml.slice(lastIndex, tokenMatch.index));
      }
      if (/^<br/i.test(tokenMatch[0])) {
        const prev = segments.at(-1);
        if (prev && prev.type === "text") {
          prev.text += "\n";
        } else {
          segments.push({ type: "text", text: "\n" });
        }
      } else {
        const attrs = parseHtmlTagAttributes(`<a ${tokenMatch[1]}>`);
        const href = attrs.href?.trim();
        const label = unescapeHtml(tokenMatch[2].replace(/<[^>]+>/g, ""));
        if (href && isAllowedBookmarkUrl(href) && label) {
          segments.push({ type: "link", text: label, href });
        } else if (label) {
          pushText(label);
        }
      }
      lastIndex = tokenMatch.index + tokenMatch[0].length;
    }

    if (lastIndex < innerHtml.length) {
      pushText(innerHtml.slice(lastIndex));
    }
    return segments;
  };

  while ((pMatch = pPattern.exec(textSectionHtml)) !== null) {
    const segments = parseInlineSegments(pMatch[1]);
    if (segments.length > 0) {
      paragraphs.push({ segments });
    }
  }

  if (paragraphs.length === 0) {
    const fallbackSegments = parseInlineSegments(textSectionHtml);
    if (fallbackSegments.length > 0) {
      paragraphs.push({ segments: fallbackSegments });
    }
  }

  const text = paragraphs
    .map((p) => p.segments.map((s) => s.text).join(""))
    .join("\n\n")
    .trim();

  return { text, paragraphs };
}

function parseMediaFromMediaSection(
  mediaSectionHtml: string,
): XPostMediaItem[] {
  const media: XPostMediaItem[] = [];
  const figurePattern = /<figure\b([^>]*)>([\s\S]*?)<\/figure>/gi;
  let figMatch: RegExpExecArray | null;

  while ((figMatch = figurePattern.exec(mediaSectionHtml)) !== null) {
    const figAttrs = parseHtmlTagAttributes(`<figure ${figMatch[1]}>`);
    const inner = figMatch[2];
    const imgMatch = inner.match(/<img\b[^>]*>/i);
    if (!imgMatch) {
      continue;
    }
    const imgAttrs = parseHtmlTagAttributes(imgMatch[0]);
    const src = imgAttrs.src?.trim();
    // 严格约束：只接受本地 asset URL，绝不回退或透传远端图片链接
    if (!isLocalAssetUrl(src)) {
      continue;
    }
    const rawType = figAttrs["data-x-media"];
    const type: XPostMediaType =
      rawType === "video" || rawType === "animated_gif" ? rawType : "photo";
    const width = figAttrs["data-x-width"]
      ? Number.parseInt(figAttrs["data-x-width"], 10)
      : undefined;
    const height = figAttrs["data-x-height"]
      ? Number.parseInt(figAttrs["data-x-height"], 10)
      : undefined;
    const captionMatch = inner.match(
      /<figcaption\b[^>]*>([\s\S]*?)<\/figcaption>/i,
    );
    const caption = captionMatch
      ? unescapeHtml(captionMatch[1].replace(/<[^>]+>/g, "")).trim()
      : "";
    const alt = imgAttrs.alt?.trim() || caption || undefined;

    media.push({
      type,
      url: src,
      alt,
      width: Number.isFinite(width) ? width : undefined,
      height: Number.isFinite(height) ? height : undefined,
    });
  }

  return media;
}

function extractSectionBlock(
  scopeHtml: string,
  tagName: "header" | "div",
  sectionName: string,
): string | null {
  const pattern = new RegExp(
    `<${tagName}\\b[^>]*data-x-section\\s*=\\s*["']${sectionName}["'][^>]*>([\\s\\S]*?)<\\/${tagName}>`,
    "i",
  );
  const match = scopeHtml.match(pattern);
  return match ? match[1] : null;
}

function extractLocalAvatarFromHeader(
  headerHtml: string | null,
): string | undefined {
  if (!headerHtml) {
    return undefined;
  }
  const imgMatch = headerHtml.match(/<img\b[^>]*>/i);
  if (!imgMatch) {
    return undefined;
  }
  const attrs = parseHtmlTagAttributes(imgMatch[0]);
  const src = attrs.src?.trim();
  return isLocalAssetUrl(src) ? src : undefined;
}

/**
 * 从已保存的本地 X 适配器 HTML 中解析结构化帖子数据。
 * 所有头像与媒体图片均强制经过 isLocalAssetUrl 校验，非本地 URL 一律丢弃。
 */
export function parseXPostFromHtml(
  html: string | null | undefined,
): XPostData | null {
  if (!html || !hasXPostMarkup(html)) {
    return null;
  }

  const articleMatch = html.match(
    /<article\b([^>]*data-karakeep-x-post\s*=\s*["']1["'][^>]*)>([\s\S]*?)<\/article>/i,
  );
  if (!articleMatch) {
    return null;
  }

  const rootAttrs = parseHtmlTagAttributes(`<article ${articleMatch[1]}>`);
  let mainScope = articleMatch[2];

  // 先剥离引用推文块，避免主帖正则匹配到引用推文内部的 section
  let quotedPost: XPostQuotedData | undefined;
  const quotedMatch = mainScope.match(
    /<blockquote\b([^>]*data-x-section\s*=\s*["']quoted["'][^>]*)>([\s\S]*?)<\/blockquote>/i,
  );
  if (quotedMatch) {
    mainScope = mainScope.replace(quotedMatch[0], "");
    const qAttrs = parseHtmlTagAttributes(`<blockquote ${quotedMatch[1]}>`);
    const qHeader = extractSectionBlock(quotedMatch[2], "header", "author");
    const qTextHtml = extractSectionBlock(quotedMatch[2], "div", "text");
    const qMediaHtml = extractSectionBlock(quotedMatch[2], "div", "media");
    const qParsedText = qTextHtml
      ? parseParagraphsFromTextSection(qTextHtml)
      : { text: "", paragraphs: [] };
    const qMedia = qMediaHtml ? parseMediaFromMediaSection(qMediaHtml) : [];

    if (qParsedText.text || qMedia.length > 0) {
      quotedPost = {
        tweetId: qAttrs["data-tweet-id"] || undefined,
        authorName: qAttrs["data-author-name"] || undefined,
        authorHandle: qAttrs["data-author-handle"] || undefined,
        avatarUrl: extractLocalAvatarFromHeader(qHeader),
        publishedAt: qAttrs["data-published-at"] || undefined,
        originalUrl: qAttrs["data-original-url"] || undefined,
        text: qParsedText.text,
        paragraphs:
          qParsedText.paragraphs.length > 0
            ? qParsedText.paragraphs
            : undefined,
        media: qMedia,
      };
    }
  }

  const headerHtml = extractSectionBlock(mainScope, "header", "author");
  const textHtml = extractSectionBlock(mainScope, "div", "text");
  const mediaHtml = extractSectionBlock(mainScope, "div", "media");
  const parsedText = textHtml
    ? parseParagraphsFromTextSection(textHtml)
    : { text: "", paragraphs: [] };
  const media = mediaHtml ? parseMediaFromMediaSection(mediaHtml) : [];

  const originalUrl = rootAttrs["data-original-url"] || "";
  const tweetId =
    rootAttrs["data-tweet-id"] || extractXStatusId(originalUrl) || "";
  if (!tweetId) {
    return null;
  }

  return {
    tweetId,
    authorName: rootAttrs["data-author-name"] || undefined,
    authorHandle:
      rootAttrs["data-author-handle"] ||
      extractXHandleFromUrl(originalUrl) ||
      undefined,
    avatarUrl: extractLocalAvatarFromHeader(headerHtml),
    publishedAt: rootAttrs["data-published-at"] || undefined,
    originalUrl,
    text: parsedText.text,
    paragraphs:
      parsedText.paragraphs.length > 0 ? parsedText.paragraphs : undefined,
    media,
    quotedPost,
    source: "x-adapter",
  };
}

const GENERIC_X_PLACEHOLDER_PATTERNS = [
  /^x$/i,
  /^twitter$/i,
  /^x\s*\(formerly twitter\)$/i,
  /^log in to x/i,
  /^sign in to x/i,
  /^javascript is not available/i,
];

function isMeaningfulLocalText(
  text: string | null | undefined,
): text is string {
  if (!text) {
    return false;
  }
  const trimmed = text.trim();
  if (!trimmed) {
    return false;
  }
  if (/^https?:\/\//i.test(trimmed)) {
    return false;
  }
  return !GENERIC_X_PLACEHOLDER_PATTERNS.some((pattern) =>
    pattern.test(trimmed),
  );
}

function stripHtmlToReadableText(html: string): string {
  return unescapeHtml(
    html
      .replace(/<br\s*\/?>/gi, "\n")
      .replace(/<\/(?:p|div|li|blockquote|h[1-6])>/gi, "\n\n")
      .replace(/<[^>]+>/g, ""),
  )
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

/**
 * 当书签没有结构化 X 适配器 HTML（例如旧版已抓取书签或抓取降级）时，
 * 仅从 Karakeep 本地已保存的字段与本地资产构建兜底帖子数据，绝不使用远端 imageUrl。
 */
export function buildLocalFallbackXPost(
  bookmark: ZBookmark,
  htmlContent?: string | null,
): XPostData | null {
  if (bookmark.content.type !== BookmarkTypes.LINK) {
    return null;
  }

  const tweetId = extractXStatusId(bookmark.content.url);
  if (!tweetId) {
    return null;
  }

  // 优先解析结构化 X 适配器内容
  const structured = parseXPostFromHtml(htmlContent);
  if (structured) {
    return {
      ...structured,
      originalUrl: structured.originalUrl || bookmark.content.url,
    };
  }

  const htmlPlainText = htmlContent ? stripHtmlToReadableText(htmlContent) : "";
  const candidateTexts = [
    htmlPlainText,
    bookmark.content.description,
    bookmark.content.title,
  ];
  const text = candidateTexts.find((candidate) =>
    isMeaningfulLocalText(candidate),
  );

  // 仅收集本地 asset URL（优先 x-media 资产，其次本地 bannerImage 资产）
  const media: XPostMediaItem[] = [];
  const xMediaAssets = bookmark.assets.filter(
    (asset) =>
      asset.assetType === "bookmarkAsset" &&
      asset.fileName?.startsWith(X_MEDIA_ASSET_FILENAME_PREFIX) &&
      !asset.fileName.includes("avatar"),
  );

  for (const asset of xMediaAssets) {
    media.push({
      type: "photo",
      url: getAssetUrl(asset.id),
    });
  }

  if (media.length === 0 && bookmark.content.imageAssetId) {
    media.push({
      type: "photo",
      url: getAssetUrl(bookmark.content.imageAssetId),
    });
  }

  const hasLocalVideo = Boolean(bookmark.content.videoAssetId);
  if (!text && media.length === 0 && !hasLocalVideo) {
    return null;
  }

  const handle = extractXHandleFromUrl(bookmark.content.url) ?? undefined;
  const authorName =
    bookmark.content.author?.trim() || (handle ? `@${handle}` : undefined);

  return {
    tweetId,
    authorName,
    authorHandle: handle,
    publishedAt: bookmark.content.datePublished
      ? bookmark.content.datePublished.toISOString()
      : undefined,
    originalUrl: bookmark.content.url,
    text: text ?? "",
    media,
    source: "bookmark-fallback",
  };
}
