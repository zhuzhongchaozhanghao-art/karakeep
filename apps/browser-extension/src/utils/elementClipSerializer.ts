import {
  auditStaticHtmlSafety,
  buildClipFilename,
  buildStandaloneClipDocument,
  convertResolvedGridTracks,
  escapeHtmlAttr,
  extractCssUrls,
  sanitizeHrefUrl,
  sanitizeImageDataUrl,
  sanitizeImageSrcUrl,
} from "./elementClipSanitize";

const MAX_SINGLE_RESOURCE_BYTES = 4 * 1024 * 1024;
const MAX_TOTAL_INLINED_BYTES = 12 * 1024 * 1024;

const FORBIDDEN_TAGS = new Set([
  "script",
  "noscript",
  "iframe",
  "frame",
  "frameset",
  "object",
  "embed",
  "applet",
  "base",
  "portal",
  "style",
  "link",
  "meta",
  "title",
]);

const REPLACED_OR_GRAPHIC_TAGS = new Set([
  "img",
  "svg",
  "canvas",
  "video",
  "audio",
  "hr",
  "picture",
]);

/**
 * Style properties that preserve real-world visual layout, typography, colors,
 * Flex/Grid structure, borders, shadows, and SVG presentation.
 */
const CAPTURED_STYLE_PROPS: readonly string[] = [
  "display",
  "position",
  "top",
  "right",
  "bottom",
  "left",
  "z-index",
  "box-sizing",
  "flex-direction",
  "flex-wrap",
  "justify-content",
  "align-items",
  "align-content",
  "align-self",
  "flex-grow",
  "flex-shrink",
  "flex-basis",
  "order",
  "gap",
  "row-gap",
  "column-gap",
  "grid-template-columns",
  "grid-template-rows",
  "grid-auto-flow",
  "grid-auto-columns",
  "grid-auto-rows",
  "grid-column-start",
  "grid-column-end",
  "grid-row-start",
  "grid-row-end",
  "justify-items",
  "justify-self",
  "float",
  "clear",
  "vertical-align",
  "overflow-x",
  "overflow-y",
  "aspect-ratio",
  "object-fit",
  "object-position",
  "min-width",
  "max-width",
  "min-height",
  "max-height",
  "margin-top",
  "margin-right",
  "margin-bottom",
  "margin-left",
  "padding-top",
  "padding-right",
  "padding-bottom",
  "padding-left",
  "border-top-width",
  "border-right-width",
  "border-bottom-width",
  "border-left-width",
  "border-top-style",
  "border-right-style",
  "border-bottom-style",
  "border-left-style",
  "border-top-color",
  "border-right-color",
  "border-bottom-color",
  "border-left-color",
  "border-top-left-radius",
  "border-top-right-radius",
  "border-bottom-right-radius",
  "border-bottom-left-radius",
  "outline-width",
  "outline-style",
  "outline-color",
  "outline-offset",
  "background-color",
  "background-image",
  "background-size",
  "background-position",
  "background-repeat",
  "background-clip",
  "box-shadow",
  "opacity",
  "visibility",
  "color",
  "font-family",
  "font-size",
  "font-weight",
  "font-style",
  "font-variant-numeric",
  "line-height",
  "letter-spacing",
  "text-align",
  "text-decoration-line",
  "text-decoration-color",
  "text-decoration-style",
  "text-underline-offset",
  "text-transform",
  "text-indent",
  "white-space",
  "word-break",
  "overflow-wrap",
  "text-overflow",
  "list-style-type",
  "list-style-position",
  "border-collapse",
  "border-spacing",
  "fill",
  "fill-opacity",
  "stroke",
  "stroke-width",
  "stroke-linecap",
  "stroke-linejoin",
  "stroke-opacity",
  "transform",
];

const PSEUDO_STYLE_PROPS: readonly string[] = [
  "content",
  "display",
  "position",
  "top",
  "right",
  "bottom",
  "left",
  "width",
  "height",
  "margin-top",
  "margin-right",
  "margin-bottom",
  "margin-left",
  "padding-top",
  "padding-right",
  "padding-bottom",
  "padding-left",
  "background-color",
  "background-image",
  "background-size",
  "background-position",
  "background-repeat",
  "border-top-width",
  "border-right-width",
  "border-bottom-width",
  "border-left-width",
  "border-top-style",
  "border-right-style",
  "border-bottom-style",
  "border-left-style",
  "border-top-color",
  "border-right-color",
  "border-bottom-color",
  "border-left-color",
  "border-top-left-radius",
  "border-top-right-radius",
  "border-bottom-right-radius",
  "border-bottom-left-radius",
  "color",
  "font-size",
  "font-weight",
  "line-height",
  "opacity",
  "vertical-align",
];

const ROOT_STRIPPED_PROPS = new Set([
  "margin-top",
  "margin-right",
  "margin-bottom",
  "margin-left",
  "top",
  "right",
  "bottom",
  "left",
  "z-index",
  "float",
  "clear",
]);

