// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { ZBookmark } from "@karakeep/shared/types/bookmarks";
import { BookmarkTypes } from "@karakeep/shared/types/bookmarks";
import { renderXPostToHtml } from "@karakeep/shared/utils/xPost";

import { xRenderer } from "./XRenderer";

const mocks = vi.hoisted(() => ({
  queryData: null as string | null | undefined,
  isPending: false,
  tweetRenderSpy: vi.fn(),
}));

vi.mock("@karakeep/shared-react/trpc", () => ({
  useTRPC: () => ({
    bookmarks: {
      getBookmark: {
        queryOptions: (input: unknown, opts?: unknown) => ({
          queryKey: ["bookmarks.getBookmark", input],
          ...(opts as Record<string, unknown>),
        }),
      },
    },
  }),
}));

vi.mock("@tanstack/react-query", () => ({
  useQuery: () => ({
    data: mocks.queryData,
    isPending: mocks.isPending,
  }),
}));

vi.mock("@/lib/i18n/client", () => ({
  useTranslation: () => ({
    t: (key: string, params?: Record<string, unknown>) => {
      if (params && "index" in params) {
        return `${key}:${params.index}`;
      }
      return key;
    },
    i18n: { language: "en" },
  }),
}));

vi.mock("react-tweet", () => ({
  Tweet: ({ id }: { id: string }) => {
    mocks.tweetRenderSpy(id);
    return <div data-testid="remote-react-tweet">remote-tweet-{id}</div>;
  },
}));

function makeXBookmark(
  overrides: Partial<
    Extract<ZBookmark["content"], { type: BookmarkTypes.LINK }>
  > = {},
  assets: ZBookmark["assets"] = [],
): ZBookmark {
  return {
    id: "bm-x-1",
    createdAt: new Date("2026-02-01T00:00:00.000Z"),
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
      url: "https://x.com/alice/status/1900000000000000001",
      title: null,
      description: null,
      imageUrl: "https://pbs.twimg.com/media/remote-must-not-render.jpg",
      imageAssetId: null,
      screenshotAssetId: null,
      pdfAssetId: null,
      fullPageArchiveAssetId: null,
      precrawledArchiveAssetId: null,
      videoAssetId: null,
      favicon: null,
      htmlContent: null,
      contentAssetId: null,
      readerViewStatus: "readable",
      readerViewScore: 80,
      preferredPreview: null,
      crawledAt: new Date("2026-02-01T00:01:00.000Z"),
      crawlStatus: "success",
      author: null,
      publisher: "X",
      datePublished: new Date("2026-02-01T08:00:00.000Z"),
      dateModified: null,
      ...overrides,
    },
  };
}

