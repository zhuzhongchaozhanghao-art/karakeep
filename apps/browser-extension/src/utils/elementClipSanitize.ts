/**
 * Pure sanitization, URL validation, Grid-track normalization, and static HTML
 * document assembly helpers for webpage element clipping.
 *
 * Kept free of `chrome.*` and DOM globals so it can be unit-tested directly.
 */

const SAFE_DATA_IMAGE_RE =
  /^data:image\/(png|jpe?g|webp|gif|avif|bmp|x-icon|vnd\.microsoft\.icon|svg\+xml)(?:;charset=[^;,]+)?(?:;base64)?,/i;

const DANGEROUS_SCHEME_RE =
  /^\s*(?:javascript|vbscript|data|file|blob|filesystem):/i;

export interface SanitizedHref {
  safeHref: string | null;
  strippedDangerous: boolean;
  isExternal: boolean;
}

export function stripControlChars(value: string): string {
  // eslint-disable-next-line no-control-regex -- intentionally removing ASCII control bytes from URLs
  return value.replace(/[\u0000-\u001F\u007F]/g, "").trim();
}

export function sanitizeHrefUrl(
  rawHref: string | null | undefined,
  baseUrl: string,
): SanitizedHref {
  if (!rawHref) {
    return { safeHref: null, strippedDangerous: false, isExternal: false };
  }
  const cleaned = stripControlChars(rawHref);
  if (!cleaned) {
    return { safeHref: null, strippedDangerous: false, isExternal: false };
  }
  if (cleaned.startsWith("#")) {
    return { safeHref: cleaned, strippedDangerous: false, isExternal: false };
  }
  if (DANGEROUS_SCHEME_RE.test(cleaned)) {
    return { safeHref: null, strippedDangerous: true, isExternal: false };
  }

  try {
    const resolved = new URL(cleaned, baseUrl);
    if (resolved.protocol === "http:" || resolved.protocol === "https:") {
      return {
        safeHref: resolved.toString(),
        strippedDangerous: false,
        isExternal: true,
      };
    }
    if (resolved.protocol === "mailto:") {
      return {
        safeHref: resolved.toString(),
        strippedDangerous: false,
        isExternal: false,
      };
    }
    return { safeHref: null, strippedDangerous: true, isExternal: false };
  } catch {
    return { safeHref: null, strippedDangerous: true, isExternal: false };
  }
}

export function sanitizeSvgMarkup(svgText: string): string {
  return svgText
    .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, "")
    .replace(/<foreignObject\b[^>]*>[\s\S]*?<\/foreignObject>/gi, "")
    .replace(/\s+on[a-z0-9_-]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, "")
    .replace(
      /\s+(?:xlink:)?href\s*=\s*(?:"\s*(?:javascript|vbscript|data:text\/html)[^"]*"|'\s*(?:javascript|vbscript|data:text\/html)[^']*')/gi,
      "",
    );
}