const SKIP_DEFAULT_VALUES: Record<string, Set<string>> = {
  position: new Set(["static"]),
  top: new Set(["auto"]),
  right: new Set(["auto"]),
  bottom: new Set(["auto"]),
  left: new Set(["auto"]),
  "z-index": new Set(["auto"]),
  "flex-direction": new Set(["row"]),
  "flex-wrap": new Set(["nowrap"]),
  "justify-content": new Set(["normal"]),
  "align-items": new Set(["normal"]),
  "align-content": new Set(["normal"]),
  "align-self": new Set(["auto"]),
  "flex-grow": new Set(["0"]),
  "flex-shrink": new Set(["1"]),
  "flex-basis": new Set(["auto"]),
  order: new Set(["0"]),
  gap: new Set(["normal", "0px"]),
  "row-gap": new Set(["normal", "0px"]),
  "column-gap": new Set(["normal", "0px"]),
  "grid-template-columns": new Set(["none"]),
  "grid-template-rows": new Set(["none"]),
  "grid-auto-flow": new Set(["row"]),
  "grid-auto-columns": new Set(["auto"]),
  "grid-auto-rows": new Set(["auto"]),
  "grid-column-start": new Set(["auto"]),
  "grid-column-end": new Set(["auto"]),
  "grid-row-start": new Set(["auto"]),
  "grid-row-end": new Set(["auto"]),
  "justify-items": new Set(["normal", "legacy"]),
  "justify-self": new Set(["auto"]),
  float: new Set(["none"]),
  clear: new Set(["none"]),
  "vertical-align": new Set(["baseline"]),
  "overflow-x": new Set(["visible"]),
  "overflow-y": new Set(["visible"]),
  "aspect-ratio": new Set(["auto"]),
  "object-fit": new Set(["fill"]),
  "object-position": new Set(["50% 50%"]),
  "min-width": new Set(["0px", "auto"]),
  "max-width": new Set(["none"]),
  "min-height": new Set(["0px", "auto"]),
  "max-height": new Set(["none"]),
  "background-image": new Set(["none"]),
  "background-size": new Set(["auto"]),
  "background-position": new Set(["0% 0%"]),
  "background-repeat": new Set(["repeat"]),
  "background-clip": new Set(["border-box"]),
  "box-shadow": new Set(["none"]),
  opacity: new Set(["1"]),
  visibility: new Set(["visible"]),
  "font-style": new Set(["normal"]),
  "font-variant-numeric": new Set(["normal"]),
  "letter-spacing": new Set(["normal"]),
  "text-decoration-line": new Set(["none"]),
  "text-decoration-style": new Set(["solid"]),
  "text-underline-offset": new Set(["auto"]),
  "text-transform": new Set(["none"]),
  "text-indent": new Set(["0px"]),
  "white-space": new Set(["normal"]),
  "word-break": new Set(["normal"]),
  "overflow-wrap": new Set(["normal"]),
  "text-overflow": new Set(["clip"]),
  "list-style-position": new Set(["outside"]),
  "border-collapse": new Set(["separate"]),
  "border-spacing": new Set(["0px 0px"]),
  transform: new Set(["none"]),
  "outline-style": new Set(["none"]),
  "outline-width": new Set(["0px"]),
  "outline-offset": new Set(["0px"]),
};

export interface FailedResourceItem {
  url: string;
  reason: string;
}

export interface ClipCaptureResult {
  html: string;
  filename: string;
  title: string;
  label: string;
  selector: string;
  sourceUrl: string;
  textSummary: string;
  width: number;
  height: number;
  keptNodes: number;
  excludedNodes: number;
  cssRulesCount: number;
  imageStats: {
    total: number;
    inlined: number;
    failed: number;
    failedItems: FailedResourceItem[];
  };
  linkStats: {
    preserved: number;
    strippedDangerous: number;
  };
  strippedScripts: number;
  strippedHandlers: number;
  bytes: number;
  safetyIssues: string[];
}

export interface CaptureElementOptions {
  fetchResourceViaBackground?: (
    url: string,
  ) => Promise<{ ok: boolean; dataUrl?: string; error?: string }>;
}

export function getShortElementSelector(node: Element): string {
  const tag = node.tagName.toLowerCase();
  const id = node.id && !node.id.includes(" ") ? `#${node.id}` : "";
  if (id) return `${tag}${id}`;
  const classes = Array.from(node.classList || [])
    .filter((c) => c && !c.startsWith("is-") && !c.startsWith("kc-"))
    .slice(0, 2)
    .join(".");
  return classes ? `${tag}.${classes}` : tag;
}

