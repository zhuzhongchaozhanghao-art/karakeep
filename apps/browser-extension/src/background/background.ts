import {
  BookmarkTypes,
  MAX_BOOKMARK_TITLE_LENGTH,
  zBookmarkUrlSchema,
} from "@karakeep/shared/types/bookmarks";

import { uploadAsset } from "../utils/assetUpload";
import { clearBadgeStatus, getBadgeStatus } from "../utils/badgeCache";
import { startElementClipOnTab } from "../utils/elementClipLauncher";
import {
  openSavedBookmarkUi,
  upsertClipArchiveMetaMap,
} from "../utils/elementClipPopup";
import {
  buildClipBookmarkTarget,
  buildClipUploadFilename,
  sanitizeImageDataUrl,
} from "../utils/elementClipSanitize";
import {
  getPluginSettings,
  Settings,
  subscribeToSettingsChanges,
} from "../utils/settings";
import { getApiClient, initializeClients } from "../utils/trpc";
import { MessageType } from "../utils/type";
import { isHttpUrl } from "../utils/url";
import {
  CLIP_ARCHIVE_META_KEY_NAME,
  ClipArchiveMeta,
  ClipFetchResourceResponse,
  ClipSaveToKarakeepRequest,
  ClipSaveToKarakeepResponse,
  NEW_BOOKMARK_REQUEST_KEY_NAME,
  PendingBookmark,
  SavedBookmarkHandoff,
} from "./protocol";

const OPEN_KARAKEEP_ID = "open-karakeep";
const ADD_LINK_TO_KARAKEEP_ID = "add-link";
const CLIP_ELEMENT_TO_KARAKEEP_ID = "clip-element";
const CLEAR_CURRENT_CACHE_ID = "clear-current-cache";
const CLEAR_ALL_CACHE_ID = "clear-all-cache";
const SEPARATOR_ID = "separator-1";
const VIEW_PAGE_IN_KARAKEEP = "view-page-in-karakeep";

const MAX_BG_IMAGE_BYTES = 4 * 1024 * 1024;
const CLIP_DEDUP_TTL_MS = 30_000;

const inFlightClipSaves = new Map<
  string,
  Promise<ClipSaveToKarakeepResponse>
>();
const recentCompletedClipSaves = new Map<
  string,
  { at: number; response: ClipSaveToKarakeepResponse }
>();
const cancelledClipRequests = new Set<string>();

function pruneClipRequestCaches(now = Date.now()) {
  for (const [key, entry] of recentCompletedClipSaves.entries()) {
    if (now - entry.at > CLIP_DEDUP_TTL_MS) {
      recentCompletedClipSaves.delete(key);
    }
  }
  if (cancelledClipRequests.size > 64) {
    cancelledClipRequests.clear();
  }
}

async function storeClipArchiveMeta(meta: ClipArchiveMeta) {
  try {
    const stored = await chrome.storage.session.get(CLIP_ARCHIVE_META_KEY_NAME);
    const current = stored[CLIP_ARCHIVE_META_KEY_NAME] as
      | Record<string, ClipArchiveMeta>
      | undefined;
    const next = upsertClipArchiveMetaMap(current, meta);
    await chrome.storage.session.set({ [CLIP_ARCHIVE_META_KEY_NAME]: next });
  } catch (error) {
    console.warn("Failed to persist clip archive metadata:", error);
  }
}

/**
 * Check the current settings state and register or remove context menus accordingly.
 * @param settings The current plugin settings.
 */
async function checkSettingsState(settings: Settings) {
  await initializeClients();
  if (settings?.address && settings?.apiKey) {
    registerContextMenus(settings);
  } else {
    removeContextMenus();
    await clearAllCache();
  }
}

/**
 * Remove context menus from the browser.
 */
function removeContextMenus() {
  try {
    chrome.contextMenus.removeAll();
  } catch (error) {
    console.error("Failed to remove context menus:", error);
  }
}

/**
 * Register context menus in the browser.
 */