export function sanitizeImageDataUrl(dataUrl: string): string | null {
  const cleaned = stripControlChars(dataUrl);
  if (!SAFE_DATA_IMAGE_RE.test(cleaned)) {
    return null;
  }
  if (/^data:image\/svg\+xml/i.test(cleaned)) {
    const commaIdx = cleaned.indexOf(",");
    if (commaIdx === -1) return null;
    const header = cleaned.slice(0, commaIdx);
    const payload = cleaned.slice(commaIdx + 1);
    const isBase64 = /;base64$/i.test(header);
    try {
      const decoded = isBase64
        ? atob(payload.replace(/\s+/g, ""))
        : decodeURIComponent(payload);
      const sanitized = sanitizeSvgMarkup(decoded);
      if (isBase64) {
        return `${header},${btoa(sanitized)}`;
      }
      return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(sanitized)}`;
    } catch {
      return null;
    }
  }
  return cleaned;
}

export function sanitizeImageSrcUrl(
  rawSrc: string | null | undefined,
  baseUrl: string,
): { safeSrc: string | null; isDataUrl: boolean; strippedDangerous: boolean } {
  if (!rawSrc) {
    return { safeSrc: null, isDataUrl: false, strippedDangerous: false };
  }
  const cleaned = stripControlChars(rawSrc);
  if (!cleaned) {
    return { safeSrc: null, isDataUrl: false, strippedDangerous: false };
  }
  if (/^data:/i.test(cleaned)) {
    const safeData = sanitizeImageDataUrl(cleaned);
    return {
      safeSrc: safeData,
      isDataUrl: safeData !== null,
      strippedDangerous: safeData === null,
    };
  }
  if (/^(?:javascript|vbscript|file):/i.test(cleaned)) {
    return { safeSrc: null, isDataUrl: false, strippedDangerous: true };
  }
  try {
    const resolved = new URL(cleaned, baseUrl);
    if (resolved.protocol === "http:" || resolved.protocol === "https:") {
      return {
        safeSrc: resolved.toString(),
        isDataUrl: false,
        strippedDangerous: false,
      };
    }
    return { safeSrc: null, isDataUrl: false, strippedDangerous: true };
  } catch {
    return { safeSrc: null, isDataUrl: false, strippedDangerous: true };
  }
}

export function extractCssUrls(cssValue: string): string[] {
  const urls: string[] = [];
  const regex = /url\(\s*(?:"([^"]*)"|'([^']*)'|([^)"']+))\s*\)/gi;
  let match: RegExpExecArray | null;
  while ((match = regex.exec(cssValue)) !== null) {
    const raw = (match[1] ?? match[2] ?? match[3] ?? "").trim();
    if (raw) urls.push(raw);
  }
  return urls;
}

/**
 * Convert getComputedStyle() resolved pixel grid tracks (e.g. "158.6px 158.6px 158.6px")
 * into responsive proportional `fr` tracks so exported grids keep desktop proportions
 * while adapting cleanly on narrow mobile screens without horizontal overflow.
 */
export function convertResolvedGridTracks(gridTemplateColumns: string): string {
  const trimmed = gridTemplateColumns.trim();
  if (
    !trimmed ||
    trimmed === "none" ||
    /fr|auto|%|minmax|repeat/i.test(trimmed)
  ) {
    return trimmed;
  }

  const tokens = trimmed.split(/\s+/);
  if (tokens.length < 2) {
    return trimmed;
  }

  const pxValues: number[] = [];
  for (const token of tokens) {
    const match = /^(\d+(?:\.\d+)?)px$/i.exec(token);
    if (!match) return trimmed;
    const val = parseFloat(match[1]);
    if (!Number.isFinite(val) || val <= 0) return trimmed;
    pxValues.push(val);
  }

  const minVal = Math.min(...pxValues);
  const maxVal = Math.max(...pxValues);

  // Uniform multi-column grid (e.g. 3 equal cards/thumbnails)
  if (maxVal - minVal <= 2.5 && minVal >= 65) {
    return `repeat(${pxValues.length}, minmax(0, 1fr))`;
  }

  // Mixed grid: keep narrow fixed icon columns (<= 64px) fixed, make wider tracks proportional
  const hasWideColumn = pxValues.some((v) => v > 64);
  if (!hasWideColumn) {
    return trimmed;
  }

  return pxValues
    .map((v) =>
      v <= 64
        ? `${Math.round(v)}px`
        : `minmax(0, ${Math.max(1, Math.round(v))}fr)`,
    )
    .join(" ");
}

export function escapeHtml(str: string): string {
  return str.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

export function escapeHtmlAttr(str: string): string {
  return escapeHtml(str).replace(/"/g, "&quot;").replace(/'/g, "&#39;");
}

export function buildClipFilename(title: string): string {
  const cleaned = title
    .replace(/[\\/:*?"<>|\r\n\t]+/g, "-")
    .replace(/\s+/g, "-")
    .replace(/-+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 48);
  return `karakeep-clip-${cleaned || "section"}.html`;
}

export function buildClipUploadFilename(title: string): string {
  const ascii = title
    .replace(/[^a-zA-Z0-9-_\s]/g, "_")
    .replace(/\s+/g, "_")
    .replace(/_+/g, "_")
    .replace(/^_|_$/g, "")
    .slice(0, 64);
  return `karakeep_clip_${ascii || "section"}.html`;
}

export type ClipBookmarkTarget =
  | { mode: "link"; url: string }
  | { mode: "link-fragment"; url: string }
  | { mode: "text-attachment"; sourceUrl: string };

/**
 * Determine how to persist an element clip against existing Karakeep bookmark APIs
 * without overwriting an already-saved full-page bookmark on the same URL.
 */
export function buildClipBookmarkTarget(
  sourceUrl: string,
  alreadyExistsForUrl: boolean,
  uniqueToken: string,
): ClipBookmarkTarget {
  if (!alreadyExistsForUrl) {
    return { mode: "link", url: sourceUrl };
  }
  try {
    const parsed = new URL(sourceUrl);
    if (!parsed.hash) {
      const safeToken =
        uniqueToken.replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 16) || "clip";
      parsed.hash = `karakeep-clip-${safeToken}`;
      return { mode: "link-fragment", url: parsed.toString() };
    }
  } catch {
    // Fall through to text + attachment fallback
  }
  return { mode: "text-attachment", sourceUrl };
}

export interface StandaloneClipDocParams {
  title: string;
  sourceUrl: string;
  clipLabel: string;
  clipSelector: string;
  capturedAt: string;
  capturedWidth: number;
  rootColor: string;
  rootFontFamily: string;
  rootFontSize: string;
  rootLineHeight: string;
  surfaceBackground: string;
  needsSurfaceBackfill: boolean;
  extractedCss: string;
  svgDefsMarkup: string;
  clippedBodyMarkup: string;
}

export function buildStandaloneClipDocument(
  params: StandaloneClipDocParams,
): string {
  const maxWidth = Math.max(220, Math.round(params.capturedWidth));
  const surfaceRule = params.needsSurfaceBackfill
    ? `background: ${params.surfaceBackground}; padding: 14px; border-radius: 10px; border: 1px solid rgba(128, 128, 128, 0.16);`
    : "";

  const baseCss = [
    "*, *::before, *::after { box-sizing: border-box; }",
    `html, body { margin: 0; padding: 0; background: #f3f4f6; color: ${params.rootColor}; font-family: ${params.rootFontFamily}; font-size: ${params.rootFontSize}; line-height: ${params.rootLineHeight}; -webkit-font-smoothing: antialiased; }`,
    ".kk-clip-stage { padding: 20px 14px; display: flex; justify-content: center; align-items: flex-start; }",
    `.kk-clip-frame { width: 100%; max-width: ${maxWidth}px; min-width: 0; ${surfaceRule} }`,
    ".kk-clip-frame img { max-width: 100%; }",
    ".kk-clip-frame a[href] { cursor: pointer; }",
    ".kk-clip-frame a[href]:hover { text-decoration: underline; }",
    ".kk-clip-frame a:not([href]) { text-decoration: none; cursor: default; }",
    "@media (max-width: 480px) { .kk-clip-stage { padding: 12px 10px; } }",
  ].join("\n");

  return [
    "<!DOCTYPE html>",
    '<html lang="zh-CN">',
    "<head>",
    '  <meta charset="UTF-8" />',
    '  <meta name="viewport" content="width=device-width, initial-scale=1.0" />',
    '  <meta name="generator" content="Karakeep Browser Extension Element Clip" />',
    `  <meta name="karakeep-clip-source" content="${escapeHtmlAttr(params.sourceUrl)}" />`,
    `  <meta name="karakeep-clip-label" content="${escapeHtmlAttr(params.clipLabel)}" />`,
    `  <meta name="karakeep-clip-selector" content="${escapeHtmlAttr(params.clipSelector)}" />`,
    `  <meta name="karakeep-clip-captured-at" content="${escapeHtmlAttr(params.capturedAt)}" />`,
    `  <title>${escapeHtml(params.title)}</title>`,
    "  <style>",
    baseCss,
    params.extractedCss ? `\n${params.extractedCss}` : "",
    "  </style>",
    "</head>",
    "<body>",
    params.svgDefsMarkup ? `  ${params.svgDefsMarkup}` : "",
    '  <main class="kk-clip-stage">',
    '    <div class="kk-clip-frame">',
    `      ${params.clippedBodyMarkup}`,
    "    </div>",
    "  </main>",
    "</body>",
    "</html>",
  ]
    .filter((line) => line !== "")
    .join("\n");
}

export interface StaticSafetyAudit {
  safe: boolean;
  issues: string[];
}

export function auditStaticHtmlSafety(html: string): StaticSafetyAudit {
  const issues: string[] = [];
  if (/<script\b/i.test(html)) issues.push("Contains <script> tag");
  if (/<iframe\b/i.test(html)) issues.push("Contains <iframe> tag");
  if (/<object\b/i.test(html)) issues.push("Contains <object> tag");
  if (/<embed\b/i.test(html)) issues.push("Contains <embed> tag");
  if (/<meta[^>]+http-equiv\s*=\s*["']?refresh/i.test(html)) {
    issues.push("Contains meta refresh");
  }
  if (/\s+on[a-z]{2,}\s*=/i.test(html)) {
    issues.push("Contains inline on* event attribute");
  }
  if (
    /(?:href|src|action|formaction)\s*=\s*["']\s*(?:javascript|vbscript):/i.test(
      html,
    )
  ) {
    issues.push("Contains javascript: or vbscript: URL");
  }
  if (/(?:href|src)\s*=\s*["']\s*data:\s*text\/html/i.test(html)) {
    issues.push("Contains data:text/html URL");
  }
  return { safe: issues.length === 0, issues };
}
