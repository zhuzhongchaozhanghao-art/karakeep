import { describe, expect, it } from "vitest";

import type { ZBookmark } from "../types/bookmarks";
import type { XPostData } from "./xPost";
import { BookmarkTypes } from "../types/bookmarks";
import {
  buildLocalFallbackXPost,
  extractXHandleFromUrl,
  extractXPostRemoteImageUrls,
  extractXStatusId,
  hasXPostMarkup,
  isLocalAssetUrl,
  isXStatusUrl,
  parseXPostFromHtml,
  renderXPostToHtml,
  rewriteXPostMediaUrls,
} from "./xPost";

function makeLinkBookmark(
  overrides: Partial<
    Extract<ZBookmark["content"], { type: BookmarkTypes.LINK }>
  > = {},
  assets: ZBookmark["assets"] = [],
): ZBookmark {
  return {
    id: "bm-1",
    createdAt: new Date("2026-01-01T00:00:00.000Z"),
    modifiedAt: null,
    title: null,
    archived: false,
    favourited: false,
    taggingStatus: "success",
    summarizationStatus: "success",
    embeddingStatus: "success",
    note: null,
    summary: null,
    source: "web",
    userId: "user-1",
    tags: [],
    assets,
    content: {
      type: BookmarkTypes.LINK,
      url: "https://x.com/alice/status/1899999999999999999",
      title: null,
      description: null,
      imageUrl: null,
      imageAssetId: null,
      screenshotAssetId: null,
      pdfAssetId: null,
      fullPageArchiveAssetId: null,
      precrawledArchiveAssetId: null,
      videoAssetId: null,
      favicon: null,
      htmlContent: null,
      contentAssetId: null,
      readerViewStatus: null,
      readerViewScore: null,
      preferredPreview: null,
      crawledAt: new Date("2026-01-01T00:01:00.000Z"),
      crawlStatus: "success",
      author: null,
      publisher: null,
      datePublished: null,
      dateModified: null,
      ...overrides,
    },
  };
}

