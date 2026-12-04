/**
 * Pure, dependency-injectable helpers for handing off an already-saved element
 * clip to the existing extension popup (`BookmarkSavedPage`) with minimal,
 * non-duplicative browser fallbacks when `chrome.action.openPopup` is unavailable.
 */

export const SAVED_BOOKMARK_HANDOFF_TTL_MS = 15_000;
export const MAX_STORED_CLIP_ARCHIVE_META = 10;

export interface SavedBookmarkHandoffLike {
  type: "saved-bookmark";
  bookmarkId: string;
  tabId?: number;
  createdAt: number;
}

export interface ClipArchiveMetaLike {
  bookmarkId: string;
  assetId: string;
  filename: string;
  savedAs: "link" | "link-fragment" | "text-attachment";
  sourceUrl: string;
  imageFailedCount?: number;
  imageFailureReason?: string;
  savedAt: number;
}

export type SavedBookmarkPopupOutcome =
  | "action-popup"
  | "fallback-window"
  | "fallback-tab"
  | "cancelled"
  | "tab-closed"
  | "none";

export interface OpenSavedBookmarkUiDeps {
  stageHandoff: (handoff: SavedBookmarkHandoffLike) => Promise<void>;
  clearHandoff: () => Promise<void>;
  isCancelled: () => boolean;
  getTab?: (tabId: number) => Promise<{
    id?: number;
    active?: boolean;
    windowId?: number;
    url?: string;
  } | null>;
  openActionPopup?: (options?: { windowId?: number }) => Promise<void>;
  getWindowBounds?: (windowId: number) => Promise<{
    left?: number;
    top?: number;
    width?: number;
  } | null>;
  openPopupWindow?: (options: {
    url: string;
    width?: number;
    height?: number;
    left?: number;
    top?: number;
  }) => Promise<void>;
  openFallbackTab?: (url: string) => Promise<void>;
  getSavedPageUrl: (bookmarkId: string) => string;
  now?: () => number;
}

export interface OpenSavedBookmarkUiTarget {
  bookmarkId: string;
  tabId?: number;
  windowId?: number;
}

/**
 * Validates that a staged `saved-bookmark` handoff in `chrome.storage.session`
 * is fresh and belongs to the currently active tab so stale handoffs can never
 * hijack a later manual toolbar click.
 */
export function isValidSavedBookmarkHandoff(
  handoff: SavedBookmarkHandoffLike | null | undefined,
  activeTabId: number | undefined,
  nowMs: number = Date.now(),
  ttlMs: number = SAVED_BOOKMARK_HANDOFF_TTL_MS,
): boolean {
  if (!handoff || handoff.type !== "saved-bookmark" || !handoff.bookmarkId) {
    return false;
  }
  const age = nowMs - handoff.createdAt;
  if (!Number.isFinite(age) || age < -5_000 || age > ttlMs) {
    return false;
  }
  if (
    handoff.tabId !== undefined &&
    activeTabId !== undefined &&
    handoff.tabId !== activeTabId
  ) {
    return false;
  }
  return true;
}

/**
 * Maintains a bounded session map of recently saved element-clip archive metadata,
 * allowing `BookmarkSavedPage` to immediately expose offline archive & HTML export
 * without storing multi-megabyte HTML blobs in `chrome.storage.session`.
 */
export function upsertClipArchiveMetaMap<T extends ClipArchiveMetaLike>(
  existing: Record<string, T> | null | undefined,
  entry: T,
  maxEntries: number = MAX_STORED_CLIP_ARCHIVE_META,
): Record<string, T> {
  const merged: Record<string, T> = {
    ...existing,
    [entry.bookmarkId]: entry,
  };
  const sorted = Object.values(merged).sort((a, b) => b.savedAt - a.savedAt);
  const bounded: Record<string, T> = {};
  for (const item of sorted.slice(0, Math.max(1, maxEntries))) {
    bounded[item.bookmarkId] = item;
  }
  return bounded;
}