function registerContextMenus(settings: Settings) {
  removeContextMenus();
  const isZh = (settings.language ?? "zh") === "zh";

  chrome.contextMenus.create({
    id: OPEN_KARAKEEP_ID,
    title: isZh ? "打开 Karakeep" : "Open Karakeep",
    contexts: ["action"],
  });

  chrome.contextMenus.create({
    id: ADD_LINK_TO_KARAKEEP_ID,
    title: isZh ? "收藏到 Karakeep" : "Add to Karakeep",
    contexts: ["link", "page", "selection", "image"],
  });

  chrome.contextMenus.create({
    id: CLIP_ELEMENT_TO_KARAKEEP_ID,
    title: isZh ? "局部收藏网页区块到 Karakeep" : "Clip page element to Karakeep",
    contexts: ["page", "link", "selection", "image", "action"],
  });

  if (settings?.showCountBadge) {
    chrome.contextMenus.create({
      id: VIEW_PAGE_IN_KARAKEEP,
      title: isZh ? "在 Karakeep 查看当前页面" : "View this page in Karakeep",
      contexts: ["action", "page"],
    });
    if (settings?.useBadgeCache) {
      chrome.contextMenus.create({
        id: SEPARATOR_ID,
        type: "separator",
        contexts: ["action"],
      });

      chrome.contextMenus.create({
        id: CLEAR_CURRENT_CACHE_ID,
        title: isZh ? "清除当前页角标缓存" : "Clear Current Page Cache",
        contexts: ["action"],
      });

      chrome.contextMenus.create({
        id: CLEAR_ALL_CACHE_ID,
        title: isZh ? "清除全部角标缓存" : "Clear All Cache",
        contexts: ["action"],
      });
    }
  }
}

/**
 * Handle context menu clicks by opening a new tab with karakeep, adding a link/image,
 * or starting webpage element clipping.
 */
async function handleContextMenuClick(
  info: chrome.contextMenus.OnClickData,
  tab?: chrome.tabs.Tab,
) {
  const { menuItemId, selectionText, srcUrl, linkUrl, pageUrl } = info;
  if (menuItemId === OPEN_KARAKEEP_ID) {
    getPluginSettings().then((settings: Settings) => {
      chrome.tabs.create({ url: settings.address, active: true });
    });
  } else if (menuItemId === CLEAR_CURRENT_CACHE_ID) {
    await clearCurrentPageCache();
  } else if (menuItemId === CLEAR_ALL_CACHE_ID) {
    await clearAllCache();
  } else if (menuItemId === CLIP_ELEMENT_TO_KARAKEEP_ID) {
    try {
      const targetTab =
        tab?.id !== undefined
          ? tab
          : (
              await chrome.tabs.query({
                active: true,
                lastFocusedWindow: true,
              })
            )[0];
      if (targetTab) {
        await startElementClipOnTab(targetTab);
      }
    } catch (error) {
      console.error("Failed to launch element clip picker:", error);
    }
  } else if (menuItemId === ADD_LINK_TO_KARAKEEP_ID) {
    if (srcUrl && !selectionText) {
      stageBookmark({
        type: "image",
        url: zBookmarkUrlSchema.safeParse(srcUrl).data ?? "",
        sourceUrl: zBookmarkUrlSchema.safeParse(pageUrl ?? tab?.url).data,
        tabId: tab?.id,
        frameId: info.frameId,
        frameUrl: zBookmarkUrlSchema.safeParse(info.frameUrl ?? pageUrl).data,
        title: tab?.title?.trim().slice(0, MAX_BOOKMARK_TITLE_LENGTH),
      });
    } else {
      addLinkToKarakeep({
        selectionText,
        linkUrl,
        pageUrl,
        title: linkUrl ? undefined : tab?.title,
      });
    }

    // NOTE: Firefox only allows opening context menus if it's triggered by a user action.
    // awaiting on any promise before calling this function will lose the "user action" context.
    await chrome.action.openPopup();
  } else if (menuItemId === VIEW_PAGE_IN_KARAKEEP) {
    if (tab) {
      await searchCurrentUrl(tab.url);
    }
  }
}

/**
 * Add a link or text selection to Karakeep.
 */
