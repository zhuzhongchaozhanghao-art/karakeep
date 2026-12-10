import { describe, expect, it, vi } from "vitest";

import { ASSET_TYPES } from "@karakeep/shared/assetdb";
import {
  parseXPostFromHtml,
  renderXPostToHtml,
  X_MEDIA_ASSET_FILENAME_PREFIX,
} from "@karakeep/shared/utils/xPost";

import { localizeXPostHtmlMedia } from "./xMedia";

describe("localizeXPostHtmlMedia", () => {
  it("downloads X post images to local assets, rewrites URLs, and removes unlocalized remote images", async () => {
    const html = renderXPostToHtml({
      tweetId: "123456",
      authorName: "Alice",
      authorHandle: "alice",
      avatarUrl: "https://pbs.twimg.com/profile_images/1/avatar_200x200.jpg",
      originalUrl: "https://x.com/alice/status/123456",
      text: "Post with media",
      media: [
        {
          type: "photo",
          url: "https://pbs.twimg.com/media/ok1.png?name=large",
          alt: "Valid PNG",
        },
        {
          type: "photo",
          url: "https://pbs.twimg.com/media/svg-bad.svg",
          alt: "Unsupported SVG",
        },
        {
          type: "photo",
          url: "https://pbs.twimg.com/media/download-fail.jpg",
          alt: "Failed download",
        },
      ],
    });

    const downloadImage = vi.fn(async (url: string) => {
      if (url.includes("avatar")) {
        return {
          image: Buffer.from("avatar-bytes"),
          contentType: ASSET_TYPES.IMAGE_JPEG,
        };
      }
      if (url.includes("ok1.png")) {
        return {
          image: Buffer.from("png-bytes"),
          contentType: ASSET_TYPES.IMAGE_PNG,
        };
      }
      if (url.includes("svg-bad")) {
        return {
          image: Buffer.from("<svg/>"),
          contentType: "image/svg+xml",
        };
      }
      return null;
    });

    let counter = 0;
    const saveImageAsset = vi.fn(async () => `asset-${++counter}`);

    const result = await localizeXPostHtmlMedia(html, {
      downloadImage,
      saveImageAsset,
    });

    expect(result.localized).toBe(true);
    expect(result.savedAssets).toHaveLength(2);
    expect(result.savedAssets[0]).toMatchObject({
      assetId: "asset-1",
      contentType: ASSET_TYPES.IMAGE_JPEG,
    });
    expect(
      result.savedAssets[0].fileName.startsWith(X_MEDIA_ASSET_FILENAME_PREFIX),
    ).toBe(true);
    expect(result.savedAssets[1]).toMatchObject({
      assetId: "asset-2",
      contentType: ASSET_TYPES.IMAGE_PNG,
    });
    expect(result.htmlContent).not.toContain("pbs.twimg.com");

    const parsed = parseXPostFromHtml(result.htmlContent);
    expect(parsed?.avatarUrl).toBe("/api/assets/asset-1");
    expect(parsed?.media).toEqual([
      { type: "photo", url: "/api/assets/asset-2", alt: "Valid PNG" },
    ]);
  });

  it("leaves non-X HTML untouched", async () => {
    const html =
      "<article><p>Normal article</p><img src='https://example.com/a.jpg'></article>";
    const downloadImage = vi.fn();
    const saveImageAsset = vi.fn();

    const result = await localizeXPostHtmlMedia(html, {
      downloadImage,
      saveImageAsset,
    });

    expect(result.localized).toBe(false);
    expect(result.htmlContent).toBe(html);
    expect(downloadImage).not.toHaveBeenCalled();
    expect(saveImageAsset).not.toHaveBeenCalled();
  });
});
