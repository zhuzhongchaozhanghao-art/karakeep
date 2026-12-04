import { isHttpUrl } from "./url";

function getOriginPattern(url: string): string | null {
  try {
    const parsed = new URL(url);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
      return null;
    }
    return `${parsed.origin}/*`;
  } catch {
    return null;
  }
}

function isMissingHostPermissionError(error: unknown): boolean {
  const msg = error instanceof Error ? error.message : String(error);
  return /Cannot access contents of url|Missing host permission|must request permission/i.test(
    msg,
  );
}

export async function startElementClipOnTab(tab: {
  id?: number;
  url?: string;
}): Promise<void> {
  if (tab.id === undefined || !tab.url) {
    throw new Error("当前标签页不支持局部收藏。");
  }
  if (!isHttpUrl(tab.url)) {
    throw new Error("仅支持在 http:// 或 https:// 网页中使用局部收藏。");
  }

  try {
    await chrome.tabs.sendMessage(tab.id, { type: "ELEMENT_CLIP_START" });
    return;
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    if (
      !/Could not establish connection|Receiving end does not exist/i.test(msg)
    ) {
      throw e;
    }
  }

  const contentScripts = chrome.runtime.getManifest().content_scripts;
  const files = contentScripts?.find((cs) =>
    cs.js?.some((f) => f.includes("element-clip-content-script")),
  )?.js;

  if (!files || files.length === 0) {
    throw new Error("未在扩展清单中找到局部收藏脚本。");
  }

  try {
    await chrome.scripting.executeScript({
      target: { tabId: tab.id },
      files,
    });
  } catch (err) {
    if (!isMissingHostPermissionError(err)) {
      throw err;
    }
    const originPattern = getOriginPattern(tab.url);
    if (!originPattern) {
      throw err;
    }
    const granted = await chrome.permissions
      .request({ origins: [originPattern] })
      .catch(() => false);
    if (!granted) {
      throw new Error(
        "未获得当前网页的访问权限，请在目标网页点击扩展图标或右键菜单启动局部收藏。",
      );
    }
    await chrome.scripting.executeScript({
      target: { tabId: tab.id },
      files,
    });
  }

  await chrome.tabs.sendMessage(tab.id, { type: "ELEMENT_CLIP_START" });
}