function addLinkToKarakeep({
  selectionText,
  linkUrl,
  pageUrl,
  title,
}: {
  selectionText?: string;
  linkUrl?: string;
  pageUrl?: string;
  title?: string;
}) {
  if (selectionText) {
    stageBookmark({
      type: BookmarkTypes.TEXT,
      text: selectionText,
      sourceUrl: pageUrl,
      source: "extension",
    });
  } else {
    const finalUrl = linkUrl ?? pageUrl;

    if (finalUrl && isHttpUrl(finalUrl)) {
      stageBookmark({
        type: BookmarkTypes.LINK,
        url: finalUrl,
        source: "extension",
        title,
      });
    } else {
      console.warn("Invalid URL, bookmark not created:", finalUrl);
    }
  }
}

function stageBookmark(bookmark: PendingBookmark) {
  chrome.storage.session.set({ [NEW_BOOKMARK_REQUEST_KEY_NAME]: bookmark });
}

/**
 * Fetch an image resource from the extension background origin to inline into a static clip.
 */
async function handleClipFetchResource(
  url: string,
): Promise<ClipFetchResourceResponse> {
  if (!isHttpUrl(url)) {
    return { ok: false, error: "仅支持抓取 http(s) 图片资源" };
  }
  try {
    const response = await fetch(url, {
      credentials: "omit",
      signal: AbortSignal.timeout(10_000),
    });
    if (!response.ok) {
      return { ok: false, error: `HTTP ${response.status}` };
    }
    const contentType =
      response.headers.get("content-type")?.split(";")[0].trim().toLowerCase() ??
      "";
    if (!contentType.startsWith("image/")) {
      return { ok: false, error: `非图片类型 (${contentType || "unknown"})` };
    }
    const buf = await response.arrayBuffer();
    if (buf.byteLength === 0 || buf.byteLength > MAX_BG_IMAGE_BYTES) {
      return {
        ok: false,
        error:
          buf.byteLength === 0
            ? "图片内容为空"
            : "图片超过 4 MB 内联上限",
      };
    }

    const bytes = new Uint8Array(buf);
    let binary = "";
    const chunkSize = 0x8000;
    for (let i = 0; i < bytes.length; i += chunkSize) {
      binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
    }
    const rawDataUrl = `data:${contentType};base64,${btoa(binary)}`;
    const safeDataUrl = sanitizeImageDataUrl(rawDataUrl);
    if (!safeDataUrl) {
      return { ok: false, error: "图片类型未通过安全校验" };
    }
    return { ok: true, dataUrl: safeDataUrl };
  } catch (error) {
    return {
      ok: false,
      error:
        error instanceof Error
          ? error.message
          : "跨域资源抓取失败（可能缺少主机权限或站点拒绝访问）",
    };
  }
}

/**
 * Upload clipped static HTML as a Karakeep asset, create a bookmark pointing
 * to the original URL without clobbering existing full-page bookmarks, and
 * open the existing BookmarkSavedPage UI via `chrome.action.openPopup` (with
 * minimal popup-window fallback when `openPopup` is unavailable).
 */
async function handleClipSaveToKarakeep(
  req: ClipSaveToKarakeepRequest,
  senderTab?: chrome.tabs.Tab,
): Promise<ClipSaveToKarakeepResponse> {
  pruneClipRequestCaches();
  const requestId = req.requestId?.trim() || undefined;

  if (requestId) {
    if (cancelledClipRequests.has(requestId)) {
      return { ok: false, cancelled: true, popupMode: "cancelled" };
    }
    const cached = recentCompletedClipSaves.get(requestId);
    if (cached) {
      return cached.response;
    }
    const existing = inFlightClipSaves.get(requestId);
    if (existing) {
      return existing;
    }
  }

  const run = executeClipSaveToKarakeep(req, senderTab, requestId);
  if (requestId) {
    inFlightClipSaves.set(requestId, run);
  }
  try {
    const result = await run;
    if (requestId && result.ok) {
      recentCompletedClipSaves.set(requestId, {
        at: Date.now(),
        response: result,
      });
    }
    return result;
  } finally {
    if (requestId) {
      inFlightClipSaves.delete(requestId);
    }
  }
}

