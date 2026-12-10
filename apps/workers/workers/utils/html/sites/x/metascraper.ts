import type { Rules, RulesOptions } from "metascraper";
import { decode as decodeHtmlEntities } from "html-entities";
import { z } from "zod";

import logger from "@karakeep/shared/logger";
import { isAllowedBookmarkUrl } from "@karakeep/shared/utils/url";
import type {
  XPostData,
  XPostInlineSegment,
  XPostMediaItem,
  XPostMediaType,
  XPostParagraph,
  XPostQuotedData,
} from "@karakeep/shared/utils/xPost";
import {
  extractXStatusId,
  renderXPostToHtml,
} from "@karakeep/shared/utils/xPost";

import { fetchWithProxy } from "../../../../../network";

const X_SYNDICATION_ENDPOINT = "https://cdn.syndication.twimg.com/tweet-result";
const X_CACHE_TTL_MS = 60 * 1000;
const X_TITLE_MAX_LENGTH = 140;

const xUrlEntitySchema = z.object({
  url: z.string().optional(),
  expanded_url: z.string().optional(),
  display_url: z.string().optional(),
});

const xMediaEntitySchema = z.object({
  url: z.string().optional(),
  media_url_https: z.string().optional(),
  type: z.string().optional(),
});

/**
 * 兼容 Twitter syndication 接口偶尔返回对象桶而非数组的实体结构
 * （参考 patches/react-tweet@3.2.2.patch）
 */
function zEntityList<T extends z.ZodTypeAny>(itemSchema: T) {
  return z
    .union([
      z.array(itemSchema),
      z
        .record(z.string(), z.union([itemSchema, z.array(itemSchema)]))
        .transform((record) => Object.values(record).flat()),
    ])
    .optional();
}

const xMediaDetailSchema = z.object({
  type: z.string().optional(),
  url: z.string().optional(),
  media_url_https: z.string().optional(),
  ext_alt_text: z.string().nullish(),
  original_info: z
    .object({
      width: z.number().optional(),
      height: z.number().optional(),
    })
    .optional(),
});

const xPhotoSchema = z.object({
  url: z.string(),
  width: z.number().optional(),
  height: z.number().optional(),
});

const xUserSchema = z.object({
  name: z.string().optional(),
  screen_name: z.string().optional(),
  profile_image_url_https: z.string().optional(),
});

const xBaseTweetSchema = z.object({
  id_str: z.string().optional(),
  text: z.string().optional(),
  note_tweet: z
    .object({
      text: z.string().optional(),
    })
    .optional(),
  created_at: z.string().optional(),
  user: xUserSchema.optional(),
  entities: z
    .object({
      urls: zEntityList(xUrlEntitySchema),
      media: zEntityList(xMediaEntitySchema),
    })
    .optional(),
  photos: z.array(xPhotoSchema).optional(),
  mediaDetails: z.array(xMediaDetailSchema).optional(),
  video: z
    .object({
      poster: z.string().optional(),
    })
    .optional(),
});

const xSyndicationTweetSchema = xBaseTweetSchema.extend({
  quoted_tweet: xBaseTweetSchema.optional(),
});

export type XSyndicationTweet = z.input<typeof xSyndicationTweetSchema>;
type XBaseTweet = z.input<typeof xBaseTweetSchema>;

interface XFetchResult {
  fetched: boolean;
  tweet?: XSyndicationTweet;
  post?: XPostData;
}

interface XCacheEntry {
  expiresAt: number;
  promise: Promise<XFetchResult>;
}

const xPostCache = new Map<string, XCacheEntry>();

function purgeExpiredCacheEntries(now: number) {
  for (const [key, entry] of xPostCache.entries()) {
    if (entry.expiresAt <= now) {
      xPostCache.delete(key);
    }
  }
}

/** 仅供单元测试清理内存缓存 */
export function clearXPostCacheForTest() {
  xPostCache.clear();
}

/** 计算 Twitter syndication 接口所需的 token 参数 */
export function computeSyndicationToken(tweetId: string): string {
  return ((Number(tweetId) / 1e15) * Math.PI)
    .toString(36)
    .replace(/(0+|\.)/g, "");
}

