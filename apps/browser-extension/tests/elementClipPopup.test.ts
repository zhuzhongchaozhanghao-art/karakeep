import assert from "node:assert/strict";
import test from "node:test";

import type { SavedBookmarkHandoffLike } from "../src/utils/elementClipPopup.ts";
import {
  isValidSavedBookmarkHandoff,
  openSavedBookmarkUi,
  upsertClipArchiveMetaMap,
} from "../src/utils/elementClipPopup.ts";

test("isValidSavedBookmarkHandoff accepts fresh matching tab and rejects stale or mismatched tabs", () => {
  const now = 1_700_000_010_000;
  const fresh: SavedBookmarkHandoffLike = {
    type: "saved-bookmark",
    bookmarkId: "bm_123",
    tabId: 42,
    createdAt: now - 2_000,
  };

  assert.equal(isValidSavedBookmarkHandoff(fresh, 42, now), true);
  assert.equal(isValidSavedBookmarkHandoff(fresh, undefined, now), true);
  assert.equal(isValidSavedBookmarkHandoff(fresh, 99, now), false);

  const stale: SavedBookmarkHandoffLike = {
    ...fresh,
    createdAt: now - 20_000,
  };
  assert.equal(isValidSavedBookmarkHandoff(stale, 42, now), false);
});

test("upsertClipArchiveMetaMap bounds stored clip archive metadata by recency", () => {
  let map: Record<
    string,
    {
      bookmarkId: string;
      assetId: string;
      filename: string;
      savedAs: "link" | "link-fragment" | "text-attachment";
      sourceUrl: string;
      savedAt: number;
    }
  > = {};

  for (let i = 1; i <= 5; i++) {
    map = upsertClipArchiveMetaMap(
      map,
      {
        bookmarkId: `bm_${i}`,
        assetId: `asset_${i}`,
        filename: `clip-${i}.html`,
        savedAs: "link",
        sourceUrl: `https://example.com/${i}`,
        savedAt: i * 1000,
      },
      3,
    );
  }

  assert.deepEqual(Object.keys(map).sort(), ["bm_3", "bm_4", "bm_5"]);
});

test("openSavedBookmarkUi prefers action.openPopup when source tab stays active", async () => {
  const events: string[] = [];
  let staged: SavedBookmarkHandoffLike | null = null;

  const outcome = await openSavedBookmarkUi(
    {
      stageHandoff: async (h) => {
        staged = h;
        events.push(`stage:${h.bookmarkId}`);
      },
      clearHandoff: async () => {
        staged = null;
        events.push("clear");
      },
      isCancelled: () => false,
      getTab: async () => ({ id: 7, active: true, windowId: 11 }),
      openActionPopup: async (opts) => {
        events.push(`openPopup:${opts?.windowId ?? "none"}`);
      },
      openPopupWindow: async () => {
        events.push("popupWindow");
      },
      openFallbackTab: async () => {
        events.push("fallbackTab");
      },
      getSavedPageUrl: (id) =>
        `chrome-extension://ext/index.html#/bookmark/${id}`,
      now: () => 5000,
    },
    { bookmarkId: "bm_ok", tabId: 7, windowId: 11 },
  );

  assert.equal(outcome, "action-popup");
  assert.deepEqual(events, ["stage:bm_ok", "openPopup:11"]);
  assert.equal(staged?.bookmarkId, "bm_ok");
});

test("openSavedBookmarkUi clears handoff and falls back to popup window when openPopup throws", async () => {
  const events: string[] = [];
  let staged: SavedBookmarkHandoffLike | null = null;
  let createdWindow: {
    url: string;
    width?: number;
    height?: number;
    left?: number;
    top?: number;
  } | null = null;

  const outcome = await openSavedBookmarkUi(
    {
      stageHandoff: async (h) => {
        staged = h;
        events.push("stage");
      },
      clearHandoff: async () => {
        staged = null;
        events.push("clear");
      },
      isCancelled: () => false,
      getTab: async () => ({ id: 7, active: true, windowId: 11 }),
      openActionPopup: async () => {
        events.push("openPopup:throw");
        throw new Error("Could not find an active browser window");
      },
      getWindowBounds: async () => ({ left: 100, top: 40, width: 1200 }),
      openPopupWindow: async (opts) => {
        createdWindow = opts;
        events.push("popupWindow");
      },
      openFallbackTab: async () => {
        events.push("fallbackTab");
      },
      getSavedPageUrl: (id) =>
        `chrome-extension://ext/index.html#/bookmark/${id}`,
    },
    { bookmarkId: "bm_fb", tabId: 7, windowId: 11 },
  );

  assert.equal(outcome, "fallback-window");
  assert.equal(staged, null);
  assert.deepEqual(events, [
    "stage",
    "openPopup:throw",
    "clear",
    "popupWindow",
  ]);
  assert.deepEqual(createdWindow, {
    url: "chrome-extension://ext/index.html#/bookmark/bm_fb",
    width: 384,
    height: 580,
    left: 900,
    top: 116,
  });
});