export function getFriendlyElementLabel(node: Element): string {
  const explicit =
    node.getAttribute("data-clip-label") ||
    node.getAttribute("aria-label") ||
    node.getAttribute("title");
  if (explicit && explicit.trim().length > 0 && explicit.trim().length <= 28) {
    return explicit.trim();
  }
  const tag = node.tagName.toLowerCase();
  const tagNames: Record<string, string> = {
    header: "页眉区域",
    nav: "导航栏",
    main: "主体区域",
    article: "文章区块",
    section: "内容区块",
    aside: "侧边栏区块",
    footer: "页脚区域",
    form: "表单区块",
    table: "表格区块",
    ul: "列表区块",
    ol: "有序列表",
    figure: "图文容器",
    blockquote: "引用区块",
    pre: "代码块",
  };
  if (tagNames[tag]) {
    return tagNames[tag];
  }
  const text = (node.textContent || "").trim().replace(/\s+/g, " ");
  if (tag === "a" && text) return `链接：${text.slice(0, 14)}`;
  if (tag === "button" && text) return `按钮：${text.slice(0, 14)}`;
  if (tag === "img") {
    const alt = (node.getAttribute("alt") || "").trim();
    return alt ? `图片：${alt.slice(0, 14)}` : "图片元素";
  }
  if (/^h[1-6]$/.test(tag) && text) return `标题：${text.slice(0, 14)}`;
  return getShortElementSelector(node);
}

function getEffectiveBackground(node: Element): {
  ownBg: string;
  effectiveBg: string;
  needsBackfill: boolean;
} {
  const ownBg = window.getComputedStyle(node).backgroundColor || "transparent";
  const isTransparent = (bg: string) =>
    !bg || bg === "transparent" || bg === "rgba(0, 0, 0, 0)";
  if (!isTransparent(ownBg)) {
    return { ownBg, effectiveBg: ownBg, needsBackfill: false };
  }
  let cur: Element | null = node.parentElement;
  while (cur) {
    const bg = window.getComputedStyle(cur).backgroundColor;
    if (!isTransparent(bg)) {
      return { ownBg, effectiveBg: bg, needsBackfill: true };
    }
    cur = cur.parentElement;
  }
  return { ownBg, effectiveBg: "#ffffff", needsBackfill: true };
}

class DefaultStyleProbe {
  private iframe: HTMLIFrameElement | null = null;
  private cache = new Map<string, Map<string, string>>();

  constructor() {
    try {
      const iframe = document.createElement("iframe");
      iframe.setAttribute("aria-hidden", "true");
      iframe.setAttribute("data-karakeep-clip-ui", "true");
      iframe.style.cssText =
        "position:fixed;width:0;height:0;border:0;visibility:hidden;pointer-events:none;left:-9999px;top:-9999px;";
      document.documentElement.appendChild(iframe);
      if (iframe.contentDocument && iframe.contentWindow) {
        this.iframe = iframe;
      } else {
        iframe.remove();
      }
    } catch {
      this.iframe = null;
    }
  }

  getDefaults(tagName: string): Map<string, string> | null {
    const key = tagName.toLowerCase();
    const cached = this.cache.get(key);
    if (cached) return cached;
    if (!this.iframe?.contentDocument || !this.iframe.contentWindow) {
      return null;
    }
    try {
      const doc = this.iframe.contentDocument;
      const win = this.iframe.contentWindow;
      const isSvg =
        key === "svg" ||
        key === "path" ||
        key === "circle" ||
        key === "rect" ||
        key === "line" ||
        key === "polygon" ||
        key === "polyline" ||
        key === "g";
      const probe = isSvg
        ? doc.createElementNS("http://www.w3.org/2000/svg", key)
        : doc.createElement(key);
      if (key === "a") {
        probe.setAttribute("href", "#");
      }
      doc.body.appendChild(probe);
      const cs = win.getComputedStyle(probe);
      const map = new Map<string, string>();
      for (const prop of CAPTURED_STYLE_PROPS) {
        map.set(prop, cs.getPropertyValue(prop));
      }
      probe.remove();
      this.cache.set(key, map);
      return map;
    } catch {
      return null;
    }
  }

  dispose() {
    this.iframe?.remove();
    this.iframe = null;
    this.cache.clear();
  }
}

async function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () =>
      reject(reader.error ?? new Error("FileReader failed"));
    reader.readAsDataURL(blob);
  });
}

function tryDrawImageToDataUrl(img: HTMLImageElement): string | null {
  try {
    if (!img.complete || img.naturalWidth === 0 || img.naturalHeight === 0) {
      return null;
    }
    const maxDim = 2048;
    const scale = Math.min(
      1,
      maxDim / Math.max(img.naturalWidth, img.naturalHeight),
    );
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(img.naturalWidth * scale));
    canvas.height = Math.max(1, Math.round(img.naturalHeight * scale));
    const ctx = canvas.getContext("2d");
    if (!ctx) return null;
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    const dataUrl = canvas.toDataURL("image/png");
    if (dataUrl.length > MAX_SINGLE_RESOURCE_BYTES * 1.4) {
      return null;
    }
    return dataUrl;
  } catch {
    // Tainted cross-origin canvas
    return null;
  }
}

