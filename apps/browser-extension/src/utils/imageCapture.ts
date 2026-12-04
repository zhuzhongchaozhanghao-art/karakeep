import { IMAGE_ASSET_TYPES } from "@karakeep/shared/assetdb";

import type { PendingImage } from "../background/protocol";

export function getImageFileName(url: string) {
  const pathName = new URL(url).pathname.split("/").pop() || "image";
  try {
    return decodeURIComponent(pathName).replace(/[/\\]/g, "_");
  } catch {
    return pathName;
  }
}

export async function readImage(image: PendingImage) {
  const blob = await readImageBlob(image);
  if (!blob.size || !IMAGE_ASSET_TYPES.has(blob.type)) {
    throw new Error("Unsupported image type");
  }
  return new File([blob], getImageFileName(image.url), { type: blob.type });
}

async function readImageBlob(image: PendingImage): Promise<Blob> {
  if (image.tabId !== undefined && image.frameUrl) {
    try {
      const [{ result }] = await chrome.scripting.executeScript({
        target: {
          tabId: image.tabId,
          frameIds: [image.frameId ?? 0],
        },
        args: [image.url, image.frameUrl, Array.from(IMAGE_ASSET_TYPES)],
        func: async (url: string, frameUrl: string, imageTypes: string[]) => {
          if (location.href !== frameUrl) return;
          const response = await fetch(url, {
            signal: AbortSignal.timeout(15_000),
          });
          const contentType = response.headers
            .get("content-type")
            ?.split(";")[0]
            .trim()
            .toLowerCase();
          if (!response.ok || !contentType || !imageTypes.includes(contentType))
            return;
          const blob = await response.blob();
          // shortcut: data URL crosses the script result boundary, stream if large images need support.
          return new Promise<string>((resolve, reject) => {
            const reader = new FileReader();
            reader.onload = () => resolve(String(reader.result));
            reader.onerror = () => reject(reader.error);
            reader.readAsDataURL(blob);
          });
        },
      });
      if (result)
        return await fetch(result).then((response) => response.blob());
    } catch {
      // Public CORS and previously granted host access can work from the popup.
    }
  }
  const response = await fetch(image.url, {
    credentials: "omit",
    signal: AbortSignal.timeout(15_000),
  });
  if (!response.ok) throw new Error(`Image request failed: ${response.status}`);
  return response.blob();
}
