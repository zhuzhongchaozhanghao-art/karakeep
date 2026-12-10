import { ASSET_TYPES, IMAGE_ASSET_TYPES } from "@karakeep/shared/assetdb";
import { getAssetUrl } from "@karakeep/shared/utils/assetUtils";
import {
  extractXPostRemoteImageUrls,
  hasXPostMarkup,
  rewriteXPostMediaUrls,
  X_MEDIA_ASSET_FILENAME_PREFIX,
} from "@karakeep/shared/utils/xPost";

const DEFAULT_MAX_X_MEDIA_IMAGES = 16;

export interface SavedXMediaAsset {
  assetId: string;
  contentType: string;
  fileName: string;
  size: number;
}

export interface LocalizeXPostMediaResult {
  localized: boolean;
  htmlContent: string;
  savedAssets: SavedXMediaAsset[];
}

export interface LocalizeXPostMediaDeps {
  downloadImage: (
    url: string,
  ) => Promise<{ image: Buffer; contentType: string } | null>;
  saveImageAsset: (
    image: Buffer,
    metadata: { contentType: string; fileName: string },
  ) => Promise<string | null>;
  onAbortCheck?: () => void;
  log?: {
    info: (message: string) => void;
    warn: (message: string) => void;
  };
  maxImages?: number;
}

function extensionForImageContentType(contentType: string): string {
  switch (contentType) {
    case ASSET_TYPES.IMAGE_PNG:
      return "png";
    case ASSET_TYPES.IMAGE_WEBP:
      return "webp";
    case ASSET_TYPES.IMAGE_GIF:
      return "gif";
    case ASSET_TYPES.IMAGE_JPEG:
    default:
      return "jpg";
  }
}

function buildXMediaFileName(
  remoteUrl: string,
  index: number,
  contentType: string,
): string {
  const ext = extensionForImageContentType(contentType);
  const isAvatar = /\/profile_images\//i.test(remoteUrl);
  return isAvatar
    ? `${X_MEDIA_ASSET_FILENAME_PREFIX}avatar-${index}.${ext}`
    : `${X_MEDIA_ASSET_FILENAME_PREFIX}${index}.${ext}`;
}

/**
 * 将 X 适配器生成的帖子 HTML 中的远端图片下载并保存为 Karakeep 本地资产，
 * 随后把 HTML 中的图片引用统一重写为本地 `/api/assets/<assetId>`，并移除未能本地化的远端图片。
 */
export async function localizeXPostHtmlMedia(
  htmlContent: string,
  deps: LocalizeXPostMediaDeps,
): Promise<LocalizeXPostMediaResult> {
  if (!hasXPostMarkup(htmlContent)) {
    return {
      localized: false,
      htmlContent,
      savedAssets: [],
    };
  }

  const maxImages = deps.maxImages ?? DEFAULT_MAX_X_MEDIA_IMAGES;
  const remoteUrls = extractXPostRemoteImageUrls(htmlContent).slice(
    0,
    maxImages,
  );
  const urlToLocalAssetUrl = new Map<string, string>();
  const savedAssets: SavedXMediaAsset[] = [];

  for (const [index, remoteUrl] of remoteUrls.entries()) {
    deps.onAbortCheck?.();
    const downloaded = await deps.downloadImage(remoteUrl);
    deps.onAbortCheck?.();

    if (!downloaded) {
      continue;
    }
    if (!IMAGE_ASSET_TYPES.has(downloaded.contentType)) {
      deps.log?.warn(
        `Skipping X media with unsupported content type: ${downloaded.contentType}`,
      );
      continue;
    }

    const fileName = buildXMediaFileName(
      remoteUrl,
      index,
      downloaded.contentType,
    );
    const assetId = await deps.saveImageAsset(downloaded.image, {
      contentType: downloaded.contentType,
      fileName,
    });
    deps.onAbortCheck?.();

    if (!assetId) {
      continue;
    }

    urlToLocalAssetUrl.set(remoteUrl, getAssetUrl(assetId));
    savedAssets.push({
      assetId,
      contentType: downloaded.contentType,
      fileName,
      size: downloaded.image.byteLength,
    });
  }

  const rewrittenHtml = rewriteXPostMediaUrls(htmlContent, urlToLocalAssetUrl);
  if (savedAssets.length > 0) {
    deps.log?.info(
      `Localized ${savedAssets.length} X post media asset(s) to local storage.`,
    );
  }

  return {
    localized: true,
    htmlContent: rewrittenHtml,
    savedAssets,
  };
}