describe("XRenderer", () => {
  beforeEach(() => {
    mocks.queryData = null;
    mocks.isPending = false;
    mocks.tweetRenderSpy.mockClear();
  });

  afterEach(() => {
    cleanup();
  });

  it("prioritizes local X adapter content & local asset images, opens local lightbox on image click, and keeps a separate original post link", () => {
    const localHtml = renderXPostToHtml({
      tweetId: "1900000000000000001",
      authorName: "Alice",
      authorHandle: "alice",
      avatarUrl: "/api/assets/avatar-local-1",
      publishedAt: "2026-02-01T08:00:00.000Z",
      originalUrl: "https://x.com/alice/status/1900000000000000001",
      text: "Local first X preview body",
      media: [
        {
          type: "photo",
          url: "/api/assets/photo-local-1",
          alt: "First local photo",
        },
        {
          type: "photo",
          url: "/api/assets/photo-local-2",
          alt: "Second local photo",
        },
      ],
      quotedPost: {
        tweetId: "1890000000000000002",
        authorName: "Bob",
        authorHandle: "bob",
        originalUrl: "https://x.com/bob/status/1890000000000000002",
        text: "Quoted local body",
        media: [
          {
            type: "photo",
            url: "/api/assets/quoted-local-1",
            alt: "Quoted local photo",
          },
        ],
      },
    });

    mocks.queryData = localHtml;
    const Component = xRenderer.component;
    const bookmark = makeXBookmark();

    const { container } = render(<Component bookmark={bookmark} />);

    // 优先展示本地帖子内容，不调用远端 react-tweet
    expect(screen.getByText("Local first X preview body")).toBeTruthy();
    expect(screen.getByText("Quoted local body")).toBeTruthy();
    expect(mocks.tweetRenderSpy).not.toHaveBeenCalled();

    // 所有 <img> 都必须使用本地 /api/assets/ URL，且不包裹在跳转原帖的 <a> 中
    const images = Array.from(container.querySelectorAll("img"));
    expect(images.length).toBeGreaterThanOrEqual(4);
    for (const img of images) {
      expect(img.getAttribute("src")).toMatch(/^\/api\/assets\//);
      expect(img.closest("a")).toBeNull();
    }

    // 保留单独的打开原帖入口
    const originalLink = screen.getByRole("link", {
      name: "preview.x.open_original_post",
    });
    expect(originalLink.getAttribute("href")).toBe(
      "https://x.com/alice/status/1900000000000000001",
    );
    expect(originalLink.getAttribute("target")).toBe("_blank");

    // 点击图片仅打开本地灯箱预览，不跳转原帖
    const firstPhotoBtn = screen.getByRole("button", {
      name: "First local photo",
    });
    fireEvent.click(firstPhotoBtn);

    const dialog = screen.getByRole("dialog");
    expect(dialog).toBeTruthy();
    const lightboxImg = dialog.querySelector("img");
    expect(lightboxImg?.getAttribute("src")).toBe("/api/assets/photo-local-1");

    // 可在本地灯箱内切换到下一张本地图片，且灯箱内的链接仅指向本地资产
    const nextBtn = screen.getByRole("button", {
      name: "preview.x.next_image",
    });
    fireEvent.click(nextBtn);
    expect(dialog.querySelector("img")?.getAttribute("src")).toBe(
      "/api/assets/photo-local-2",
    );
    const localAssetLink = screen.getByRole("link", {
      name: "preview.x.open_asset_in_new_tab",
    });
    expect(localAssetLink.getAttribute("href")).toBe(
      "/api/assets/photo-local-2",
    );

    // 关闭灯箱后恢复展示主卡片
    fireEvent.click(screen.getByRole("button", { name: "Close" }));
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("never renders remote imageUrl in local fallback mode and uses local imageAssetId & videoAssetId", () => {
    const Component = xRenderer.component;
    const bookmark = makeXBookmark({
      description: "Fallback local description",
      imageUrl: "https://pbs.twimg.com/media/remote-forbidden.jpg",
      imageAssetId: "banner-local-1",
      videoAssetId: "video-local-1",
    });

    const { container } = render(<Component bookmark={bookmark} />);

    expect(screen.getByText("Fallback local description")).toBeTruthy();
    expect(mocks.tweetRenderSpy).not.toHaveBeenCalled();

    const imgs = Array.from(container.querySelectorAll("img"));
    expect(imgs).toHaveLength(1);
    expect(imgs[0].getAttribute("src")).toBe("/api/assets/banner-local-1");

    const videoSource = container.querySelector("video source");
    expect(videoSource?.getAttribute("src")).toBe("/api/assets/video-local-1");
  });

  it("shows local-unavailable notice with standalone original link and only loads remote embed when explicitly requested", () => {
    const Component = xRenderer.component;
    const bookmark = makeXBookmark({
      title: "X",
      description: null,
      imageAssetId: null,
      videoAssetId: null,
    });

    render(<Component bookmark={bookmark} />);

    expect(screen.getByText("preview.x.no_local_content_title")).toBeTruthy();
    expect(mocks.tweetRenderSpy).not.toHaveBeenCalled();

    const originalLink = screen.getByRole("link", {
      name: "preview.x.open_original_post",
    });
    expect(originalLink.getAttribute("href")).toBe(
      "https://x.com/alice/status/1900000000000000001",
    );

    const loadEmbedBtn = screen.getByRole("button", {
      name: "preview.x.load_live_embed",
    });
    fireEvent.click(loadEmbedBtn);
    expect(mocks.tweetRenderSpy).toHaveBeenCalledWith("1900000000000000001");
    expect(screen.getByTestId("remote-react-tweet")).toBeTruthy();
  });
});
