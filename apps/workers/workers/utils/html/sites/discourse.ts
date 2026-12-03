import type { CheerioAPI } from "cheerio";
import type { Rules } from "metascraper";

import { IMAGE_ASSET_TYPES } from "@karakeep/shared/assetdb";
import {
  isDiscourseTopicUrl,
  isLinuxDoHost,
  isLinuxDoTopicUrl,
} from "@karakeep/shared/utils/url";

import type { SiteAdapter } from "./types";
import { getHostname } from "../url";

function parseIsoDateValue(raw: string | null | undefined): string | undefined {
  if (!raw) {
    return undefined;
  }
  const parsed = new Date(raw.trim());
  return Number.isNaN(parsed.getTime()) ? undefined : parsed.toISOString();
}

const DISCOURSE_GENERATOR_HTML_PATTERN =
  /<meta\b[^>]*name=["']generator["'][^>]*content=["'][^"']*discourse|<meta\b[^>]*content=["'][^"']*discourse[^"']*["'][^>]*name=["']generator["']/i;

const CJK_PATTERN = /[\u3400-\u9FFF]/;
const COLON_EMOJI_ALT_PATTERN = /^:[a-z0-9_+-]+:$/i;
const IMAGE_URL_EXT_PATTERN =
  /\.(?:png|jpe?g|webp|gif|avif|bmp)(?:$|[?#])|\/uploads\/[^"'\s]+/i;
const AVATAR_OR_ICON_URL_PATTERN =
  /\/(?:user_avatar|letter_avatar_proxy|images\/emoji|favicon|apple-touch-icon)\b|(?:^|[/._-])(?:site[-_]?logo|logo[-_]?small|transparent|spacer|blank|pixel|1x1)\.(?:png|jpe?g|webp|gif|svg|ico)(?:$|[?#])/i;
const QUOTE_OR_LINK_PREVIEW = "aside.quote, aside.onebox";

const DISCOURSE_NOISE_SELECTORS = [
  ".d-header",
  ".d-header-wrap",
  ".header-cloak",
  ".sidebar-wrapper",
  ".d-sidebar",
  ".sidebar-container",
  ".hamburger-panel",
  ".menu-panel",
  ".topic-timeline",
  ".timeline-container",
  "#topic-progress-wrapper",
  ".topic-navigation",
  ".topic-footer-main-buttons",
  "#topic-footer-buttons",
  ".topic-status-info",
  ".topic-timer-info",
  "#reply-control",
  ".suggested-topics",
  ".suggested-topics-wrapper",
  "#suggested-topics",
  ".more-topics__container",
  ".more-topics__list",
  ".more-topics__browse-more",
  ".topic-map",
  ".topic-map__contents",
  ".post-menu-area",
  ".post-controls",
  ".discourse-reactions",
  ".discourse-reactions-actions",
  ".discourse-reactions-list",
  ".post-actions",
  ".post-links-container",
  ".post-links",
  ".embedded-posts",
  ".signup-cta",
  ".global-notice",
  "#banner",
  ".login-required",
  ".d-modal",
  ".modal-container",
  ".fk-d-menu-modal",
  ".toasts",
  ".skip-link",
  "#skip-link",
  ".small-action",
  ".time-gap",
  ".post-stream__gap",
  ".topic-avatar",
  ".read-state",
  ".post-notice",
  ".cooked-selection-barrier",
  ".codeblock-buttons",
  ".fullscreen-table-wrapper__buttons",
  ".open-popup-link",
  ".quote-controls",
  ".header-link",
  ".post-info.edits",
  ".post-info.reply-to-tab",
].join(", ");

const LAZY_IMG_ATTRS = [
  "data-orig-src",
  "data-src",
  "data-original",
  "data-actualsrc",
  "data-lazy",
];

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function normalizeWhitespace(value: string | null | undefined): string {
  return (value ?? "").replace(/\s+/g, " ").trim();
}

function isDiscourseHtml(html: string, url: string): boolean {
  if (isLinuxDoHost(getHostname(url))) {
    return true;
  }
  if (DISCOURSE_GENERATOR_HTML_PATTERN.test(html)) {
    return true;
  }
  if (html.includes("topic-post") && html.includes("cooked")) {
    return true;
  }
  if (html.includes("crawler-post") && isDiscourseTopicUrl(url)) {
    return true;
  }
  return false;
}

function isDiscourseDocument(document: Document, url: string): boolean {
  if (isLinuxDoHost(getHostname(url))) {
    return true;
  }
  const generator =
    document
      .querySelector('meta[name="generator" i]')
      ?.getAttribute("content") ?? "";
  if (/discourse/i.test(generator)) {
    return true;
  }
  return !!(
    document.querySelector(".topic-post .cooked, .post-stream .cooked") ||
    (document.querySelector(".crawler-post .post") &&
      (isDiscourseTopicUrl(url) || !!document.querySelector("#topic-title")))
  );
}

function isDiscourseTopicDocument(document: Document, url: string): boolean {
  if (!isDiscourseDocument(document, url)) {
    return false;
  }
  const hasPostBody = !!document.querySelector(
    ".topic-post .cooked, article[data-post-id] .cooked, .crawler-post .post",
  );
  if (!hasPostBody) {
    return false;
  }
  if (isDiscourseTopicUrl(url)) {
    return true;
  }
  return !!(
    document.querySelector("#topic-title") ||
    document.querySelector(".topic-post") ||
    document.querySelector("[data-topic-id]") ||
    document.querySelector(".crawler-post")
  );
}

function isDiscourseTopicCheerio($: CheerioAPI, url: string): boolean {
  const generator = $('meta[name="generator" i]').attr("content") ?? "";
  const isDiscourse =
    isLinuxDoHost(getHostname(url)) ||
    /discourse/i.test(generator) ||
    $(".topic-post .cooked, .post-stream .cooked").length > 0 ||
    ($(".crawler-post .post").length > 0 && isDiscourseTopicUrl(url));
  if (!isDiscourse) {
    return false;
  }
  const hasPostContent =
    $(".topic-post .cooked, article[data-post-id] .cooked, .crawler-post .post")
      .length > 0;
  return (
    isDiscourseTopicUrl(url) ||
    (hasPostContent &&
      ($("#topic-title").length > 0 ||
        $(".topic-post").length > 0 ||
        $("[data-topic-id]").length > 0))
  );
}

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

function getInlinedCover(src: string | undefined): string | undefined {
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

function resolveUrl(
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

function resolveHttpUrl(
  raw: string | null | undefined,
  baseUrl: string,
): string | null {
  const resolved = resolveUrl(raw, baseUrl);
  if (!resolved || !/^https?:\/\//i.test(resolved)) {
    return null;
  }
  return resolved;
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/**
 * Strips Discourse site and category suffixes such as
 * ` - LINUX DO` or ` - 开发调优 - LINUX DO` from document / og titles.
 */
export function cleanDiscourseTitle(
  rawTitle: string,
  opts?: { siteName?: string | null; category?: string | null },
): string {
  let title = normalizeWhitespace(rawTitle);
  if (!title) {
    return "";
  }

  const siteCandidates = new Set<string>(["LINUX DO"]);
  if (opts?.siteName) {
    const cleanedSite = normalizeWhitespace(opts.siteName);
    if (cleanedSite) {
      siteCandidates.add(cleanedSite);
    }
  }

  let strippedSite = false;
  for (const siteName of siteCandidates) {
    const pattern = new RegExp(`\\s[-–—|]\\s${escapeRegExp(siteName)}$`, "i");
    if (pattern.test(title)) {
      title = title.replace(pattern, "").trim();
      strippedSite = true;
      break;
    }
  }

  if (strippedSite) {
    const category = normalizeWhitespace(opts?.category);
    if (category) {
      const catPattern = new RegExp(
        `\\s[-–—|]\\s${escapeRegExp(category)}$`,
        "i",
      );
      if (catPattern.test(title)) {
        title = title.replace(catPattern, "").trim();
      }
    } else {
      // Discourse commonly formats <title> as "Topic Title - Category - Site Name".
      // After stripping " - Site Name", drop a short trailing " - Category" segment
      // (typically category or "Parent / Child" <= 40 chars).
      const trailingCategory = /^(.+?)\s+-\s+([^-\n]{1,40})$/.exec(title);
      if (
        trailingCategory?.[1] &&
        trailingCategory[2] &&
        trailingCategory[1].trim().length >= 4
      ) {
        title = trailingCategory[1].trim();
      }
    }
  }

  return title;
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

function repairImageElement(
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

function unwrapLightboxes(
  container: Element,
  document: Document,
  baseUrl: string,
): void {
  const wrappers = Array.from(container.querySelectorAll(".lightbox-wrapper"));
  for (const wrapper of wrappers) {
    for (const meta of Array.from(wrapper.querySelectorAll(".meta"))) {
      meta.remove();
    }

    const link = wrapper.querySelector("a.lightbox, a[href]");
    const img = wrapper.querySelector("img");
    const linkHref = link?.getAttribute("href") ?? null;
    const fallbackHref =
      linkHref && IMAGE_URL_EXT_PATTERN.test(linkHref) ? linkHref : null;

    if (!img) {
      if (fallbackHref) {
        const resolved = resolveUrl(fallbackHref, baseUrl);
        if (resolved) {
          const figure = document.createElement("figure");
          figure.setAttribute("class", "discourse-figure");
          const createdImg = document.createElement("img");
          createdImg.setAttribute("src", resolved);
          const title = normalizeWhitespace(link?.getAttribute("title"));
          if (title) {
            createdImg.setAttribute("alt", title);
          }
          figure.appendChild(createdImg);
          wrapper.replaceWith(figure);
          continue;
        }
      }
      wrapper.remove();
      continue;
    }

    const ok = repairImageElement(img, baseUrl, fallbackHref);
    if (!ok) {
      wrapper.remove();
      continue;
    }

    if (!img.getAttribute("alt")) {
      const linkTitle = normalizeWhitespace(link?.getAttribute("title"));
      if (linkTitle) {
        img.setAttribute("alt", linkTitle);
      }
    }

    const figure = document.createElement("figure");
    figure.setAttribute("class", "discourse-figure");
    figure.appendChild(img);
    wrapper.replaceWith(figure);
  }
}

function cleanQuoteElement(quote: Element, document: Document): void {
  for (const ctrl of Array.from(quote.querySelectorAll(".quote-controls"))) {
    ctrl.remove();
  }

  const directTitleEl = Array.from(quote.children).find((el) =>
    el.classList.contains("title"),
  );
  const titleEl = directTitleEl ?? quote.querySelector(".title");
  let titleText = "";
  if (titleEl) {
    for (const avatar of Array.from(
      titleEl.querySelectorAll("img.avatar, img"),
    )) {
      avatar.remove();
    }
    titleText = normalizeWhitespace(titleEl.textContent).replace(
      /[:：]\s*$/,
      "",
    );
    titleEl.remove();
  }
  if (!titleText) {
    const username = normalizeWhitespace(quote.getAttribute("data-username"));
    if (username) {
      titleText = username;
    }
  }

  const blockquote = quote.querySelector("blockquote");
  const cleanAside = document.createElement("aside");
  cleanAside.setAttribute("class", "discourse-quote");
  cleanAside.setAttribute("data-discourse-quote", "true");

  if (titleText) {
    const header = document.createElement("div");
    header.setAttribute("class", "discourse-quote-title");
    header.textContent = titleText;
    cleanAside.appendChild(header);
  }

  if (blockquote) {
    cleanAside.appendChild(blockquote);
  } else {
    const bq = document.createElement("blockquote");
    while (quote.firstChild) {
      bq.appendChild(quote.firstChild);
    }
    cleanAside.appendChild(bq);
  }

  quote.replaceWith(cleanAside);
}

function cleanOneboxElement(
  onebox: Element,
  document: Document,
  baseUrl: string,
): void {
  for (const noise of Array.from(
    onebox.querySelectorAll(
      "script, style, .onebox-metadata, [style*='clear'], svg.d-icon, .svg-icon",
    ),
  )) {
    noise.remove();
  }

  const dataSrc = resolveUrl(onebox.getAttribute("data-onebox-src"), baseUrl);
  const sourceLink = onebox.querySelector("header.source a[href]");
  const sourceHref =
    resolveUrl(sourceLink?.getAttribute("href"), baseUrl) ?? dataSrc;
  const sourceText =
    normalizeWhitespace(sourceLink?.textContent) ||
    (sourceHref ? getHostname(sourceHref) : "");

  // Keep code/rich oneboxes (e.g. GitHub blob with <pre><code>) intact after denoising.
  if (onebox.querySelector("pre")) {
    onebox.setAttribute("class", "discourse-onebox");
    onebox.setAttribute("data-discourse-onebox", "true");
    for (const link of Array.from(onebox.querySelectorAll("a[href]"))) {
      const resolved = resolveUrl(link.getAttribute("href"), baseUrl);
      if (resolved) {
        link.setAttribute("href", resolved);
      }
    }
    for (const icon of Array.from(
      onebox.querySelectorAll("img.site-icon, img.onebox-avatar"),
    )) {
      icon.remove();
    }
    return;
  }

  const titleLink = onebox.querySelector(
    ".onebox-body h3 a[href], .onebox-body h4 a[href], h3 a[href], h4 a[href]",
  );
  const titleText =
    normalizeWhitespace(titleLink?.textContent) ||
    normalizeWhitespace(
      onebox.querySelector(".onebox-body h3, .onebox-body h4")?.textContent,
    ) ||
    sourceText;
  const titleHref =
    resolveUrl(titleLink?.getAttribute("href"), baseUrl) ?? sourceHref;

  const descParagraphs = Array.from(onebox.querySelectorAll(".onebox-body p"))
    .map((p) => normalizeWhitespace(p.textContent))
    .filter((text) => text.length > 0 && text !== titleText);
  const descText = descParagraphs.join(" ");

  if (!titleText && !descText && !titleHref) {
    onebox.remove();
    return;
  }

  const cleanAside = document.createElement("aside");
  cleanAside.setAttribute("class", "discourse-onebox");
  cleanAside.setAttribute("data-discourse-onebox", "true");

  if (sourceText) {
    const sourceDiv = document.createElement("div");
    sourceDiv.setAttribute("class", "discourse-onebox-source");
    if (sourceHref) {
      const a = document.createElement("a");
      a.setAttribute("href", sourceHref);
      a.textContent = sourceText;
      sourceDiv.appendChild(a);
    } else {
      sourceDiv.textContent = sourceText;
    }
    cleanAside.appendChild(sourceDiv);
  }

  if (titleText) {
    const titleDiv = document.createElement("div");
    titleDiv.setAttribute("class", "discourse-onebox-title");
    if (titleHref) {
      const a = document.createElement("a");
      a.setAttribute("href", titleHref);
      a.textContent = titleText;
      titleDiv.appendChild(a);
    } else {
      titleDiv.textContent = titleText;
    }
    cleanAside.appendChild(titleDiv);
  }

  if (descText) {
    const descP = document.createElement("p");
    descP.setAttribute("class", "discourse-onebox-desc");
    descP.textContent = descText;
    cleanAside.appendChild(descP);
  }

  onebox.replaceWith(cleanAside);
}

function cleanCookedBody(
  cooked: Element,
  document: Document,
  baseUrl: string,
): string {
  const clone = cooked.cloneNode(true) as Element;

  // Remove inline Discourse UI artifacts before structural transforms.
  for (const noise of Array.from(
    clone.querySelectorAll(
      ".codeblock-buttons, .fullscreen-table-wrapper__buttons, .open-popup-link, .header-link, .cooked-selection-barrier, .quote-controls, svg.d-icon, svg.svg-icon, .d-icon, .badge-notification, .clicks",
    ),
  )) {
    noise.remove();
  }

  // Unwrap codeblock & table wrappers so <pre> and <table> sit cleanly.
  for (const wrapper of Array.from(
    clone.querySelectorAll(
      ".codeblock-button-wrapper, .md-table, .fullscreen-table-wrapper",
    ),
  )) {
    while (wrapper.firstChild) {
      wrapper.parentNode?.insertBefore(wrapper.firstChild, wrapper);
    }
    wrapper.remove();
  }

  // Expand lightbox wrappers into clean figures.
  unwrapLightboxes(clone, document, baseUrl);

  // Clean oneboxes before general link/image normalization.
  for (const onebox of Array.from(clone.querySelectorAll("aside.onebox"))) {
    cleanOneboxElement(onebox, document, baseUrl);
  }

  // Clean quotes from deepest to shallowest to preserve nested quotes.
  const quotes = Array.from(clone.querySelectorAll("aside.quote")).reverse();
  for (const quote of quotes) {
    cleanQuoteElement(quote, document);
  }

  // Repair remaining images (emojis, regular images, data-orig-src, relative URLs).
  for (const img of Array.from(clone.querySelectorAll("img"))) {
    const ok = repairImageElement(img, baseUrl);
    if (!ok) {
      img.remove();
    }
  }

  // Resolve relative links and drop empty anchor fragments.
  for (const link of Array.from(clone.querySelectorAll("a[href]"))) {
    const resolved = resolveUrl(link.getAttribute("href"), baseUrl);
    if (resolved) {
      link.setAttribute("href", resolved);
    } else {
      link.removeAttribute("href");
    }
    if (!normalizeWhitespace(link.textContent) && !link.querySelector("img")) {
      link.remove();
    }
  }

  return clone.innerHTML.trim();
}

function parsePostNumber(postEl: Element, fallbackIndex: number): number {
  const idSources = [
    postEl.getAttribute("id"),
    postEl.querySelector("article[id^='post_']")?.getAttribute("id"),
  ];
  for (const id of idSources) {
    const match = /^post_(\d+)$/.exec(id ?? "");
    if (match?.[1]) {
      return Number(match[1]);
    }
  }

  const dataPostNum =
    postEl.getAttribute("data-post-number") ??
    postEl
      .querySelector("[data-post-number]")
      ?.getAttribute("data-post-number");
  if (dataPostNum && /^\d+$/.test(dataPostNum.trim())) {
    return Number(dataPostNum.trim());
  }

  const position = normalizeWhitespace(
    postEl.querySelector('[itemprop="position"]')?.textContent,
  );
  if (/^\d+$/.test(position)) {
    return Number(position);
  }

  const postDateHref =
    postEl.querySelector("a.post-date[href]")?.getAttribute("href") ?? "";
  const hrefMatch = /\/t\/(?:[^/]+\/)?\d+\/(\d+)(?:$|[?#])/.exec(postDateHref);
  if (hrefMatch?.[1]) {
    return Number(hrefMatch[1]);
  }

  return fallbackIndex;
}

function extractPostAuthor(postEl: Element): string {
  const candidates = [
    postEl.querySelector(".names .first a")?.textContent,
    postEl.querySelector(".names .username a")?.textContent,
    postEl.querySelector(".names .full-name a")?.textContent,
    postEl.querySelector(".names .first")?.textContent,
    postEl.querySelector(".names .username")?.textContent,
    postEl.querySelector('.creator [itemprop="name"]')?.textContent,
    postEl.querySelector(".creator a")?.textContent,
    postEl.querySelector("[data-user-card]")?.getAttribute("data-user-card"),
  ];
  for (const candidate of candidates) {
    const cleaned = normalizeWhitespace(candidate);
    if (cleaned) {
      return cleaned;
    }
  }
  return "";
}

function formatIsoDisplay(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) {
    return iso;
  }
  const yyyy = date.getUTCFullYear();
  const mm = String(date.getUTCMonth() + 1).padStart(2, "0");
  const dd = String(date.getUTCDate()).padStart(2, "0");
  const hh = String(date.getUTCHours()).padStart(2, "0");
  const min = String(date.getUTCMinutes()).padStart(2, "0");
  return `${yyyy}-${mm}-${dd} ${hh}:${min}`;
}

function extractPostTimestamp(postEl: Element): {
  iso: string | null;
  display: string;
} {
  const relativeDate = postEl.querySelector(
    "a.post-date span.relative-date, span.relative-date[data-time]",
  );
  if (relativeDate) {
    const dataTime = relativeDate.getAttribute("data-time")?.trim();
    let iso: string | null = null;
    if (dataTime && /^\d+$/.test(dataTime)) {
      const ms = Number(dataTime);
      const parsed = new Date(ms);
      if (!Number.isNaN(parsed.getTime())) {
        iso = parsed.toISOString();
      }
    }
    const title = normalizeWhitespace(
      relativeDate.getAttribute("title") ??
        postEl.querySelector("a.post-date")?.getAttribute("title"),
    );
    const text = normalizeWhitespace(relativeDate.textContent);
    if (!iso && title) {
      iso = parseIsoDateValue(title) ?? null;
    }
    return {
      iso,
      display: title || (iso ? formatIsoDisplay(iso) : text),
    };
  }

  const timeEl = postEl.querySelector("time[datetime], time.post-time");
  if (timeEl) {
    const datetime = timeEl.getAttribute("datetime")?.trim();
    const iso = parseIsoDateValue(datetime) ?? null;
    const text = normalizeWhitespace(timeEl.textContent);
    return {
      iso,
      display: text || (iso ? formatIsoDisplay(iso) : ""),
    };
  }

  const postDate = postEl.querySelector("a.post-date, .post-date");
  if (postDate) {
    const title = normalizeWhitespace(postDate.getAttribute("title"));
    const text = normalizeWhitespace(postDate.textContent);
    const iso = parseIsoDateValue(title) ?? null;
    return {
      iso,
      display: title || text,
    };
  }

  return { iso: null, display: "" };
}

interface ExtractedPost {
  postNumber: number;
  author: string;
  isoTime: string | null;
  displayTime: string;
  bodyHtml: string;
}

function collectTopicPosts(document: Document, url: string): ExtractedPost[] {
  let postNodes = Array.from(
    document.querySelectorAll(".post-stream .topic-post"),
  );
  if (postNodes.length === 0) {
    postNodes = Array.from(document.querySelectorAll(".topic-post"));
  }
  if (postNodes.length === 0) {
    postNodes = Array.from(document.querySelectorAll("article[data-post-id]"));
  }
  if (postNodes.length === 0) {
    postNodes = Array.from(document.querySelectorAll(".crawler-post"));
  }

  const posts: ExtractedPost[] = [];
  const seenPostNumbers = new Set<number>();

  for (const postEl of postNodes) {
    if (
      postEl.classList.contains("small-action") ||
      Array.from(postEl.children).some((el) =>
        el.classList.contains("small-action"),
      )
    ) {
      continue;
    }

    const cooked =
      postEl.querySelector(".cooked") ??
      postEl.querySelector(
        '.post[itemprop="text"], .post[itemprop="articleBody"], .post',
      );
    if (!cooked) {
      continue;
    }

    const bodyHtml = cleanCookedBody(cooked, document, url);
    if (!bodyHtml) {
      continue;
    }

    const postNumber = parsePostNumber(postEl, posts.length + 1);
    if (seenPostNumbers.has(postNumber)) {
      continue;
    }
    seenPostNumbers.add(postNumber);

    const author = extractPostAuthor(postEl);
    const { iso, display } = extractPostTimestamp(postEl);

    posts.push({
      postNumber,
      author,
      isoTime: iso,
      displayTime: display,
      bodyHtml,
    });
  }

  return posts;
}

function isChineseDocument(document: Document, url: string): boolean {
  if (isLinuxDoHost(getHostname(url))) {
    return true;
  }
  const lang = (
    document.documentElement?.getAttribute("lang") ?? ""
  ).toLowerCase();
  if (lang.startsWith("zh")) {
    return true;
  }
  const titleText = document.title ?? "";
  return CJK_PATTERN.test(titleText);
}

function renderPostHtml(
  post: ExtractedPost,
  opts: { isOp: boolean; isChinese: boolean },
): string {
  const opLabel = opts.isChinese ? "楼主" : "OP";
  const badgeText = opts.isOp
    ? `#${post.postNumber} · ${opLabel}`
    : `#${post.postNumber}`;
  const articleClass = opts.isOp
    ? "discourse-post discourse-post-op"
    : "discourse-post";
  const badgeClass = opts.isOp
    ? "discourse-post-badge discourse-post-badge-op"
    : "discourse-post-badge";
  const opAttr = opts.isOp ? ' data-discourse-op="true"' : "";

  const headerParts = [
    `<span class="${badgeClass}">${escapeHtml(badgeText)}</span>`,
  ];
  if (post.author) {
    headerParts.push(
      `<span class="discourse-post-author">${escapeHtml(post.author)}</span>`,
    );
  }
  if (post.displayTime) {
    const dtAttr = post.isoTime
      ? ` datetime="${escapeHtml(post.isoTime)}"`
      : "";
    headerParts.push(
      `<time class="discourse-post-time"${dtAttr}>${escapeHtml(post.displayTime)}</time>`,
    );
  }

  return [
    `<article class="${articleClass}" data-discourse-post="${post.postNumber}"${opAttr}>`,
    `<header class="discourse-post-header">${headerParts.join("")}</header>`,
    `<div class="discourse-post-body">${post.bodyHtml}</div>`,
    `</article>`,
  ].join("");
}

function extractTopicTaxonomyHtml(document: Document): string {
  const category = normalizeWhitespace(
    document.querySelector(
      "#topic-title .badge-category__name, #topic-title .category-name",
    )?.textContent,
  );
  const tags = Array.from(
    document.querySelectorAll("#topic-title .discourse-tags .discourse-tag"),
  )
    .map((el) => normalizeWhitespace(el.textContent))
    .filter(Boolean);

  if (!category && tags.length === 0) {
    return "";
  }

  const pills: string[] = [];
  if (category) {
    pills.push(
      `<span class="discourse-topic-category">${escapeHtml(category)}</span>`,
    );
  }
  for (const tag of new Set(tags)) {
    pills.push(`<span class="discourse-topic-tag">#${escapeHtml(tag)}</span>`);
  }
  return `<div class="discourse-topic-meta">${pills.join("")}</div>`;
}

function extractDiscourseTopicHtml(
  document: Document,
  url: string,
): string | null {
  if (!isDiscourseTopicDocument(document, url)) {
    return null;
  }

  const posts = collectTopicPosts(document, url);
  if (posts.length === 0) {
    return null;
  }

  const isChinese = isChineseDocument(document, url);
  const opPost = posts.find((p) => p.postNumber === 1) ?? posts[0];
  const opAuthor = opPost.author;
  const replies = posts.filter((p) => p !== opPost);

  const parts: string[] = [
    '<div class="discourse-thread" data-discourse-thread="true">',
  ];

  const taxonomy = extractTopicTaxonomyHtml(document);
  if (taxonomy) {
    parts.push(taxonomy);
  }

  parts.push(renderPostHtml(opPost, { isOp: true, isChinese }));

  if (replies.length > 0) {
    const repliesHeading = isChinese
      ? `回复 (${replies.length})`
      : `Replies (${replies.length})`;
    parts.push(
      '<section class="discourse-replies" data-discourse-replies="true">',
    );
    parts.push(
      `<div class="discourse-replies-heading">${escapeHtml(repliesHeading)}</div>`,
    );
    for (const reply of replies) {
      const isOpReply = !!opAuthor && reply.author === opAuthor;
      parts.push(renderPostHtml(reply, { isOp: isOpReply, isChinese }));
    }
    parts.push("</section>");
  }

  parts.push("</div>");
  return parts.join("");
}

function isAvatarOrSiteLogoUrl(
  candidate: string,
  siteLogoUrls: Set<string>,
): boolean {
  if (siteLogoUrls.has(candidate)) {
    return true;
  }
  return AVATAR_OR_ICON_URL_PATTERN.test(candidate);
}

function collectSiteLogoUrls($: CheerioAPI, baseUrl: string): Set<string> {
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

function findFirstPostCheerio($: CheerioAPI) {
  const selectors = [
    "#post_1",
    ".post-stream .topic-post:not(.small-action)",
    ".topic-post:not(.small-action)",
    "article[data-post-id]",
    ".crawler-post",
  ];
  for (const selector of selectors) {
    const matched = $(selector).first();
    if (matched.length > 0) {
      return matched;
    }
  }
  return null;
}

function findOpeningPostCheerio($: CheerioAPI) {
  const numbered = $(
    '#post_1, .topic-post[data-post-number="1"], article[data-post-number="1"], .crawler-post[data-post-number="1"]',
  ).first();
  return numbered.length
    ? numbered
    : $(".crawler-post")
        .filter(
          (_, post) =>
            $(post).find('[itemprop="position"]').first().text().trim() === "1",
        )
        .first();
}

function createDiscourseDateRule(): Rules {
  return {
    pkgName: "metascraper-discourse-date",
    datePublished: ({ htmlDom: $, url }) => {
      if (!isDiscourseTopicCheerio($, url)) {
        return undefined;
      }
      const firstPost = findFirstPostCheerio($);
      if (firstPost) {
        const dataTime = firstPost
          .find(
            "a.post-date span.relative-date[data-time], span.relative-date[data-time]",
          )
          .first()
          .attr("data-time")
          ?.trim();
        if (dataTime && /^\d+$/.test(dataTime)) {
          const parsed = new Date(Number(dataTime));
          if (!Number.isNaN(parsed.getTime())) {
            return parsed.toISOString();
          }
        }

        const timeAttr = firstPost
          .find("time[datetime]")
          .first()
          .attr("datetime");
        const parsedTime = parseIsoDateValue(timeAttr);
        if (parsedTime) {
          return parsedTime;
        }
      }

      const publishedMeta = $('meta[property="article:published_time" i]').attr(
        "content",
      );
      return parseIsoDateValue(publishedMeta);
    },
  };
}

function createDiscourseRules(): Rules {
  return {
    pkgName: "metascraper-discourse",
    title: ({ htmlDom: $, url }) => {
      if (!isDiscourseTopicCheerio($, url)) {
        return undefined;
      }
      const siteName =
        $('meta[property="og:site_name" i]').attr("content") ??
        (isLinuxDoHost(getHostname(url)) ? "LINUX DO" : null);
      const category = normalizeWhitespace(
        $("#topic-title .badge-category__name, #topic-title .category-name")
          .first()
          .text(),
      );

      const domTitle = normalizeWhitespace(
        $(
          '#topic-title h1 a.fancy-title, #topic-title .fancy-title, #topic-title h1, h1[itemprop="headline"]',
        )
          .first()
          .text(),
      );
      if (domTitle) {
        return (
          cleanDiscourseTitle(domTitle, { siteName, category }) || domTitle
        );
      }

      const metaTitle =
        $('meta[property="og:title" i]').attr("content") ??
        $('meta[name="twitter:title" i]').attr("content") ??
        $("title").first().text();
      const cleaned = cleanDiscourseTitle(metaTitle ?? "", {
        siteName,
        category,
      });
      return cleaned || undefined;
    },

    author: ({ htmlDom: $, url }) => {
      if (!isDiscourseTopicCheerio($, url)) {
        return undefined;
      }
      const firstPost = findFirstPostCheerio($);
      if (firstPost) {
        const candidates = [
          firstPost.find(".names .first a").first().text(),
          firstPost.find(".names .username a").first().text(),
          firstPost.find(".names .full-name a").first().text(),
          firstPost.find(".names .first").first().text(),
          firstPost.find('.creator [itemprop="name"]').first().text(),
          firstPost.find(".creator a").first().text(),
          firstPost.find("[data-user-card]").first().attr("data-user-card"),
        ];
        for (const candidate of candidates) {
          const cleaned = normalizeWhitespace(candidate);
          if (cleaned) {
            return cleaned;
          }
        }
      }
      const metaAuthor = normalizeWhitespace(
        $('meta[name="author" i]').attr("content"),
      );
      return metaAuthor || undefined;
    },

    publisher: ({ htmlDom: $, url }) => {
      if (!isDiscourseTopicCheerio($, url)) {
        return undefined;
      }
      const siteName = normalizeWhitespace(
        $('meta[property="og:site_name" i]').attr("content"),
      );
      if (siteName) {
        return siteName;
      }
      if (isLinuxDoHost(getHostname(url))) {
        return "LINUX DO";
      }
      return undefined;
    },

    image: ({ htmlDom: $, url }) => {
      if (!isDiscourseTopicCheerio($, url)) {
        return undefined;
      }
      const contentImagesOnly = isLinuxDoTopicUrl(url);
      const siteLogoUrls = collectSiteLogoUrls($, url);
      const firstPost = contentImagesOnly
        ? findOpeningPostCheerio($)
        : findFirstPostCheerio($);
      const cooked =
        firstPost
          ?.find(
            '.cooked, .post[itemprop="text"], .post[itemprop="articleBody"], .post',
          )
          .first() ?? null;

      if (cooked && cooked.length > 0) {
        const lightboxes = cooked.find("a.lightbox[href]").toArray();
        for (const el of lightboxes) {
          const lightbox = $(el);
          const resolved = resolveHttpUrl(lightbox.attr("href"), url);
          if (
            resolved &&
            IMAGE_URL_EXT_PATTERN.test(resolved) &&
            !isAvatarOrSiteLogoUrl(resolved, siteLogoUrls)
          ) {
            if (contentImagesOnly) {
              const image = lightbox
                .find("img:not(.emoji, .avatar, .site-icon, .onebox-avatar)")
                .first();
              if (
                !image.length ||
                lightbox.closest(QUOTE_OR_LINK_PREVIEW).length
              ) {
                continue;
              }
              // SingleFile keeps the original lightbox URL beside its saved image.
              const inlined = getInlinedCover(image.attr("src"));
              if (inlined) {
                return inlined;
              }
            }
            return resolved;
          }
        }

        const imgs = cooked.find("img").toArray();
        for (const el of imgs) {
          const $img = $(el);
          // Skip emojis, avatars, and onebox header favicons.
          const cls = $img.attr("class") ?? "";
          if (
            /\b(?:emoji|avatar|site-icon|onebox-avatar)\b/i.test(cls) ||
            $img.closest(
              contentImagesOnly
                ? QUOTE_OR_LINK_PREVIEW
                : "aside.onebox header.source, aside.quote .title",
            ).length > 0
          ) {
            continue;
          }
          const src = $img.attr("src");
          if (contentImagesOnly) {
            const inlined = getInlinedCover(src);
            if (inlined) {
              return inlined;
            }
          }
          const candidates = [
            $img.attr("data-orig-src"),
            $img.attr("data-src"),
            src,
          ];
          for (const raw of candidates) {
            if (!raw || isTinyPlaceholderSrc(raw)) {
              continue;
            }
            if (contentImagesOnly) {
              const inlined = getInlinedCover(raw);
              if (inlined) {
                return inlined;
              }
            } else if (isRealInlinedDataImage(raw)) {
              return raw;
            }
            const resolved = resolveHttpUrl(raw, url);
            if (resolved && !isAvatarOrSiteLogoUrl(resolved, siteLogoUrls)) {
              return resolved;
            }
          }
        }
      }

      // LINUX DO generates social cards that can have missing Chinese glyphs.
      // A topic without a cover in its content should render as a text card.
      if (contentImagesOnly) {
        return undefined;
      }

      // Other Discourse sites can still use their share images.
      const metaCandidates = [
        $('meta[property="og:image" i]').attr("content"),
        $('meta[name="twitter:image" i]').attr("content"),
      ];
      for (const raw of metaCandidates) {
        const resolved = resolveHttpUrl(raw, url);
        if (resolved && !isAvatarOrSiteLogoUrl(resolved, siteLogoUrls)) {
          return resolved;
        }
      }

      return undefined;
    },

    description: ({ htmlDom: $, url }) => {
      if (!isDiscourseTopicCheerio($, url)) {
        return undefined;
      }
      const ogDesc = normalizeWhitespace(
        $('meta[property="og:description" i]').attr("content") ??
          $('meta[name="description" i]').attr("content"),
      );
      if (ogDesc) {
        return ogDesc;
      }
      const firstPost = findFirstPostCheerio($);
      const firstPara = normalizeWhitespace(
        firstPost?.find(".cooked p, .post p").first().text(),
      );
      return firstPara ? firstPara.slice(0, 240) : undefined;
    },
  };
}

export const discourse: SiteAdapter = {
  id: "discourse",
  matches: isLinuxDoHost,
  matchesHtml: isDiscourseHtml,
  matchesDocument: isDiscourseDocument,
  useContentImagesOnly: isLinuxDoTopicUrl,

  metascraper: {
    "before-date": async () => [createDiscourseDateRule()],
    "after-date": async () => [createDiscourseRules()],
  },

  prepareDocument(document, url) {
    const pageUrl = url ?? document.URL ?? "";
    if (!isDiscourseTopicDocument(document, pageUrl)) {
      return;
    }

    for (const noise of Array.from(
      document.querySelectorAll(DISCOURSE_NOISE_SELECTORS),
    )) {
      noise.remove();
    }

    // Repair lightboxes & lazy images inside sourceDocument so both
    // `extractContent` and `assessReaderView` see clean content markup.
    for (const cooked of Array.from(
      document.querySelectorAll(".cooked, .crawler-post .post"),
    )) {
      unwrapLightboxes(cooked, document, pageUrl);
      for (const img of Array.from(cooked.querySelectorAll("img"))) {
        repairImageElement(img, pageUrl);
      }
    }
  },

  extractContent(document, url) {
    return extractDiscourseTopicHtml(document, url);
  },
};