function normalizeXImageUrl(
  url: string | undefined,
  role: "media" | "avatar",
): string | undefined {
  if (!url) {
    return undefined;
  }
  const trimmed = url.trim();
  if (!isAllowedBookmarkUrl(trimmed)) {
    return undefined;
  }
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === "http:" && parsed.hostname.endsWith("twimg.com")) {
      parsed.protocol = "https:";
    }
    if (role === "avatar" && parsed.hostname === "pbs.twimg.com") {
      // 将 48px 缩略头像替换为更清晰的版本
      parsed.pathname = parsed.pathname.replace(
        /_normal(\.[a-z]+)$/i,
        "_200x200$1",
      );
    }
    if (
      role === "media" &&
      parsed.hostname === "pbs.twimg.com" &&
      parsed.pathname.startsWith("/media/")
    ) {
      const currentName = parsed.searchParams.get("name");
      if (!currentName || currentName === "small" || currentName === "medium") {
        parsed.searchParams.set("name", "large");
      }
    }
    return parsed.toString();
  } catch {
    return undefined;
  }
}

function normalizeMediaType(rawType: string | undefined): XPostMediaType {
  if (rawType === "video") {
    return "video";
  }
  if (rawType === "animated_gif") {
    return "animated_gif";
  }
  return "photo";
}

function extractMediaFromTweet(tweet: XBaseTweet): XPostMediaItem[] {
  const items: XPostMediaItem[] = [];
  const seenUrls = new Set<string>();

  const pushItem = (item: XPostMediaItem) => {
    if (seenUrls.has(item.url)) {
      return;
    }
    seenUrls.add(item.url);
    items.push(item);
  };

  if (tweet.mediaDetails && tweet.mediaDetails.length > 0) {
    for (const detail of tweet.mediaDetails) {
      const normalized = normalizeXImageUrl(detail.media_url_https, "media");
      if (!normalized) {
        continue;
      }
      pushItem({
        type: normalizeMediaType(detail.type),
        url: normalized,
        alt: detail.ext_alt_text?.trim() || undefined,
        width: detail.original_info?.width,
        height: detail.original_info?.height,
      });
    }
  }

  if (items.length === 0 && tweet.photos && tweet.photos.length > 0) {
    for (const photo of tweet.photos) {
      const normalized = normalizeXImageUrl(photo.url, "media");
      if (!normalized) {
        continue;
      }
      pushItem({
        type: "photo",
        url: normalized,
        width: photo.width,
        height: photo.height,
      });
    }
  }

  if (items.length === 0 && tweet.video?.poster) {
    const normalized = normalizeXImageUrl(tweet.video.poster, "media");
    if (normalized) {
      pushItem({
        type: "video",
        url: normalized,
      });
    }
  }

  return items;
}

function normalizeEntityList<T>(
  entities: T[] | Record<string, T | T[]> | undefined,
): T[] {
  if (!entities) {
    return [];
  }
  if (Array.isArray(entities)) {
    return entities;
  }
  return Object.values(entities).flat() as T[];
}

function buildTextAndParagraphs(tweet: XBaseTweet): {
  text: string;
  paragraphs: XPostParagraph[];
} {
  const rawText = decodeHtmlEntities(
    tweet.note_tweet?.text || tweet.text || "",
  );
  if (!rawText.trim()) {
    return { text: "", paragraphs: [] };
  }

  // 收集指向自身媒体附件的 t.co 短链并从正文移除，避免正文出现冗余链接
  const mediaShortUrls = new Set<string>();
  for (const media of tweet.mediaDetails ?? []) {
    if (media.url) {
      mediaShortUrls.add(media.url);
    }
  }
  for (const media of normalizeEntityList(tweet.entities?.media)) {
    if (media.url) {
      mediaShortUrls.add(media.url);
    }
  }

  const urlMap = new Map<string, { href: string; label: string }>();
  for (const entity of normalizeEntityList(tweet.entities?.urls)) {
    if (!entity.url) {
      continue;
    }
    const href = entity.expanded_url || entity.url;
    if (!isAllowedBookmarkUrl(href)) {
      continue;
    }
    urlMap.set(entity.url, {
      href,
      label: entity.display_url || href,
    });
  }

  let cleaned = rawText;
  for (const shortUrl of mediaShortUrls) {
    cleaned = cleaned.split(shortUrl).join("");
  }
  cleaned = cleaned.replace(/[ \t]+\n/g, "\n").trim();

  if (!cleaned) {
    return { text: "", paragraphs: [] };
  }

  const shortUrlKeys = [...urlMap.keys()].sort((a, b) => b.length - a.length);
  const splitBlockToSegments = (block: string): XPostInlineSegment[] => {
    if (shortUrlKeys.length === 0) {
      return [{ type: "text", text: block }];
    }
    const escapedKeys = shortUrlKeys.map((k) =>
      k.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"),
    );
    const pattern = new RegExp(`(${escapedKeys.join("|")})`, "g");
    const parts = block.split(pattern);
    const segments: XPostInlineSegment[] = [];
    for (const part of parts) {
      if (!part) {
        continue;
      }
      const mapped = urlMap.get(part);
      if (mapped) {
        segments.push({
          type: "link",
          text: mapped.label,
          href: mapped.href,
        });
      } else {
        segments.push({ type: "text", text: part });
      }
    }
    return segments;
  };

  const paragraphs: XPostParagraph[] = cleaned
    .split(/\n{2,}/)
    .map((block) => block.trim())
    .filter(Boolean)
    .map((block) => ({ segments: splitBlockToSegments(block) }));

  const text = paragraphs
    .map((p) => p.segments.map((s) => s.text).join(""))
    .join("\n\n")
    .trim();

  return { text, paragraphs };
}

