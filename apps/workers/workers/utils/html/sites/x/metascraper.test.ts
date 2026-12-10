import { beforeEach, describe, expect, it, vi } from "vitest";

import {
  extractXPostRemoteImageUrls,
  parseXPostFromHtml,
  rewriteXPostMediaUrls,
} from "@karakeep/shared/utils/xPost";

import { sanitizeProvidedContent } from "../../readableContent";
import {
  clearXPostCacheForTest,
  convertSyndicationTweetToXPost,
  createXDatePublishedRule,
  createXMetadataRules,
  getXPostContent,
} from "./metascraper";

const mocks = vi.hoisted(() => ({
  fetchWithProxy: vi.fn(),
}));

vi.mock("../../../../../network", () => ({
  fetchWithProxy: mocks.fetchWithProxy,
}));

const SAMPLE_TWEET_URL = "https://x.com/karakeep/status/1900000000000000001";

const SAMPLE_SYNDICATION_RESPONSE = {
  id_str: "1900000000000000001",
  text: "Short preview https://t.co/docLink https://t.co/mediaLink",
  note_tweet: {
    text: "Full long post text with link https://t.co/docLink\n\nSecond paragraph https://t.co/mediaLink",
  },
  created_at: "2026-02-01T08:30:00.000Z",
  user: {
    name: "Karakeep",
    screen_name: "karakeep",
    profile_image_url_https:
      "https://pbs.twimg.com/profile_images/1/logo_normal.png",
  },
  entities: {
    // 模拟 Twitter syndication 偶发的对象桶形态
    urls: {
      "0": {
        url: "https://t.co/docLink",
        expanded_url: "https://docs.karakeep.app/guide",
        display_url: "docs.karakeep.app/guide",
      },
    },
    media: [
      {
        url: "https://t.co/mediaLink",
        media_url_https: "https://pbs.twimg.com/media/pic1.jpg",
        type: "photo",
      },
    ],
  },
  mediaDetails: [
    {
      type: "photo",
      url: "https://t.co/mediaLink",
      media_url_https: "https://pbs.twimg.com/media/pic1.jpg",
      ext_alt_text: "Dashboard screenshot",
      original_info: { width: 1600, height: 900 },
    },
    {
      type: "photo",
      url: "https://t.co/mediaLink",
      media_url_https: "https://pbs.twimg.com/media/pic2.png?name=small",
      ext_alt_text: "Mobile preview",
      original_info: { width: 800, height: 1200 },
    },
  ],
  quoted_tweet: {
    id_str: "1890000000000000002",
    text: "Original announcement",
    created_at: "2026-01-31T10:00:00.000Z",
    user: {
      name: "Maintainer",
      screen_name: "maintainer",
    },
    photos: [
      {
        url: "https://pbs.twimg.com/media/quoted1.jpg",
        width: 1000,
        height: 600,
      },
    ],
  },
};

describe("X site adapter", () => {
  beforeEach(() => {
    clearXPostCacheForTest();
    mocks.fetchWithProxy.mockReset();
  });

  it("converts syndication payload including note_tweet, multi-photo, object entities, and quoted tweet", () => {
    const post = convertSyndicationTweetToXPost(
      SAMPLE_SYNDICATION_RESPONSE,
      SAMPLE_TWEET_URL,
    );
    expect(post).not.toBeNull();
    expect(post?.authorName).toBe("Karakeep");
    expect(post?.authorHandle).toBe("karakeep");
    expect(post?.avatarUrl).toBe(
      "https://pbs.twimg.com/profile_images/1/logo_200x200.png",
    );
    expect(post?.text).toBe(
      "Full long post text with link docs.karakeep.app/guide\n\nSecond paragraph",
    );
    expect(post?.media).toEqual([
      {
        type: "photo",
        url: "https://pbs.twimg.com/media/pic1.jpg?name=large",
        alt: "Dashboard screenshot",
        width: 1600,
        height: 900,
      },
      {
        type: "photo",
        url: "https://pbs.twimg.com/media/pic2.png?name=large",
        alt: "Mobile preview",
        width: 800,
        height: 1200,
      },
    ]);
    expect(post?.quotedPost?.authorHandle).toBe("maintainer");
    expect(post?.quotedPost?.media[0]?.url).toBe(
      "https://pbs.twimg.com/media/quoted1.jpg?name=large",
    );
  });

  it("provides metadata and DOMPurify-safe HTML that round-trips after media localization", async () => {
    mocks.fetchWithProxy.mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => SAMPLE_SYNDICATION_RESPONSE,
    });

    const dateRule = createXDatePublishedRule();
    const metaRules = createXMetadataRules();

    const datePublished = await (
      dateRule.datePublished as unknown as (ctx: {
        url: string;
      }) => Promise<string | undefined>
    )({ url: SAMPLE_TWEET_URL });
    const title = await (
      metaRules.title as unknown as (ctx: {
        url: string;
      }) => Promise<string | undefined>
    )({ url: SAMPLE_TWEET_URL });
    const image = await (
      metaRules.image as unknown as (ctx: {
        url: string;
      }) => Promise<string | undefined>
    )({ url: SAMPLE_TWEET_URL });
    const providedHtml = await getXPostContent(SAMPLE_TWEET_URL);

    // 同一 URL 的多次读取应命中内存缓存，仅发起一次网络请求
    expect(mocks.fetchWithProxy).toHaveBeenCalledTimes(1);
    expect(datePublished).toBe("2026-02-01T08:30:00.000Z");
    expect(title).toContain("Karakeep (@karakeep) on X:");
    expect(image).toBe("https://pbs.twimg.com/media/pic1.jpg?name=large");
    expect(providedHtml).not.toBeNull();

    // 验证真实 DOMPurify 清洗不会破坏结构化 X 帖子标记与媒体节点
    const sanitized = sanitizeProvidedContent(
      providedHtml!,
      "<html><body></body></html>",
      SAMPLE_TWEET_URL,
    );
    const remoteUrls = extractXPostRemoteImageUrls(
      sanitized.readableContent.content,
    );
    expect(remoteUrls).toHaveLength(4);

    const localizedHtml = rewriteXPostMediaUrls(
      sanitized.readableContent.content,
      new Map(remoteUrls.map((url, idx) => [url, `/api/assets/local-${idx}`])),
    );

    const parsed = parseXPostFromHtml(localizedHtml);
    expect(parsed).not.toBeNull();
    expect(parsed?.avatarUrl).toBe("/api/assets/local-0");
    expect(parsed?.media.map((m) => m.url)).toEqual([
      "/api/assets/local-1",
      "/api/assets/local-2",
    ]);
    expect(parsed?.quotedPost?.media.map((m) => m.url)).toEqual([
      "/api/assets/local-3",
    ]);
  });

  it("returns null gracefully when syndication endpoint fails", async () => {
    mocks.fetchWithProxy.mockResolvedValue({
      ok: false,
      status: 404,
    });

    const content = await getXPostContent(SAMPLE_TWEET_URL);
    expect(content).toBeNull();
  });
});