test("openSavedBookmarkUi retries popup window without explicit bounds when screen bounds reject them", async () => {
  const attempts: Record<string, unknown>[] = [];

  const outcome = await openSavedBookmarkUi(
    {
      stageHandoff: async () => undefined,
      clearHandoff: async () => undefined,
      isCancelled: () => false,
      openActionPopup: undefined,
      getWindowBounds: async () => ({ left: 2000, top: 100, width: 1200 }),
      openPopupWindow: async (opts) => {
        attempts.push(opts);
        if (opts.left !== undefined) {
          throw new Error("Invalid value for bounds");
        }
      },
      getSavedPageUrl: (id) =>
        `chrome-extension://ext/index.html#/bookmark/${id}`,
    },
    { bookmarkId: "bm_bounds", windowId: 5 },
  );

  assert.equal(outcome, "fallback-window");
  assert.equal(attempts.length, 2);
  assert.equal(attempts[1].left, undefined);
  assert.equal(attempts[1].width, 384);
  assert.equal(attempts[1].height, 580);
});

test("openSavedBookmarkUi uses fallback window without hijacking another tab when user switched tabs", async () => {
  const events: string[] = [];

  const outcome = await openSavedBookmarkUi(
    {
      stageHandoff: async () => {
        events.push("stage");
      },
      clearHandoff: async () => {
        events.push("clear");
      },
      isCancelled: () => false,
      getTab: async () => ({ id: 7, active: false, windowId: 11 }),
      openActionPopup: async () => {
        events.push("openPopup");
      },
      openPopupWindow: async () => {
        events.push("popupWindow");
      },
      getSavedPageUrl: (id) =>
        `chrome-extension://ext/index.html#/bookmark/${id}`,
    },
    { bookmarkId: "bm_bg", tabId: 7, windowId: 11 },
  );

  assert.equal(outcome, "fallback-window");
  assert.deepEqual(events, ["clear", "popupWindow"]);
});

test("openSavedBookmarkUi falls back to tab if both openPopup and windows.create fail", async () => {
  const openedTabs: string[] = [];

  const outcome = await openSavedBookmarkUi(
    {
      stageHandoff: async () => undefined,
      clearHandoff: async () => undefined,
      isCancelled: () => false,
      openActionPopup: undefined,
      openPopupWindow: async () => {
        throw new Error("windows.create blocked");
      },
      openFallbackTab: async (url) => {
        openedTabs.push(url);
      },
      getSavedPageUrl: (id) =>
        `chrome-extension://ext/index.html#/bookmark/${id}`,
    },
    { bookmarkId: "bm_tab" },
  );

  assert.equal(outcome, "fallback-tab");
  assert.deepEqual(openedTabs, [
    "chrome-extension://ext/index.html#/bookmark/bm_tab",
  ]);
});

test("openSavedBookmarkUi aborts cleanly when cancelled or when source tab was closed", async () => {
  let openedAnything = false;

  const cancelled = await openSavedBookmarkUi(
    {
      stageHandoff: async () => undefined,
      clearHandoff: async () => undefined,
      isCancelled: () => true,
      openActionPopup: async () => {
        openedAnything = true;
      },
      openPopupWindow: async () => {
        openedAnything = true;
      },
      getSavedPageUrl: (id) =>
        `chrome-extension://ext/index.html#/bookmark/${id}`,
    },
    { bookmarkId: "bm_cancel", tabId: 7 },
  );
  assert.equal(cancelled, "cancelled");
  assert.equal(openedAnything, false);

  const tabClosed = await openSavedBookmarkUi(
    {
      stageHandoff: async () => undefined,
      clearHandoff: async () => undefined,
      isCancelled: () => false,
      getTab: async () => {
        throw new Error("No tab with id: 7");
      },
      openActionPopup: async () => {
        openedAnything = true;
      },
      openPopupWindow: async () => {
        openedAnything = true;
      },
      getSavedPageUrl: (id) =>
        `chrome-extension://ext/index.html#/bookmark/${id}`,
    },
    { bookmarkId: "bm_closed", tabId: 7 },
  );
  assert.equal(tabClosed, "tab-closed");
  assert.equal(openedAnything, false);
});