function parseTweetDate(rawDate: string | undefined): string | undefined {
  if (!rawDate) {
    return undefined;
  }
  const date = new Date(rawDate);
  return Number.isNaN(date.getTime()) ? undefined : date.toISOString();
}

function buildCanonicalTweetUrl(
  tweetId: string,
  screenName?: string,
  fallbackUrl?: string,
): string {
  if (screenName) {
    return `https://x.com/${screenName}/status/${tweetId}`;
  }
  if (fallbackUrl && isAllowedBookmarkUrl(fallbackUrl)) {
    return fallbackUrl;
  }
  return `https://x.com/i/web/status/${tweetId}`;
}

/** 将 syndication JSON 载荷转换为 Karakeep 统一的 XPostData 结构 */
export function convertSyndicationTweetToXPost(
  tweet: XSyndicationTweet,
  originalUrl: string,
): XPostData | null {
  const tweetId = tweet.id_str || extractXStatusId(originalUrl);
  if (!tweetId) {
    return null;
  }

  const { text, paragraphs } = buildTextAndParagraphs(tweet);
  const media = extractMediaFromTweet(tweet);

  let quotedPost: XPostQuotedData | undefined;
  if (tweet.quoted_tweet) {
    const quoted = tweet.quoted_tweet;
    const quotedContent = buildTextAndParagraphs(quoted);
    const quotedMedia = extractMediaFromTweet(quoted);
    const quotedId = quoted.id_str;
    if (quotedContent.text || quotedMedia.length > 0) {
      quotedPost = {
        tweetId: quotedId,
        authorName: quoted.user?.name?.trim() || undefined,
        authorHandle: quoted.user?.screen_name?.trim() || undefined,
        avatarUrl: normalizeXImageUrl(
          quoted.user?.profile_image_url_https,
          "avatar",
        ),
        publishedAt: parseTweetDate(quoted.created_at),
        originalUrl: quotedId
          ? buildCanonicalTweetUrl(quotedId, quoted.user?.screen_name)
          : undefined,
        text: quotedContent.text,
        paragraphs:
          quotedContent.paragraphs.length > 0
            ? quotedContent.paragraphs
            : undefined,
        media: quotedMedia,
      };
    }
  }

  if (!text && media.length === 0 && !quotedPost) {
    return null;
  }

  const screenName = tweet.user?.screen_name?.trim() || undefined;
  return {
    tweetId,
    authorName: tweet.user?.name?.trim() || undefined,
    authorHandle: screenName,
    avatarUrl: normalizeXImageUrl(
      tweet.user?.profile_image_url_https,
      "avatar",
    ),
    publishedAt: parseTweetDate(tweet.created_at),
    originalUrl: isAllowedBookmarkUrl(originalUrl)
      ? originalUrl
      : buildCanonicalTweetUrl(tweetId, screenName),
    text,
    paragraphs: paragraphs.length > 0 ? paragraphs : undefined,
    media,
    quotedPost,
    source: "x-adapter",
  };
}

function buildPostTitle(post: XPostData): string | undefined {
  const authorLabel = post.authorName
    ? post.authorHandle
      ? `${post.authorName} (@${post.authorHandle})`
      : post.authorName
    : post.authorHandle
      ? `@${post.authorHandle}`
      : "X";
  const snippet = post.text.replace(/\s+/g, " ").trim();
  if (!snippet) {
    return `${authorLabel} on X`;
  }
  const full = `${authorLabel} on X: "${snippet}"`;
  return full.length > X_TITLE_MAX_LENGTH
    ? `${full.slice(0, X_TITLE_MAX_LENGTH - 1).trimEnd()}…`
    : full;
}