/**
 * Opens the existing `BookmarkSavedPage` UI for an already-created bookmark:
 *   1. Prefer native `chrome.action.openPopup` (same UX as auto-save) when the
 *      source tab is still active in its window.
 *   2. If `openPopup` is unavailable, throws, or the user switched away from
 *      the source tab, clear the staged session handoff (so future toolbar clicks
 *      are never affected) and open the exact same extension route
 *      (`index.html#/bookmark/<id>`) in a compact native popup window.
 *   3. If `windows.create` also fails, open the same route in a tab.
 */
export async function openSavedBookmarkUi(
  deps: OpenSavedBookmarkUiDeps,
  target: OpenSavedBookmarkUiTarget,
): Promise<SavedBookmarkPopupOutcome> {
  if (deps.isCancelled()) {
    await deps.clearHandoff().catch(() => undefined);
    return "cancelled";
  }

  let effectiveWindowId = target.windowId;
  let sourceTabStillActive = true;

  if (typeof target.tabId === "number" && deps.getTab) {
    try {
      const liveTab = await deps.getTab(target.tabId);
      if (!liveTab) {
        await deps.clearHandoff().catch(() => undefined);
        return "tab-closed";
      }
      sourceTabStillActive = liveTab.active !== false;
      if (typeof liveTab.windowId === "number") {
        effectiveWindowId = liveTab.windowId;
      }
    } catch {
      // Tab no longer exists (user closed it while saving)
      await deps.clearHandoff().catch(() => undefined);
      return "tab-closed";
    }
  }

  if (deps.isCancelled()) {
    await deps.clearHandoff().catch(() => undefined);
    return "cancelled";
  }

  if (sourceTabStillActive && deps.openActionPopup) {
    const now = deps.now ? deps.now() : Date.now();
    await deps.stageHandoff({
      type: "saved-bookmark",
      bookmarkId: target.bookmarkId,
      tabId: target.tabId,
      createdAt: now,
    });
    try {
      await deps.openActionPopup(
        typeof effectiveWindowId === "number"
          ? { windowId: effectiveWindowId }
          : undefined,
      );
      return "action-popup";
    } catch {
      // Must remove the staged handoff before falling back so a later manual
      // toolbar click does not consume a stale saved-bookmark redirect.
      await deps.clearHandoff().catch(() => undefined);
    }
  } else {
    await deps.clearHandoff().catch(() => undefined);
  }

  if (deps.isCancelled()) {
    return "cancelled";
  }

  const savedPageUrl = deps.getSavedPageUrl(target.bookmarkId);

  if (deps.openPopupWindow) {
    const width = 384;
    const height = 580;
    let left: number | undefined;
    let top: number | undefined;
    if (typeof effectiveWindowId === "number" && deps.getWindowBounds) {
      try {
        const bounds = await deps.getWindowBounds(effectiveWindowId);
        if (
          bounds &&
          typeof bounds.left === "number" &&
          typeof bounds.width === "number" &&
          typeof bounds.top === "number"
        ) {
          left = Math.max(
            0,
            Math.round(bounds.left + bounds.width - width - 16),
          );
          top = Math.max(0, Math.round(bounds.top + 76));
        }
      } catch {
        // Ignore window bounds errors
      }
    }

    const attempts: {
      url: string;
      width?: number;
      height?: number;
      left?: number;
      top?: number;
    }[] = [];
    if (left !== undefined && top !== undefined) {
      attempts.push({ url: savedPageUrl, width, height, left, top });
    }
    attempts.push({ url: savedPageUrl, width, height });
    attempts.push({ url: savedPageUrl });

    for (const attempt of attempts) {
      try {
        await deps.openPopupWindow(attempt);
        return "fallback-window";
      } catch {
        // Retry with safer bounds if OS/multi-monitor rejects explicit coordinates
      }
    }
  }

  if (deps.openFallbackTab) {
    try {
      await deps.openFallbackTab(savedPageUrl);
      return "fallback-tab";
    } catch {
      // Fall through to none
    }
  }

  return "none";
}