describe("xPost utilities", () => {
  it("extracts status IDs and handles across X/Twitter URL formats", () => {
    expect(extractXStatusId("https://x.com/alice/status/123456789")).toBe(
      "123456789",
    );
    expect(
      extractXStatusId(
        "https://mobile.twitter.com/bob_1/statuses/98765/photo/1",
      ),
    ).toBe("98765");
    expect(extractXStatusId("https://x.com/i/web/status/555666")).toBe(
      "555666",
    );
    expect(
      extractXStatusId(
        "https://x.com/i/flow/login?redirect_after_login=%2Falice%2Fstatus%2F777888",
      ),
    ).toBe("777888");
    expect(extractXStatusId("https://example.com/alice/status/123")).toBeNull();
    expect(isXStatusUrl("https://x.com/alice")).toBe(false);

    expect(extractXHandleFromUrl("https://x.com/alice/status/123")).toBe(
      "alice",
    );
    expect(extractXHandleFromUrl("https://x.com/i/web/status/123")).toBeNull();
  });

  it("strictly validates local asset URLs", () => {
    expect(isLocalAssetUrl("/api/assets/asset_123-abc")).toBe(true);
    expect(isLocalAssetUrl("https://pbs.twimg.com/media/abc.jpg")).toBe(false);
    expect(isLocalAssetUrl("//evil.example/api/assets/abc")).toBe(false);
    expect(isLocalAssetUrl("data:image/png;base64,AAAA")).toBe(false);
    expect(isLocalAssetUrl("javascript:alert(1)")).toBe(false);
    expect(isLocalAssetUrl("/api/assets/../secret")).toBe(false);
    expect(isLocalAssetUrl(null)).toBe(false);
  });

  it("serializes, localizes media URLs, strips failed remote images, and parses back cleanly", () => {
    const post: XPostData = {
      tweetId: "1899999999999999999",
      authorName: "Alice",
      authorHandle: "alice",
      avatarUrl: "https://pbs.twimg.com/profile_images/1/avatar_200x200.jpg",
      publishedAt: "2026-01-01T12:00:00.000Z",
      originalUrl: "https://x.com/alice/status/1899999999999999999",
      text: "Hello Karakeep\n\nCheck example.com",
      paragraphs: [
        { segments: [{ type: "text", text: "Hello Karakeep" }] },
        {
          segments: [
            { type: "text", text: "Check " },
            { type: "link", text: "example.com", href: "https://example.com" },
          ],
        },
      ],
      media: [
        {
          type: "photo",
          url: "https://pbs.twimg.com/media/photo1.jpg?name=large",
          alt: "First photo",
          width: 1200,
          height: 800,
        },
        {
          type: "photo",
          url: "https://pbs.twimg.com/media/photo2-failed.jpg?name=large",
          alt: "Failed photo",
        },
      ],
      quotedPost: {
        tweetId: "1888888888888888888",
        authorName: "Bob",
        authorHandle: "bob",
        originalUrl: "https://x.com/bob/status/1888888888888888888",
        text: "Quoted content",
        media: [
          {
            type: "photo",
            url: "https://pbs.twimg.com/media/quoted.png?name=large",
            alt: "Quoted image",
          },
        ],
      },
    };

    const rawHtml = renderXPostToHtml(post);
    expect(hasXPostMarkup(rawHtml)).toBe(true);

    const remoteUrls = extractXPostRemoteImageUrls(rawHtml);
    expect(remoteUrls).toEqual([
      "https://pbs.twimg.com/profile_images/1/avatar_200x200.jpg",
      "https://pbs.twimg.com/media/photo1.jpg?name=large",
      "https://pbs.twimg.com/media/photo2-failed.jpg?name=large",
      "https://pbs.twimg.com/media/quoted.png?name=large",
    ]);

    const localizedHtml = rewriteXPostMediaUrls(
      rawHtml,
      new Map([
        [
          "https://pbs.twimg.com/profile_images/1/avatar_200x200.jpg",
          "/api/assets/avatar-1",
        ],
        [
          "https://pbs.twimg.com/media/photo1.jpg?name=large",
          "/api/assets/media-1",
        ],
        [
          "https://pbs.twimg.com/media/quoted.png?name=large",
          "/api/assets/quoted-1",
        ],
      ]),
    );

    expect(localizedHtml).not.toContain("pbs.twimg.com");
    expect(localizedHtml).toContain("/api/assets/avatar-1");
    expect(localizedHtml).toContain("/api/assets/media-1");
    expect(localizedHtml).toContain("/api/assets/quoted-1");

    const parsed = parseXPostFromHtml(localizedHtml);
    expect(parsed).not.toBeNull();
    expect(parsed?.authorName).toBe("Alice");
    expect(parsed?.authorHandle).toBe("alice");
    expect(parsed?.avatarUrl).toBe("/api/assets/avatar-1");
    expect(parsed?.text).toBe("Hello Karakeep\n\nCheck example.com");
    expect(parsed?.paragraphs?.[1]?.segments[1]).toEqual({
      type: "link",
      text: "example.com",
      href: "https://example.com",
    });
    expect(parsed?.media).toEqual([
      {
        type: "photo",
        url: "/api/assets/media-1",
        alt: "First photo",
        width: 1200,
        height: 800,
      },
    ]);
    expect(parsed?.quotedPost?.authorHandle).toBe("bob");
    expect(parsed?.quotedPost?.media).toEqual([
      {
        type: "photo",
        url: "/api/assets/quoted-1",
        alt: "Quoted image",
      },
    ]);
  });

  it("drops any non-local image URL during parseXPostFromHtml", () => {
    const htmlWithRemoteImg = `<article data-karakeep-x-post="1" data-tweet-id="123" data-original-url="https://x.com/a/status/123">
      <header data-x-section="author"><img src="https://pbs.twimg.com/avatar.jpg" alt="A"></header>
      <div data-x-section="text"><p>Text</p></div>
      <div data-x-section="media">
        <figure data-x-media="photo"><img src="https://pbs.twimg.com/remote.jpg" alt="remote"></figure>
        <figure data-x-media="photo"><img src="/api/assets/local-1" alt="local"></figure>
      </div>
    </article>`;

    const parsed = parseXPostFromHtml(htmlWithRemoteImg);
    expect(parsed?.avatarUrl).toBeUndefined();
    expect(parsed?.media).toEqual([
      { type: "photo", url: "/api/assets/local-1", alt: "local" },
    ]);
  });

  it("builds local fallback without ever using remote imageUrl", () => {
    const remoteOnlyBookmark = makeLinkBookmark({
      title: "X",
      imageUrl: "https://pbs.twimg.com/media/should-not-use.jpg",
    });
    expect(buildLocalFallbackXPost(remoteOnlyBookmark, null)).toBeNull();

    const localFallbackBookmark = makeLinkBookmark({
      author: "Alice",
      description: "Saved description locally",
      imageUrl: "https://pbs.twimg.com/media/remote.jpg",
      imageAssetId: "banner-asset-1",
    });
    const fallback = buildLocalFallbackXPost(localFallbackBookmark, null);
    expect(fallback).not.toBeNull();
    expect(fallback?.source).toBe("bookmark-fallback");
    expect(fallback?.text).toBe("Saved description locally");
    expect(fallback?.media).toEqual([
      { type: "photo", url: "/api/assets/banner-asset-1" },
    ]);
  });
});