function shouldKeepExplicitSize(
  liveEl: Element,
  cs: CSSStyleDeclaration,
  isRoot: boolean,
): { keepWidth: boolean; keepHeight: boolean } {
  const tag = liveEl.tagName.toLowerCase();
  if (REPLACED_OR_GRAPHIC_TAGS.has(tag)) {
    return { keepWidth: true, keepHeight: true };
  }
  if (isRoot) {
    return { keepWidth: false, keepHeight: false };
  }
  const hasVisibleChildren =
    liveEl.children.length > 0 || (liveEl.textContent || "").trim().length > 0;
  // Decorative empty elements (dividers, colored dots, spacer badges) need exact box dimensions.
  if (!hasVisibleChildren) {
    return { keepWidth: true, keepHeight: true };
  }
  const rect = liveEl.getBoundingClientRect();
  const isSmallIconOrAvatar =
    rect.width > 0 && rect.width <= 64 && rect.height > 0 && rect.height <= 64;
  if (isSmallIconOrAvatar) {
    return { keepWidth: true, keepHeight: true };
  }
  const inlineStyle = (liveEl as HTMLElement).style;
  const hasInlineW = Boolean(inlineStyle?.width);
  const hasInlineH = Boolean(inlineStyle?.height);
  const isPositionedAbs = cs.position === "absolute";
  return {
    keepWidth: hasInlineW || isPositionedAbs,
    keepHeight: hasInlineH || isPositionedAbs,
  };
}

function collectReferencedSvgSymbols(
  cloneRoot: Element,
  liveDocument: Document,
): { svgDefsMarkup: string; strippedCount: number } {
  const referencedIds = new Set<string>();
  const uses = cloneRoot.querySelectorAll("use");
  uses.forEach((useEl) => {
    const raw =
      useEl.getAttribute("href") || useEl.getAttribute("xlink:href") || "";
    const trimmed = raw.trim();
    if (trimmed.startsWith("#") && trimmed.length > 1) {
      referencedIds.add(trimmed.slice(1));
    }
  });
  if (referencedIds.size === 0) {
    return { svgDefsMarkup: "", strippedCount: 0 };
  }

  let strippedCount = 0;
  const defsParts: string[] = [];
  referencedIds.forEach((id) => {
    if (cloneRoot.querySelector(`#${CSS.escape(id)}`)) {
      return; // Already inside clipped subtree
    }
    const found = liveDocument.getElementById(id);
    if (!found) return;
    const clonedSym = found.cloneNode(true) as Element;
    clonedSym
      .querySelectorAll("script, foreignObject, iframe, object, embed")
      .forEach((bad) => {
        bad.remove();
        strippedCount += 1;
      });
    [clonedSym, ...Array.from(clonedSym.querySelectorAll("*"))].forEach((n) => {
      Array.from(n.attributes).forEach((a) => {
        if (a.name.toLowerCase().startsWith("on")) {
          n.removeAttribute(a.name);
          strippedCount += 1;
        }
      });
    });
    defsParts.push(clonedSym.outerHTML);
  });

  if (defsParts.length === 0) {
    return { svgDefsMarkup: "", strippedCount };
  }

  return {
    svgDefsMarkup: `<svg xmlns="http://www.w3.org/2000/svg" aria-hidden="true" style="position:absolute;width:0;height:0;overflow:hidden"><defs>${defsParts.join("")}</defs></svg>`,
    strippedCount,
  };
}

