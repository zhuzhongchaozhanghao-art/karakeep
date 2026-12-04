import type { CheerioAPI } from "cheerio";

import { IMAGE_ASSET_TYPES } from "@karakeep/shared/assetdb";

const COLON_EMOJI_ALT_PATTERN = /^:[a-z0-9_+-]+:$/i;
const AVATAR_OR_ICON_URL_PATTERN =
  /\/(?:user_avatar|avatar_upload|letter_avatar_proxy|images\/emoji|favicon|apple-touch-icon)\b|(?:^|[/._-])(?:site[-_]?logo|logo[-_]?small|transparent|spacer|blank|pixel|1x1)\.(?:png|jpe?g|webp|gif|svg|ico)(?:$|[?#])/i;
const LAZY_IMG_ATTRS = [
  "data-orig-src",
  "data-src",
  "data-original",
  "data-actualsrc",
  "data-lazy",
];

function isTinyPlaceholderSrc(src: string): boolean {
  const normalized = src.replace(/\s/g, "").toLowerCase();
  if (!normalized || normalized === "#" || normalized === "about:blank") {
    return true;
  }
  if (
    normalized.length <= 200 &&
    (normalized.startsWith("data:image/gif") ||
      normalized.startsWith("data:image/png"))
  ) {
    return true;
  }
  return /(?:^|[/._-])(?:1x1|transparent|spacer|blank)\.(?:gif|png|webp)(?:$|[?#])/i.test(
    normalized,
  );
}

function isRealInlinedDataImage(src: string): boolean {
  const trimmed = src.trim();
  return /^data:image\//i.test(trimmed) && !isTinyPlaceholderSrc(trimmed);
}

export function getInlinedCover(src: string | undefined): string | undefined {
  const value = src?.trim();
  const mime = value?.match(/^data:(image\/[^;,]+)[;,]/i)?.[1].toLowerCase();
  if (
    value &&
    mime &&
    IMAGE_ASSET_TYPES.has(mime) &&
    isRealInlinedDataImage(value)
  ) {
    return "data:" + value.slice(5);
  }
}

export function resolveUrl(
  raw: string | null | undefined,
  baseUrl: string,
): string | null {
  const trimmed = raw?.trim();
  if (!trimmed || trimmed === "#" || /^javascript:/i.test(trimmed)) {
    return null;
  }
  if (/^data:/i.test(trimmed)) {
    return trimmed;
  }
  try {
    return new URL(trimmed, baseUrl).href;
  } catch {
    return null;
  }
}

export function resolveHttpUrl(
  raw: string | null | undefined,
  baseUrl: string,
): string | null {
  const resolved = resolveUrl(raw, baseUrl);
  if (!resolved || !/^https?:\/\//i.test(resolved)) {
    return null;
  }
  return resolved;
}

function isEmojiElement(img: Element): boolean {
  const className = img.getAttribute("class") ?? "";
  if (/\bemoji\b/i.test(className)) {
    return true;
  }
  const src =
    img.getAttribute("src") ?? img.getAttribute("data-orig-src") ?? "";
  if (/\/images\/emoji\//i.test(src)) {
    return true;
  }
  const alt = (img.getAttribute("alt") ?? "").trim();
  const width = Number(img.getAttribute("width") ?? "");
  const height = Number(img.getAttribute("height") ?? "");
  if (
    COLON_EMOJI_ALT_PATTERN.test(alt) &&
    ((Number.isFinite(width) && width > 0 && width <= 36) ||
      (Number.isFinite(height) && height > 0 && height <= 36) ||
      /emoji/i.test(src))
  ) {
    return true;
  }
  return false;
}

export function repairImageElement(
  img: Element,
  baseUrl: string,
  fallbackHref?: string | null,
): boolean {
  const currentSrc = img.getAttribute("src")?.trim() ?? "";
  let finalSrc: string | null = null;

  if (isRealInlinedDataImage(currentSrc)) {
    finalSrc = currentSrc;
  } else {
    if (currentSrc && !isTinyPlaceholderSrc(currentSrc)) {
      finalSrc = resolveUrl(currentSrc, baseUrl);
    }
    if (!finalSrc) {
      for (const attr of LAZY_IMG_ATTRS) {
        const candidate = img.getAttribute(attr)?.trim();
        if (candidate && !isTinyPlaceholderSrc(candidate)) {
          finalSrc = resolveUrl(candidate, baseUrl);
          if (finalSrc) {
            break;
          }
        }
      }
    }
    if (!finalSrc && fallbackHref && !isTinyPlaceholderSrc(fallbackHref)) {
      finalSrc = resolveUrl(fallbackHref, baseUrl);
    }
  }

  if (!finalSrc) {
    return false;
  }

  img.setAttribute("src", finalSrc);
  // Remove srcset so inlined SingleFile data URIs and resolved URLs are not
  // overridden by relative or unreachable responsive URLs.
  img.removeAttribute("srcset");
  img.removeAttribute("loading");
  img.removeAttribute("decoding");
  img.removeAttribute("style");
  img.removeAttribute("data-dominant-color");
  img.removeAttribute("data-base62-sha1");
  img.removeAttribute("data-small-upload");

  if (isEmojiElement(img)) {
    img.setAttribute("class", "emoji");
    img.removeAttribute("width");
    img.removeAttribute("height");
  }

  return true;
}

export function isAvatarOrSiteLogoUrl(
  candidate: string,
  siteLogoUrls: Set<string>,
): boolean {
  if (siteLogoUrls.has(candidate)) {
    return true;
  }
  return AVATAR_OR_ICON_URL_PATTERN.test(candidate);
}

export function collectSiteLogoUrls(
  $: CheerioAPI,
  baseUrl: string,
): Set<string> {
  const urls = new Set<string>();
  $(
    '#site-logo, .d-header .logo-big, .d-header .logo-small, link[rel*="icon" i], link[rel*="apple-touch-icon" i]',
  ).each((_, el) => {
    const raw = $(el).attr("src") ?? $(el).attr("href");
    const resolved = resolveHttpUrl(raw, baseUrl);
    if (resolved) {
      urls.add(resolved);
    }
  });
  return urls;
}

export function findForumCoverSource(
  src: string | undefined,
  lazySources: (string | undefined)[],
  url: string,
  siteLogoUrls: Set<string>,
  contentImagesOnly: boolean,
): string | undefined {
  // Prefer the saved bytes over a lazy-load URL in a SingleFile capture.
  const inlined = contentImagesOnly ? getInlinedCover(src) : undefined;
  if (inlined) {
    return inlined;
  }
  for (const raw of [...lazySources, src]) {
    if (!raw || isTinyPlaceholderSrc(raw)) {
      continue;
    }
    const embedded = contentImagesOnly
      ? getInlinedCover(raw)
      : isRealInlinedDataImage(raw)
        ? raw
        : undefined;
    if (embedded) {
      return embedded;
    }
    const resolved = resolveHttpUrl(raw, url);
    if (resolved && !isAvatarOrSiteLogoUrl(resolved, siteLogoUrls)) {
      return resolved;
    }
  }
}