async function executeClipSaveToKarakeep(
  req: ClipSaveToKarakeepRequest,
  senderTab?: chrome.tabs.Tab,
  requestId?: string,
): Promise<ClipSaveToKarakeepResponse> {
  const isCancelled = () =>
    Boolean(requestId && cancelledClipRequests.has(requestId));

  try {
    const settings = await getPluginSettings();
    if (!settings.address || !settings.apiKey) {
      return {
        ok: false,
        error: "尚未登录 Karakeep，请先点击扩展图标配置服务器并登录。",
      };
    }
    if (!isHttpUrl(req.sourceUrl)) {
      return {
        ok: false,
        error: "原始页面链接不是有效的 http(s) 地址。",
      };
    }

    await initializeClients();
    const api = await getApiClient();
    if (!api) {
      return {
        ok: false,
        error: "无法初始化 Karakeep API 客户端，请检查服务器配置。",
      };
    }

    if (isCancelled()) {
      return { ok: false, cancelled: true, popupMode: "cancelled" };
    }

    const uploadName = buildClipUploadFilename(req.title || req.filename);
    const htmlFile = new File([req.html], uploadName, { type: "text/html" });
    const uploaded = await uploadAsset(htmlFile);
    const assetId = uploaded.assetId;

    if (isCancelled()) {
      return { ok: false, cancelled: true, popupMode: "cancelled" };
    }

    let alreadyExistsForUrl = false;
    try {
      const check = await api.bookmarks.checkUrl.query({ url: req.sourceUrl });
      alreadyExistsForUrl = Boolean(check.bookmarkId);
    } catch {
      // Older server or transient check failure: continue with direct create
    }

    if (isCancelled()) {
      return { ok: false, cancelled: true, popupMode: "cancelled" };
    }

    const token = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
    let target = buildClipBookmarkTarget(
      req.sourceUrl,
      alreadyExistsForUrl,
      token,
    );

    const safeTitle = req.title.trim().slice(0, MAX_BOOKMARK_TITLE_LENGTH);
    let bookmarkId: string;
    let savedAs: "link" | "link-fragment" | "text-attachment" = target.mode;

    if (target.mode === "link" || target.mode === "link-fragment") {
      const created = await api.bookmarks.createBookmark.mutate({
        type: BookmarkTypes.LINK,
        url: target.url,
        title: safeTitle,
        note: req.note,
        precrawledArchiveId: assetId,
        source: "extension",
      });

      if (created.alreadyExists) {
        // Race condition: URL was saved concurrently, retry with non-destructive target
        target = buildClipBookmarkTarget(req.sourceUrl, true, token);
        if (target.mode === "link-fragment") {
          const retryCreated = await api.bookmarks.createBookmark.mutate({
            type: BookmarkTypes.LINK,
            url: target.url,
            title: safeTitle,
            note: req.note,
            precrawledArchiveId: assetId,
            source: "extension",
          });
          bookmarkId = retryCreated.id;
          savedAs = "link-fragment";
        } else {
          const textCreated = await api.bookmarks.createBookmark.mutate({
            type: BookmarkTypes.TEXT,
            text: req.textSummary || safeTitle,
            sourceUrl: req.sourceUrl,
            title: safeTitle,
            note: req.note,
            source: "extension",
          });
          await api.assets.attachAsset.mutate({
            bookmarkId: textCreated.id,
            asset: { id: assetId, assetType: "userUploaded" },
          });
          bookmarkId = textCreated.id;
          savedAs = "text-attachment";
        }
      } else {
        bookmarkId = created.id;
      }
    } else {
      const textCreated = await api.bookmarks.createBookmark.mutate({
        type: BookmarkTypes.TEXT,
        text: req.textSummary || safeTitle,
        sourceUrl: req.sourceUrl,
        title: safeTitle,
        note: req.note,
        source: "extension",
      });
      await api.assets.attachAsset.mutate({
        bookmarkId: textCreated.id,
        asset: { id: assetId, assetType: "userUploaded" },
      });
      bookmarkId = textCreated.id;
      savedAs = "text-attachment";
    }

    await storeClipArchiveMeta({
      bookmarkId,
      assetId,
      filename: req.filename || uploadName,
      savedAs,
      sourceUrl: req.sourceUrl,
      imageFailedCount: req.imageFailedCount,
      imageFailureReason: req.imageFailureReason,
      savedAt: Date.now(),
    });

    // Best-effort badge refresh
    if (senderTab?.url) {
      await clearBadgeStatus(senderTab.url).catch(() => undefined);
    }
    if (typeof senderTab?.id === "number") {
      await checkAndUpdateIcon(senderTab.id).catch(() => undefined);
    }

    const popupMode = await openSavedBookmarkUi(
      {
        stageHandoff: async (handoff) => {
          const payload: SavedBookmarkHandoff = {
            type: "saved-bookmark",
            bookmarkId: handoff.bookmarkId,
            tabId: handoff.tabId,
            createdAt: handoff.createdAt,
          };
          await chrome.storage.session.set({
            [NEW_BOOKMARK_REQUEST_KEY_NAME]: payload,
          });
        },
        clearHandoff: async () => {
          const current = await chrome.storage.session.get(
            NEW_BOOKMARK_REQUEST_KEY_NAME,
          );
          const staged = current[NEW_BOOKMARK_REQUEST_KEY_NAME] as
            | { type?: string; bookmarkId?: string }
            | undefined;
          if (
            staged?.type === "saved-bookmark" &&
            staged.bookmarkId === bookmarkId
          ) {
            await chrome.storage.session.remove(NEW_BOOKMARK_REQUEST_KEY_NAME);
          }
        },
        isCancelled,
        getTab: async (tabId) => {
          const tab = await chrome.tabs.get(tabId);
          return tab
            ? {
                id: tab.id,
                active: tab.active,
                windowId: tab.windowId,
                url: tab.url,
              }
            : null;
        },
        openActionPopup:
          typeof chrome.action?.openPopup === "function"
            ? async (options) => {
                if (typeof options?.windowId === "number") {
                  await chrome.action.openPopup({ windowId: options.windowId });
                } else {
                  await chrome.action.openPopup();
                }
              }
            : undefined,
        getWindowBounds:
          typeof chrome.windows?.get === "function"
            ? async (windowId) => {
                const win = await chrome.windows.get(windowId);
                return { left: win.left, top: win.top, width: win.width };
              }
            : undefined,
        openPopupWindow:
          typeof chrome.windows?.create === "function"
            ? async (opts) => {
                await chrome.windows.create({
                  url: opts.url,
                  type: "popup",
                  ...(opts.width !== undefined ? { width: opts.width } : {}),
                  ...(opts.height !== undefined ? { height: opts.height } : {}),
                  ...(opts.left !== undefined ? { left: opts.left } : {}),
                  ...(opts.top !== undefined ? { top: opts.top } : {}),
                  focused: true,
                });
              }
            : undefined,
        openFallbackTab: async (url) => {
          await chrome.tabs.create({ url, active: true });
        },
        getSavedPageUrl: (id) =>
          chrome.runtime.getURL(`index.html#/bookmark/${encodeURIComponent(id)}`),
      },
      {
        bookmarkId,
        tabId: senderTab?.id,
        windowId: senderTab?.windowId,
      },
    );

    const baseAddress = settings.address.replace(/\/+$/, "");
    const previewUrl =
      savedAs === "text-attachment"
        ? `${baseAddress}/dashboard/preview/${bookmarkId}`
        : `${baseAddress}/dashboard/preview/${bookmarkId}?section=archive`;
    const archiveAssetUrl = `${baseAddress}/api/assets/${assetId}`;

    return {
      ok: true,
      bookmarkId,
      assetId,
      previewUrl,
      archiveAssetUrl,
      savedAs,
      popupMode,
    };
  } catch (error) {
    return {
      ok: false,
      error: error instanceof Error ? error.message : String(error),
    };
  }
}