function extractPrimaryImageFromPost(post: XPostData): string | undefined {
  return post.media[0]?.url ?? post.quotedPost?.media[0]?.url;
}

/** 拉取并缓存 X 帖子公开 syndication 数据 */
export async function fetchXPostData(url: string): Promise<XFetchResult> {
  const tweetId = extractXStatusId(url);
  if (!tweetId) {
    return { fetched: false };
  }

  const now = Date.now();
  purgeExpiredCacheEntries(now);

  const cached = xPostCache.get(tweetId);
  if (cached && cached.expiresAt > now) {
    return cached.promise;
  }

  const promise = (async (): Promise<XFetchResult> => {
    const apiUrl = `${X_SYNDICATION_ENDPOINT}?id=${encodeURIComponent(tweetId)}&lang=en&token=${encodeURIComponent(computeSyndicationToken(tweetId))}`;
    let response;
    try {
      response = await fetchWithProxy(apiUrl, {
        headers: { accept: "application/json" },
      });
    } catch (error) {
      logger.warn(
        `[MetascraperX] Failed to fetch X syndication data for tweet ${tweetId}`,
        error,
      );
      return { fetched: false };
    }

    if (!response.ok) {
      logger.warn(
        `[MetascraperX] X syndication request failed for tweet ${tweetId} with status ${response.status}`,
      );
      return { fetched: false };
    }

    let payload: unknown;
    try {
      payload = await response.json();
    } catch (error) {
      logger.warn(
        `[MetascraperX] Failed to parse X syndication JSON for tweet ${tweetId}`,
        error,
      );
      return { fetched: false };
    }

    const parsed = xSyndicationTweetSchema.safeParse(payload);
    if (!parsed.success) {
      logger.warn(
        `[MetascraperX] X syndication schema validation failed for tweet ${tweetId}`,
        parsed.error,
      );
      return { fetched: false };
    }

    const post = convertSyndicationTweetToXPost(parsed.data, url);
    return {
      fetched: true,
      tweet: parsed.data,
      post: post ?? undefined,
    };
  })();

  xPostCache.set(tweetId, {
    promise,
    expiresAt: now + X_CACHE_TTL_MS,
  });

  return promise;
}

/** before-date 槽位规则：优先返回 X 帖子的原始发布时间 */
export function createXDatePublishedRule(): Rules {
  return {
    pkgName: "karakeep-x-date",
    datePublished: (async ({ url }: { url: string }) => {
      const result = await fetchXPostData(url);
      return result.post?.publishedAt;
    }) as unknown as RulesOptions,
  };
}

/** after-date 槽位规则：从 X 适配器提取帖子标题、正文摘要、作者、发布者与首图 */
export function createXMetadataRules(): Rules {
  return {
    pkgName: "karakeep-x",
    title: (async ({ url }: { url: string }) => {
      const result = await fetchXPostData(url);
      return result.post ? buildPostTitle(result.post) : undefined;
    }) as unknown as RulesOptions,
    description: (async ({ url }: { url: string }) => {
      const result = await fetchXPostData(url);
      return result.post?.text || undefined;
    }) as unknown as RulesOptions,
    author: (async ({ url }: { url: string }) => {
      const result = await fetchXPostData(url);
      if (!result.post) {
        return undefined;
      }
      return (
        result.post.authorName ||
        (result.post.authorHandle ? `@${result.post.authorHandle}` : undefined)
      );
    }) as unknown as RulesOptions,
    publisher: (async ({ url }: { url: string }) => {
      const result = await fetchXPostData(url);
      return result.post ? "X" : undefined;
    }) as unknown as RulesOptions,
    image: (async ({ url }: { url: string }) => {
      const result = await fetchXPostData(url);
      if (!result.post) {
        return undefined;
      }
      return extractPrimaryImageFromPost(result.post);
    }) as unknown as RulesOptions,
  };
}

/** 供 SiteAdapter.provideContent 调用，返回可经 DOMPurify 清洗与本地资产重写的语义化帖子 HTML */
export async function getXPostContent(url: string): Promise<string | null> {
  const result = await fetchXPostData(url);
  if (!result.post) {
    return null;
  }
  return renderXPostToHtml(result.post);
}