export async function captureElementAsStaticHtml(
  targetEl: Element,
  options: CaptureElementOptions = {},
): Promise<ClipCaptureResult> {
  const baseUrl = window.location.href;
  const docBody = document.body || document.documentElement;
  const totalPageNodes = docBody.querySelectorAll("*").length;
  const targetRect = targetEl.getBoundingClientRect();
  const rootComputed = window.getComputedStyle(targetEl);
  const bgInfo = getEffectiveBackground(targetEl);

  const probe = new DefaultStyleProbe();
  const styleRuleMap = new Map<string, string>(); // declaration block -> className
  const extraPseudoRules: string[] = [];
  let classCounter = 0;

  let keptNodes = 0;
  let strippedScripts = 0;
  let strippedHandlers = 0;
  let preservedLinks = 0;
  let strippedDangerousLinks = 0;
  let totalImages = 0;
  let inlinedImages = 0;
  let inlinedTotalBytes = 0;
  const failedItems: FailedResourceItem[] = [];
  const inlinedUrlCache = new Map<
    string,
    { dataUrl: string | null; reason?: string }
  >();

  async function inlineExternalImageUrl(
    resolvedUrl: string,
    liveImg?: HTMLImageElement,
  ): Promise<{ dataUrl: string | null; reason?: string }> {
    const cached = inlinedUrlCache.get(resolvedUrl);
    if (cached) return cached;

    if (inlinedTotalBytes >= MAX_TOTAL_INLINED_BYTES) {
      const res = { dataUrl: null, reason: "超过单次离线内联体积上限 (12 MB)" };
      inlinedUrlCache.set(resolvedUrl, res);
      return res;
    }

    // 1. Try in-page fetch (works for same-origin, blob:, and CORS-enabled assets)
    try {
      const resp = await fetch(resolvedUrl, {
        credentials: "include",
        signal: AbortSignal.timeout(8_000),
      });
      if (resp.ok) {
        const blob = await resp.blob();
        if (
          blob.size > 0 &&
          blob.size <= MAX_SINGLE_RESOURCE_BYTES &&
          blob.type.toLowerCase().startsWith("image/")
        ) {
          const rawDataUrl = await blobToDataUrl(blob);
          const safe = sanitizeImageDataUrl(rawDataUrl);
          if (safe) {
            inlinedTotalBytes += blob.size;
            const res = { dataUrl: safe };
            inlinedUrlCache.set(resolvedUrl, res);
            return res;
          }
        }
      }
    } catch {
      // Likely cross-origin CORS blocked; continue to canvas & background fallback
    }

    // 2. Try drawing already-decoded image via canvas (succeeds if CORS clean)
    if (liveImg) {
      const canvasData = tryDrawImageToDataUrl(liveImg);
      if (canvasData) {
        inlinedTotalBytes += canvasData.length;
        const res = { dataUrl: canvasData };
        inlinedUrlCache.set(resolvedUrl, res);
        return res;
      }
    }

    // 3. Ask extension background service worker to fetch cross-origin image
    if (options.fetchResourceViaBackground) {
      try {
        const bgResp = await options.fetchResourceViaBackground(resolvedUrl);
        if (bgResp.ok && bgResp.dataUrl) {
          const safe = sanitizeImageDataUrl(bgResp.dataUrl);
          if (safe) {
            inlinedTotalBytes += safe.length;
            const res = { dataUrl: safe };
            inlinedUrlCache.set(resolvedUrl, res);
            return res;
          }
        }
        const res = {
          dataUrl: null,
          reason: bgResp.error || "跨域资源未能离线内联（已保留原安全链接）",
        };
        inlinedUrlCache.set(resolvedUrl, res);
        return res;
      } catch (err) {
        const res = {
          dataUrl: null,
          reason:
            err instanceof Error
              ? err.message
              : "后台抓取跨域资源失败（已保留原安全链接）",
        };
        inlinedUrlCache.set(resolvedUrl, res);
        return res;
      }
    }

    const res = {
      dataUrl: null,
      reason: "跨域图片无法内联（已保留原安全链接）",
    };
    inlinedUrlCache.set(resolvedUrl, res);
    return res;
  }

  function registerStyleClass(decls: string[]): string | null {
    if (decls.length === 0) return null;
    const key = decls.join(";");
    let cls = styleRuleMap.get(key);
    if (!cls) {
      classCounter += 1;
      cls = `kc-${classCounter}`;
      styleRuleMap.set(key, cls);
    }
    return cls;
  }

  async function processCssBackgroundImage(rawBgImg: string): Promise<string> {
    if (!rawBgImg || rawBgImg === "none" || !rawBgImg.includes("url(")) {
      return rawBgImg;
    }
    const urls = extractCssUrls(rawBgImg);
    if (urls.length === 0) return rawBgImg;

    let result = rawBgImg;
    for (const rawUrl of urls) {
      const checked = sanitizeImageSrcUrl(rawUrl, baseUrl);
      if (checked.strippedDangerous || !checked.safeSrc) {
        strippedHandlers += 1;
        return "none";
      }
      totalImages += 1;
      if (checked.isDataUrl) {
        inlinedImages += 1;
        continue;
      }
      const inlined = await inlineExternalImageUrl(checked.safeSrc);
      if (inlined.dataUrl) {
        inlinedImages += 1;
        result = result.split(rawUrl).join(inlined.dataUrl);
      } else {
        failedItems.push({
          url: checked.safeSrc,
          reason: inlined.reason || "背景图未能离线内联",
        });
      }
    }
    return result;
  }

  async function capturePseudoElement(
    liveEl: Element,
    pseudo: "::before" | "::after",
    assignedClass: string,
  ) {
    const pcs = window.getComputedStyle(liveEl, pseudo);
    const content = pcs.getPropertyValue("content");
    if (!content || content === "none" || content === "normal") {
      return;
    }
    const decls: string[] = [];
    for (const prop of PSEUDO_STYLE_PROPS) {
      let val = pcs.getPropertyValue(prop);
      if (!val) continue;
      if (prop === "background-image" && val.includes("url(")) {
        val = await processCssBackgroundImage(val);
      }
      if (
        (prop === "background-color" &&
          (val === "rgba(0, 0, 0, 0)" || val === "transparent")) ||
        (SKIP_DEFAULT_VALUES[prop]?.has(val) ?? false)
      ) {
        continue;
      }
      if (
        prop.startsWith("border-") &&
        prop.endsWith("-width") &&
        val === "0px"
      ) {
        continue;
      }
      if (
        prop.startsWith("border-") &&
        prop.endsWith("-style") &&
        val === "none"
      ) {
        continue;
      }
      if (
        (prop.startsWith("margin-") || prop.startsWith("padding-")) &&
        val === "0px"
      ) {
        continue;
      }
      decls.push(`${prop}:${val}`);
    }
    if (decls.length > 0) {
      extraPseudoRules.push(`.${assignedClass}${pseudo}{${decls.join(";")}}`);
    }
  }

  async function buildDeclsForElement(
    liveEl: Element,
    isRoot: boolean,
  ): Promise<string[]> {
    const tag = liveEl.tagName.toLowerCase();
    const cs = window.getComputedStyle(liveEl);
    const defaults = probe.getDefaults(tag);
    const decls: string[] = [];
    const { keepWidth, keepHeight } = shouldKeepExplicitSize(
      liveEl,
      cs,
      isRoot,
    );

    for (const prop of CAPTURED_STYLE_PROPS) {
      if (isRoot && ROOT_STRIPPED_PROPS.has(prop)) {
        continue;
      }
      let val = cs.getPropertyValue(prop);
      if (!val) continue;

      if (isRoot && prop === "position") {
        if (val === "fixed" || val === "sticky" || val === "absolute") {
          val = "relative";
        }
      }

      if (prop === "grid-template-columns" && val !== "none") {
        val = convertResolvedGridTracks(val);
      }

      if (prop === "background-image" && val.includes("url(")) {
        val = await processCssBackgroundImage(val);
      }

      // Skip border color/style if border width on that side is 0px
      const borderSideMatch =
        /^border-(top|right|bottom|left)-(style|color)$/.exec(prop);
      if (borderSideMatch) {
        const w = cs.getPropertyValue(`border-${borderSideMatch[1]}-width`);
        if (!w || w === "0px") continue;
      }
      if (
        prop.startsWith("border-") &&
        prop.endsWith("-width") &&
        val === "0px"
      ) {
        continue;
      }
      if (prop.startsWith("outline-") && cs.outlineStyle === "none") {
        continue;
      }
      if (
        prop === "background-color" &&
        (val === "rgba(0, 0, 0, 0)" || val === "transparent")
      ) {
        continue;
      }
      if (
        prop.startsWith("border-") &&
        prop.endsWith("-radius") &&
        val === "0px"
      ) {
        continue;
      }
      if (
        (prop === "fill" ||
          prop === "stroke" ||
          prop.startsWith("stroke-") ||
          prop === "fill-opacity") &&
        !(liveEl instanceof SVGElement)
      ) {
        continue;
      }

      const defaultVal = defaults?.get(prop);
      if (defaultVal !== undefined) {
        if (defaultVal === val) {
          // Always keep explicit display on flex/grid containers and font/color on root
          const forceKeep =
            (isRoot &&
              (prop === "color" ||
                prop === "font-family" ||
                prop === "font-size" ||
                prop === "line-height")) ||
            (prop === "display" &&
              (val.includes("flex") || val.includes("grid")));
          if (!forceKeep) continue;
        }
      } else if (SKIP_DEFAULT_VALUES[prop]?.has(val)) {
        continue;
      }

      decls.push(`${prop}:${val}`);
    }

    if (keepWidth) {
      const w = cs.getPropertyValue("width");
      if (w && w !== "auto" && w !== "0px") {
        decls.push(`width:${w}`);
      }
    }
    if (keepHeight) {
      const h = cs.getPropertyValue("height");
      if (h && h !== "auto" && h !== "0px") {
        decls.push(`height:${h}`);
      }
    }

    // Ensure readable text inside clipped sections remains selectable
    if (
      !REPLACED_OR_GRAPHIC_TAGS.has(tag) &&
      tag !== "button" &&
      cs.getPropertyValue("user-select") === "none"
    ) {
      decls.push("user-select:text");
    }

    return decls;
  }

  async function cloneAndSanitizeNode(
    liveNode: Node,
    isRoot: boolean,
  ): Promise<Node | null> {
    if (liveNode.nodeType === Node.TEXT_NODE) {
      return document.createTextNode(liveNode.textContent || "");
    }
    if (liveNode.nodeType !== Node.ELEMENT_NODE) {
      return null;
    }

    const liveEl = liveNode as Element;
    if (liveEl.getAttribute("data-karakeep-clip-ui") === "true") {
      return null;
    }

    const tag = liveEl.tagName.toLowerCase();
    if (FORBIDDEN_TAGS.has(tag)) {
      if (tag === "script") strippedScripts += 1;
      else strippedHandlers += 1;
      return null;
    }

    // Skip display:none hidden nodes so invisible modals/popovers don't clutter output
    const cs = window.getComputedStyle(liveEl);
    if (!isRoot && cs.display === "none") {
      return null;
    }

    keptNodes += 1;

    // Convert <canvas> into a static <img> snapshot
    if (tag === "canvas") {
      totalImages += 1;
      const imgEl = document.createElement("img");
      imgEl.setAttribute(
        "alt",
        liveEl.getAttribute("aria-label") || "画布截图",
      );
      try {
        const dataUrl = (liveEl as HTMLCanvasElement).toDataURL("image/png");
        imgEl.setAttribute("src", dataUrl);
        inlinedImages += 1;
      } catch {
        failedItems.push({
          url: "(canvas)",
          reason: "跨域污染画布无法导出静态图像",
        });
      }
      const decls = await buildDeclsForElement(liveEl, isRoot);
      const cls = registerStyleClass(decls);
      if (cls) imgEl.setAttribute("class", cls);
      return imgEl;
    }

    // Handle <picture>: collapse directly to its inner <img> so offline data URL always renders
    if (tag === "picture") {
      const innerImg = liveEl.querySelector("img");
      if (innerImg) {
        return cloneAndSanitizeNode(innerImg, isRoot);
      }
      return null;
    }

    const isSvg = liveEl instanceof SVGElement;
    const clonedEl = isSvg
      ? document.createElementNS("http://www.w3.org/2000/svg", liveEl.tagName)
      : document.createElement(tag);

    // Copy safe structural/semantic attributes only (strip class/style/on*/dangerous attrs)
    for (const attr of Array.from(liveEl.attributes)) {
      const name = attr.name;
      const lower = name.toLowerCase();

      if (
        lower.startsWith("on") ||
        lower === "formaction" ||
        lower === "srcdoc"
      ) {
        strippedHandlers += 1;
        continue;
      }
      if (
        lower === "style" ||
        lower === "class" ||
        lower === "srcset" ||
        lower === "sizes" ||
        lower === "loading" ||
        lower === "decoding" ||
        lower === "crossorigin" ||
        lower === "integrity" ||
        lower === "nonce" ||
        lower === "contenteditable" ||
        lower === "draggable" ||
        lower.startsWith("data-karakeep-")
      ) {
        continue;
      }

      if (tag === "a" && lower === "href") {
        const sanitized = sanitizeHrefUrl(attr.value, baseUrl);
        if (sanitized.safeHref) {
          clonedEl.setAttribute("href", sanitized.safeHref);
          preservedLinks += 1;
          if (sanitized.isExternal) {
            clonedEl.setAttribute("target", "_blank");
            clonedEl.setAttribute("rel", "noopener noreferrer");
          }
        } else if (sanitized.strippedDangerous) {
          strippedDangerousLinks += 1;
          strippedHandlers += 1;
        }
        continue;
      }

      if (tag === "img" && lower === "src") {
        // Handled explicitly below via currentSrc + inliner
        continue;
      }

      if (
        tag === "form" &&
        (lower === "action" || lower === "method" || lower === "target")
      ) {
        strippedHandlers += 1;
        continue;
      }

      if (isSvg && (lower === "href" || lower === "xlink:href")) {
        const trimmed = attr.value.trim();
        if (trimmed.startsWith("#")) {
          clonedEl.setAttribute(name, trimmed);
        } else {
          strippedHandlers += 1;
        }
        continue;
      }

      if (
        lower === "id" ||
        lower === "alt" ||
        lower === "title" ||
        lower === "role" ||
        lower === "lang" ||
        lower === "dir" ||
        lower === "colspan" ||
        lower === "rowspan" ||
        lower === "scope" ||
        lower === "headers" ||
        lower === "start" ||
        lower === "type" ||
        lower === "placeholder" ||
        lower === "name" ||
        lower.startsWith("aria-") ||
        isSvg
      ) {
        clonedEl.setAttribute(name, attr.value);
      }
    }

    // Staticize interactive form controls & buttons
    if (tag === "button") {
      clonedEl.setAttribute("type", "button");
    } else if (tag === "input") {
      const liveInput = liveEl as HTMLInputElement;
      const inputType = (liveInput.type || "text").toLowerCase();
      if (inputType === "password") {
        clonedEl.setAttribute("value", "");
      } else if (inputType === "checkbox" || inputType === "radio") {
        if (liveInput.checked) clonedEl.setAttribute("checked", "");
        clonedEl.setAttribute("disabled", "");
      } else {
        clonedEl.setAttribute("value", liveInput.value || "");
        clonedEl.setAttribute("readonly", "");
      }
    } else if (tag === "textarea") {
      const liveTa = liveEl as HTMLTextAreaElement;
      clonedEl.textContent = liveTa.value || "";
      clonedEl.setAttribute("readonly", "");
    } else if (tag === "select") {
      clonedEl.setAttribute("disabled", "");
    } else if (tag === "option") {
      if ((liveEl as HTMLOptionElement).selected) {
        clonedEl.setAttribute("selected", "");
      }
    }

    // Inline <img> resource
    if (tag === "img") {
      const liveImg = liveEl as HTMLImageElement;
      const rawSrc = liveImg.currentSrc || liveImg.getAttribute("src") || "";
      const checked = sanitizeImageSrcUrl(rawSrc, baseUrl);
      if (checked.strippedDangerous) {
        strippedHandlers += 1;
      } else if (checked.safeSrc) {
        totalImages += 1;
        if (checked.isDataUrl) {
          clonedEl.setAttribute("src", checked.safeSrc);
          inlinedImages += 1;
        } else {
          const inlined = await inlineExternalImageUrl(
            checked.safeSrc,
            liveImg,
          );
          if (inlined.dataUrl) {
            clonedEl.setAttribute("src", inlined.dataUrl);
            inlinedImages += 1;
          } else {
            clonedEl.setAttribute("src", checked.safeSrc);
            failedItems.push({
              url: checked.safeSrc,
              reason: inlined.reason || "图片未能离线内联",
            });
          }
        }
      }
    }

    // Capture minimal computed styles & deduplicate into class
    const decls = await buildDeclsForElement(liveEl, isRoot);
    const cls = registerStyleClass(decls);
    if (cls) {
      clonedEl.setAttribute("class", cls);
      if (!isSvg) {
        await capturePseudoElement(liveEl, "::before", cls);
        await capturePseudoElement(liveEl, "::after", cls);
      }
    }

    // Recurse children (except textarea whose value was captured above)
    if (tag !== "textarea") {
      for (const child of Array.from(liveEl.childNodes)) {
        const clonedChild = await cloneAndSanitizeNode(child, false);
        if (clonedChild) {
          clonedEl.appendChild(clonedChild);
        }
      }
    }

    return clonedEl;
  }

  try {
    const clonedRoot = (await cloneAndSanitizeNode(
      targetEl,
      true,
    )) as Element | null;
    if (!clonedRoot) {
      throw new Error("无法序列化当前选中的元素。");
    }

    const { svgDefsMarkup, strippedCount } = collectReferencedSvgSymbols(
      clonedRoot,
      document,
    );
    strippedHandlers += strippedCount;

    const cssRules: string[] = [];
    styleRuleMap.forEach((cls, declText) => {
      cssRules.push(`.${cls}{${declText}}`);
    });
    const allCss = [...cssRules, ...extraPseudoRules].join("\n");

    const label = getFriendlyElementLabel(targetEl);
    const selector = getShortElementSelector(targetEl);
    const rawPageTitle = (document.title || "").trim();
    const title = rawPageTitle
      ? `${rawPageTitle.slice(0, 60)} · ${label}`
      : label;

    const textSummary = (clonedRoot.textContent || "")
      .replace(/\s+/g, " ")
      .trim()
      .slice(0, 400);

    const html = buildStandaloneClipDocument({
      title,
      sourceUrl: baseUrl,
      clipLabel: label,
      clipSelector: selector,
      capturedAt: new Date().toISOString(),
      capturedWidth: targetRect.width || 600,
      rootColor: rootComputed.color || "#18181b",
      rootFontFamily:
        rootComputed.fontFamily ||
        '"Inter", "PingFang SC", "Microsoft YaHei", sans-serif',
      rootFontSize: rootComputed.fontSize || "14px",
      rootLineHeight: rootComputed.lineHeight || "1.5",
      surfaceBackground: bgInfo.effectiveBg,
      needsSurfaceBackfill: bgInfo.needsBackfill,
      extractedCss: allCss,
      svgDefsMarkup,
      clippedBodyMarkup: clonedRoot.outerHTML,
    });

    const safety = auditStaticHtmlSafety(html);
    const bytes = new Blob([html], { type: "text/html;charset=utf-8" }).size;

    return {
      html,
      filename: buildClipFilename(title),
      title,
      label,
      selector,
      sourceUrl: baseUrl,
      textSummary:
        textSummary ||
        `网页局部收藏（${label}）\n来源：${escapeHtmlAttr(baseUrl)}`,
      width: Math.round(targetRect.width),
      height: Math.round(targetRect.height),
      keptNodes,
      excludedNodes: Math.max(0, totalPageNodes - keptNodes),
      cssRulesCount: cssRules.length + extraPseudoRules.length,
      imageStats: {
        total: totalImages,
        inlined: inlinedImages,
        failed: failedItems.length,
        failedItems,
      },
      linkStats: {
        preserved: preservedLinks,
        strippedDangerous: strippedDangerousLinks,
      },
      strippedScripts,
      strippedHandlers,
      bytes,
      safetyIssues: safety.issues,
    };
  } finally {
    probe.dispose();
  }
}