/**
 * Search current URL and open appropriate page.
 */
async function searchCurrentUrl(tabUrl?: string) {
  try {
    if (!tabUrl || !isHttpUrl(tabUrl)) {
      console.warn("Invalid URL, cannot search:", tabUrl);
      return;
    }
    const settings = await getPluginSettings();
    const serverAddress = settings.address;

    const matchedBookmarkId = await getBadgeStatus(tabUrl);
    let targetUrl: string;
    if (matchedBookmarkId) {
      targetUrl = `${serverAddress}/dashboard/preview/${matchedBookmarkId}`;
    } else {
      const searchQuery = encodeURIComponent(`url:${tabUrl}`);
      targetUrl = `${serverAddress}/dashboard/search?q=${searchQuery}`;
    }
    await chrome.tabs.create({ url: targetUrl, active: true });
  } catch (error) {
    console.error("Failed to search current URL:", error);
  }
}

async function clearCurrentPageCache() {
  try {
    const [activeTab] = await chrome.tabs.query({
      active: true,
      currentWindow: true,
    });

    if (activeTab?.url && activeTab.id) {
      await clearBadgeStatus(activeTab.url);
      await checkAndUpdateIcon(activeTab.id);
    }
  } catch (error) {
    console.error("Failed to clear current page cache:", error);
  }
}

