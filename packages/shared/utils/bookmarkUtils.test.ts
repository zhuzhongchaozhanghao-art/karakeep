import { describe, expect, it } from "vitest";

import type { ZBookmark } from "../types/bookmarks";
import { BookmarkTypes } from "../types/bookmarks";
import {
  getBookmarkDisplayTitle,
  getBookmarkLinkAssetIdOrUrl,
  getBookmarkRefreshInterval,
  getTextDisplayTitle,
} from "./bookmarkUtils";

describe.each([
  ["LINUX DO", "https://linux.do/t/topic/3291013"],
  ["Linux.SB", "https://linux.sb/topic/37232?foo=bar#post-37232"],
])("getBookmarkLinkAssetIdOrUrl for %s", (_site, url) => {
  const link = {
    type: BookmarkTypes.LINK as const,
    url,
    screenshotAssetId: "screenshot",
    imageUrl: "https://cdn3.ldstatic.com/original/post.png",
  };

  it("uses the cached opening post image", () => {
    expect(
      getBookmarkLinkAssetIdOrUrl({ ...link, imageAssetId: "banner" }),
    ).toEqual({
      assetId: "banner",
      localAsset: true,
    });
  });

  it.each([link.imageUrl, null])(
    "shows no cover without a cached image, with imageUrl %s",
    (imageUrl) => {
      expect(getBookmarkLinkAssetIdOrUrl({ ...link, imageUrl })).toBeNull();
    },
  );

  it("uses the screenshot fallback for other links", () => {
    expect(
      getBookmarkLinkAssetIdOrUrl({
        ...link,
        url: "https://example.com/t/topic/3291013",
      }),
    ).toEqual({
      assetId: "screenshot",
      localAsset: true,
    });
  });
});

describe("getTextDisplayTitle", () => {
  it("uses the first non-empty line", () => {
    expect(getTextDisplayTitle("\n\n  \nFirst line\nSecond line")).toBe(
      "First line",
    );
  });

  it.each([
    ["# Heading", "Heading"],
    ["### Sub heading", "Sub heading"],
    ["> quoted", "quoted"],
    ["- item", "item"],
    ["* item", "item"],
    ["1. item", "item"],
    ["- [ ] todo", "todo"],
    ["- [x] done", "done"],
    ["**bold** and *italic*", "bold and italic"],
    ["__bold__ and _italic_", "bold and italic"],
    ["some `code` here", "some code here"],
    ["~~gone~~ kept", "gone kept"],
    ["[a link](https://example.com) here", "a link here"],
    ["![alt text](https://example.com/a.png)", "alt text"],
  ])("strips markers from %s", (input, expected) => {
    expect(getTextDisplayTitle(input)).toBe(expected);
  });

  it("leaves underscores and asterisks inside words alone", () => {
    expect(getTextDisplayTitle("snake_case_name and 2*3*4")).toBe(
      "snake_case_name and 2*3*4",
    );
  });

  it("skips fences and horizontal rules", () => {
    expect(getTextDisplayTitle("```ts\nconst a = 1;\n```")).toBe(
      "const a = 1;",
    );
    expect(getTextDisplayTitle("---\nAfter the rule")).toBe("After the rule");
  });

  it("truncates long lines with an ellipsis", () => {
    expect(getTextDisplayTitle("a".repeat(200), 10)).toBe(`${"a".repeat(10)}…`);
  });

  it("returns null when there's no text", () => {
    expect(getTextDisplayTitle("")).toBeNull();
    expect(getTextDisplayTitle("  \n\n---\n")).toBeNull();
  });
});

describe("getBookmarkDisplayTitle", () => {
  const withContent = (content: unknown, title: string | null = null) =>
    ({ title, content }) as unknown as ZBookmark;

  it("prefers the bookmark's own title", () => {
    expect(
      getBookmarkDisplayTitle(
        withContent({ type: BookmarkTypes.TEXT, text: "First line" }, "Mine"),
      ),
    ).toBe("Mine");
  });

  it("names an untitled note after its first line", () => {
    expect(
      getBookmarkDisplayTitle(
        withContent({
          type: BookmarkTypes.TEXT,
          text: "# UX review g6qqdx\nThe rest of it",
        }),
      ),
    ).toBe("UX review g6qqdx");
  });

  it("treats a blank title as no title", () => {
    expect(
      getBookmarkDisplayTitle(
        withContent({ type: BookmarkTypes.TEXT, text: "First line" }, "   "),
      ),
    ).toBe("First line");
    expect(
      getBookmarkDisplayTitle(
        withContent(
          { type: BookmarkTypes.LINK, url: "https://example.com" },
          "   ",
        ),
      ),
    ).toBe("https://example.com");
  });

  it("is null for a note with no text in it", () => {
    expect(
      getBookmarkDisplayTitle(
        withContent({ type: BookmarkTypes.TEXT, text: "" }),
      ),
    ).toBeNull();
  });

  it("falls back on a link's own title, then its URL", () => {
    expect(
      getBookmarkDisplayTitle(
        withContent({
          type: BookmarkTypes.LINK,
          title: "Crawled title",
          url: "https://example.com",
        }),
      ),
    ).toBe("Crawled title");
    expect(
      getBookmarkDisplayTitle(
        withContent({ type: BookmarkTypes.LINK, url: "https://example.com" }),
      ),
    ).toBe("https://example.com");
  });

  it("falls back on an asset's file name", () => {
    expect(
      getBookmarkDisplayTitle(
        withContent({ type: BookmarkTypes.ASSET, fileName: "scan.pdf" }),
      ),
    ).toBe("scan.pdf");
  });
});

describe("getBookmarkRefreshInterval", () => {
  const WEEK = 7 * 24 * 60 * 60 * 1000;
  const link = (opts: {
    createdAt: Date;
    modifiedAt: Date | null;
    crawlStatus: "pending" | "success";
  }) =>
    ({
      id: "bookmark",
      createdAt: opts.createdAt,
      modifiedAt: opts.modifiedAt,
      taggingStatus: "success",
      summarizationStatus: "success",
      content: {
        type: BookmarkTypes.LINK,
        url: "https://example.com",
        crawlStatus: opts.crawlStatus,
      },
    }) as unknown as ZBookmark;

  it("polls a freshly created bookmark every second", () => {
    const now = new Date();
    expect(
      getBookmarkRefreshInterval(
        link({ createdAt: now, modifiedAt: now, crawlStatus: "pending" }),
      ),
    ).toBe(1000);
  });

  it("stops polling a bookmark that hasn't changed in a long time", () => {
    const longAgo = new Date(Date.now() - WEEK);
    expect(
      getBookmarkRefreshInterval(
        link({ createdAt: longAgo, modifiedAt: null, crawlStatus: "pending" }),
      ),
    ).toBe(false);
  });

  it("polls an old bookmark that was just modified (e.g. recrawled)", () => {
    expect(
      getBookmarkRefreshInterval(
        link({
          createdAt: new Date(Date.now() - WEEK),
          modifiedAt: new Date(),
          crawlStatus: "pending",
        }),
      ),
    ).toBe(1000);
  });

  it("doesn't poll a bookmark that's done loading", () => {
    const now = new Date();
    expect(
      getBookmarkRefreshInterval(
        link({ createdAt: now, modifiedAt: now, crawlStatus: "success" }),
      ),
    ).toBe(false);
  });
});