async function clearAllCache() {
  try {
    await clearBadgeStatus();
  } catch (error) {
    console.error("Failed to clear all cache:", error);
  }
}

getPluginSettings().then(async (settings: Settings) => {
  await checkSettingsState(settings);
});

subscribeToSettingsChanges(async (settings) => {
  await checkSettingsState(settings);
});

// eslint-disable-next-line @typescript-eslint/no-misused-promises -- Manifest V3 allows async functions for all callbacks
chrome.contextMenus.onClicked.addListener(handleContextMenuClick);

function handleCommand(command: string, tab: chrome.tabs.Tab) {
  if (command === ADD_LINK_TO_KARAKEEP_ID) {
    addLinkToKarakeep({
      selectionText: undefined,
      linkUrl: undefined,
      pageUrl: tab?.url,
    });
    chrome.action.openPopup();
  } else {
    console.warn(`Received unknown command: ${command}`);
  }
}

chrome.commands.onCommand.addListener(handleCommand);

export async function setBadge(badgeStatus: string | null, tabId?: number) {
  if (!tabId) return;

  if (badgeStatus) {
    return await Promise.all([
      chrome.action.setBadgeText({ tabId, text: ` ` }),
      chrome.action.setBadgeBackgroundColor({
        tabId,
        color: "#4CAF50",
      }),
    ]);
  } else {
    await chrome.action.setBadgeText({ tabId, text: `` });
  }
}

async function checkAndUpdateIcon(tabId: number) {
  const tabInfo = await chrome.tabs.get(tabId);
  const { showCountBadge } = await getPluginSettings();
  const api = await getApiClient();
  if (
    !api ||
    !showCountBadge ||
    !tabInfo.url ||
    !isHttpUrl(tabInfo.url) ||
    tabInfo.status !== "complete"
  ) {
    await chrome.action.setBadgeText({ tabId, text: "" });
    return;
  }

  try {
    const status = await getBadgeStatus(tabInfo.url);
    await setBadge(status, tabId);
  } catch (error) {
    console.error("Archive check failed:", error);
    await setBadge(null, tabId);
  }
}

chrome.tabs.onActivated.addListener(async (tabActiveInfo) => {
  await checkAndUpdateIcon(tabActiveInfo.tabId);
});

chrome.tabs.onUpdated.addListener(async (tabId) => {
  await checkAndUpdateIcon(tabId);
});

// Synchronous listener returning `true` for async element-clip responses (MV3 requirement).
chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (!msg || typeof msg !== "object") return undefined;

  if (msg.type === MessageType.BOOKMARK_REFRESH_BADGE && msg.currentTab) {
    void (async () => {
      if (msg.currentTab.url) {
        await clearBadgeStatus(msg.currentTab.url);
      }
      if (typeof msg.currentTab.id === "number") {
        await checkAndUpdateIcon(msg.currentTab.id);
      }
    })();
    return undefined;
  }

  if (msg.type === "ELEMENT_CLIP_FETCH_RESOURCE" && typeof msg.url === "string") {
    void handleClipFetchResource(msg.url).then(sendResponse);
    return true;
  }

  if (msg.type === "ELEMENT_CLIP_SAVE") {
    void handleClipSaveToKarakeep(
      msg as ClipSaveToKarakeepRequest,
      sender.tab,
    ).then(sendResponse);
    return true;
  }

  if (
    msg.type === "ELEMENT_CLIP_CANCEL" &&
    typeof msg.requestId === "string" &&
    msg.requestId.trim()
  ) {
    cancelledClipRequests.add(msg.requestId.trim());
    sendResponse({ ok: true });
    return true;
  }

  if (msg.type === "ELEMENT_CLIP_OPEN_TAB" && typeof msg.url === "string") {
    if (isHttpUrl(msg.url)) {
      void chrome.tabs.create({ url: msg.url, active: true });
    }
    sendResponse({ ok: true });
    return true;
  }

  return undefined;
});
