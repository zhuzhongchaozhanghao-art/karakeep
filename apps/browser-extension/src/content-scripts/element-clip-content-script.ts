/**
 * On-demand MV3 content script for Karakeep Webpage Element Clipping.
 *
 * Direct-submit workflow reusing Karakeep's existing saved-bookmark popup:
 *   hover highlight (+ optional ↑/↓ / Alt+Wheel / breadcrumb adjustment) ->
 *   click or Enter immediately captures static HTML & saves to Karakeep ->
 *   background opens the real BookmarkSavedPage UI (native action popup first,
 *   or minimal popup-window fallback) -> overlay dismisses cleanly.
 *
 * On save failure, keeps the captured snapshot in memory and shows a minimal
 * retry / export-HTML bar without duplicating the saved-success UI.
 */

import type {
  ClipFetchResourceResponse,
  ClipSaveToKarakeepResponse,
} from "../background/protocol";
import {
  captureElementAsStaticHtml,
  ClipCaptureResult,
  getFriendlyElementLabel,
  getShortElementSelector,
} from "../utils/elementClipSerializer";

declare global {
  interface Window {
    __karakeepElementClipLoaded__?: boolean;
    __karakeepElementClipStart__?: () => void;
  }
}

const HOST_ID = "karakeep-element-clip-host";
const ADJUST_MOVE_DEADZONE_PX = 12;

function createClipRequestId(): string {
  return `clip-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

const SHADOW_STYLES = `
:host {
  all: initial;
  font-family: "Inter", "PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
  color-scheme: dark;
  --kk-s0: #141416;
  --kk-s1: #18181b;
  --kk-s2: #1e1e22;
  --kk-s3: #26262b;
  --kk-border-sub: rgba(255, 255, 255, 0.065);
  --kk-border: rgba(255, 255, 255, 0.095);
  --kk-border-strong: rgba(255, 255, 255, 0.16);
  --kk-text-1: #ededef;
  --kk-text-2: #9b9ba5;
  --kk-text-3: #666670;
  --kk-accent: #5e6ad2;
  --kk-accent-hover: #6b76de;
  --kk-accent-bright: #818cf8;
  --kk-accent-soft: rgba(94, 106, 210, 0.16);
  --kk-accent-border: rgba(94, 106, 210, 0.5);
  --kk-ok: #34d399;
  --kk-ok-soft: rgba(52, 211, 153, 0.13);
  --kk-err: #f87171;
  --kk-err-soft: rgba(248, 113, 113, 0.14);
  --kk-mono: ui-monospace, "SFMono-Regular", "Cascadia Mono", Consolas, monospace;
}

*, *::before, *::after {
  box-sizing: border-box;
}

[hidden] {
  display: none !important;
}

.kk-root {
  position: fixed;
  inset: 0;
  z-index: 2147483647;
  pointer-events: none;
  font-family: "Inter", "PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
  color: var(--kk-text-1);
  -webkit-font-smoothing: antialiased;
}

button:focus-visible {
  outline: 2px solid var(--kk-accent-bright);
  outline-offset: 2px;
  box-shadow: 0 0 0 4px rgba(94, 106, 210, 0.25);
}

.kk-hud:focus {
  outline: none;
}

/* 4-Panel Spotlight Overlay */
.kk-spotlight {
  position: fixed;
  inset: 0;
  pointer-events: none;
  opacity: 0;
  transition: opacity 100ms ease;
}

.kk-spotlight.is-visible {
  opacity: 1;
}

.kk-mask {
  position: fixed;
  background: rgba(15, 15, 18, 0.34);
  pointer-events: none;
}

.kk-spotlight.is-locked .kk-mask {
  background: rgba(15, 15, 18, 0.52);
}

.kk-box {
  position: fixed;
  border: 2px dashed #5e6ad2;
  background: rgba(94, 106, 210, 0.1);
  border-radius: 4px;
  box-shadow: 0 0 0 1px rgba(255, 255, 255, 0.65);
  pointer-events: none;
}

.kk-spotlight.is-locked .kk-box {
  border: 2px solid #5e6ad2;
  background: rgba(94, 106, 210, 0.08);
  box-shadow: 0 0 0 1px rgba(255, 255, 255, 0.85), 0 0 0 4px rgba(94, 106, 210, 0.28);
}

.kk-tag {
  position: fixed;
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 3px 8px;
  border-radius: 5px;
  background: #18181b;
  border: 1px solid rgba(129, 140, 248, 0.65);
  color: #ededef;
  font-size: 11.5px;
  font-weight: 500;
  white-space: nowrap;
  max-width: calc(100vw - 24px);
  overflow: hidden;
  text-overflow: ellipsis;
  box-shadow: 0 4px 16px rgba(0, 0, 0, 0.45);
  pointer-events: none;
}

.kk-tag-dim {
  font-family: var(--kk-mono);
  font-size: 10.5px;
  color: #a5b4fc;
}

/* Floating Compact Karakeep HUD Bar */
.kk-hud-wrap {
  position: fixed;
  top: 12px;
  left: 50%;
  transform: translateX(-50%);
  width: min(920px, calc(100vw - 24px));
  pointer-events: auto;
  z-index: 2;
}

.kk-hud-wrap.is-bottom {
  top: auto;
  bottom: 12px;
}

.kk-hud-wrap[hidden] {
  display: none;
}

.kk-hud {
  background: rgba(24, 24, 27, 0.96);
  backdrop-filter: blur(10px);
  border: 1px solid var(--kk-accent-border);
  border-radius: 10px;
  padding: 10px 12px;
  box-shadow: 0 14px 36px rgba(0, 0, 0, 0.55);
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.kk-hud.is-error {
  border-color: rgba(248, 113, 113, 0.5);
}

.kk-hud.is-ok {
  border-color: rgba(52, 211, 153, 0.45);
}

.kk-hud-row {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 8px 10px;
}

.kk-hud-left {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
  min-width: 0;
  flex: 1;
}

.kk-brand-mark {
  width: 22px;
  height: 22px;
  border-radius: 5px;
  border: 1px solid var(--kk-border-strong);
  background: linear-gradient(180deg, #2a2a32 0%, #1c1c21 100%);
  display: grid;
  place-items: center;
  color: var(--kk-text-1);
  flex-shrink: 0;
}

.kk-pill {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  padding: 2px 8px;
  border-radius: 99px;
  font-size: 11px;
  font-weight: 500;
  background: var(--kk-accent-soft);
  border: 1px solid var(--kk-accent-border);
  color: #c7d2fe;
  white-space: nowrap;
}

.kk-pill-saving::before {
  content: "";
  width: 6px;
  height: 6px;
  border-radius: 99px;
  background: #818cf8;
  animation: kk-pulse 1s ease-in-out infinite;
}

@keyframes kk-pulse {
  0%, 100% { opacity: 0.35; }
  50% { opacity: 1; }
}

.kk-pill-ok {
  background: var(--kk-ok-soft);
  border-color: rgba(52, 211, 153, 0.34);
  color: #6ee7b7;
}

.kk-pill-err {
  background: var(--kk-err-soft);
  border-color: rgba(248, 113, 113, 0.42);
  color: #fecaca;
}

.kk-hud-text {
  font-size: 12px;
  color: var(--kk-text-2);
  min-width: 0;
  word-break: break-word;
}

.kk-hud-text.is-err {
  color: #fecaca;
}

.kk-hud-meta {
  font-family: var(--kk-mono);
  font-size: 11px;
  color: var(--kk-text-1);
  background: var(--kk-s0);
  border: 1px solid var(--kk-border-sub);
  border-radius: 5px;
  padding: 2px 7px;
  max-width: min(340px, 100%);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.kk-hud-actions {
  display: flex;
  align-items: center;
  gap: 6px;
  flex-wrap: wrap;
}

.kk-crumbs {
  display: flex;
  align-items: center;
  gap: 4px;
  flex-wrap: wrap;
  padding-top: 7px;
  border-top: 1px solid var(--kk-border-sub);
}

.kk-crumbs[hidden] {
  display: none;
}

.kk-crumbs-label {
  font-size: 11px;
  color: var(--kk-text-3);
  margin-right: 2px;
}

.kk-crumb {
  appearance: none;
  background: var(--kk-s0);
  border: 1px solid var(--kk-border);
  color: var(--kk-text-2);
  border-radius: 5px;
  padding: 2px 7px;
  font-size: 11px;
  font-family: inherit;
  cursor: pointer;
}

.kk-crumb:hover {
  background: var(--kk-s3);
  color: var(--kk-text-1);
}

.kk-crumb.is-current {
  background: var(--kk-accent-soft);
  border-color: var(--kk-accent-border);
  color: #e0e7ff;
  font-weight: 500;
}

.kk-crumb-sep {
  color: var(--kk-text-3);
  font-size: 11px;
}

/* Buttons */
.kk-btn {
  appearance: none;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 5px;
  height: 30px;
  padding: 0 10px;
  border-radius: 6px;
  font-family: inherit;
  font-size: 12px;
  font-weight: 500;
  cursor: pointer;
  white-space: nowrap;
  border: 1px solid var(--kk-border);
  background: var(--kk-s2);
  color: var(--kk-text-1);
  transition: background 120ms ease, border-color 120ms ease, color 120ms ease;
}

.kk-btn:hover:not(:disabled) {
  background: var(--kk-s3);
  border-color: var(--kk-border-strong);
}

.kk-btn:disabled {
  opacity: 0.42;
  cursor: not-allowed;
}

.kk-btn-primary {
  background: var(--kk-accent);
  border-color: rgba(255, 255, 255, 0.16);
  color: #ffffff;
}

.kk-btn-primary:hover:not(:disabled) {
  background: var(--kk-accent-hover);
  border-color: rgba(255, 255, 255, 0.24);
}

.kk-btn-ghost {
  background: transparent;
  border-color: transparent;
  color: var(--kk-text-2);
}

.kk-btn-ghost:hover:not(:disabled) {
  background: var(--kk-s3);
  border-color: var(--kk-border-sub);
  color: var(--kk-text-1);
}

.kk-kbd {
  display: inline-flex;
  align-items: center;
  padding: 0 4px;
  border-radius: 4px;
  font-family: var(--kk-mono);
  font-size: 10px;
  line-height: 1.5;
  background: rgba(255, 255, 255, 0.08);
  border: 1px solid rgba(255, 255, 255, 0.14);
  color: inherit;
}

.kk-toast {
  position: fixed;
  right: 16px;
  bottom: 16px;
  z-index: 5;
  background: var(--kk-s2);
  border: 1px solid var(--kk-accent-border);
  color: var(--kk-text-1);
  padding: 8px 12px;
  border-radius: 7px;
  font-size: 12px;
  box-shadow: 0 10px 26px rgba(0, 0, 0, 0.5);
  pointer-events: none;
  opacity: 0;
  transform: translateY(6px);
  transition: opacity 140ms ease, transform 140ms ease;
}

.kk-toast.is-show {
  opacity: 1;
  transform: translateY(0);
}
`;

class ElementClipSession {
  private host: HTMLDivElement | null = null;
  private shadow: ShadowRoot | null = null;
  private mode: "idle" | "picking" | "saving" | "failed" | "fallback-saved" =
    "idle";
  private hoveredEl: Element | null = null;
  private selectedEl: Element | null = null;
  private childHistory: Element[] = [];
  private isTargetAdjusted = false;
  private adjustedFromHud = false;
  private lastPointerX = 0;
  private lastPointerY = 0;
  private adjustedAnchorX = 0;
  private adjustedAnchorY = 0;

  private captureResult: ClipCaptureResult | null = null;
  private previousFocusEl: HTMLElement | null = null;
  private isSaving = false;
  private sessionToken = 0;
  private inFlightRequestId: string | null = null;
  private fallbackDetailUrl = "";
  private rafId = 0;
  private toastTimer = 0;

  // Cached shadow DOM elements
  private spotlight!: HTMLDivElement;
  private maskTop!: HTMLDivElement;
  private maskRight!: HTMLDivElement;
  private maskBottom!: HTMLDivElement;
  private maskLeft!: HTMLDivElement;
  private highlightBox!: HTMLDivElement;
  private highlightTag!: HTMLDivElement;
  private highlightTagName!: HTMLSpanElement;
  private highlightTagDim!: HTMLSpanElement;

  private hudWrap!: HTMLDivElement;
  private hudCard!: HTMLDivElement;
  private hudPill!: HTMLSpanElement;
  private hudText!: HTMLSpanElement;
  private hudMeta!: HTMLSpanElement;
  private btnParent!: HTMLButtonElement;
  private btnChild!: HTMLButtonElement;
  private btnRetrySave!: HTMLButtonElement;
  private btnExportHtml!: HTMLButtonElement;
  private btnRepick!: HTMLButtonElement;
  private btnOpenDetail!: HTMLButtonElement;
  private btnExit!: HTMLButtonElement;
  private crumbsRow!: HTMLDivElement;
  private toastEl!: HTMLDivElement;

  start() {
    if (this.mode === "saving") {
      return;
    }
    if (!this.host) {
      this.previousFocusEl =
        document.activeElement instanceof HTMLElement
          ? document.activeElement
          : null;
      this.mount();
      this.attachGlobalListeners();
    }
    this.enterPicking();
  }

  private cancelAndDestroy(restoreFocus = true) {
    if (this.mode === "saving" && this.inFlightRequestId) {
      const requestId = this.inFlightRequestId;
      this.inFlightRequestId = null;
      void chrome.runtime
        .sendMessage({
          type: "ELEMENT_CLIP_CANCEL",
          requestId,
        })
        .catch(() => undefined);
    }
    this.sessionToken += 1;
    this.destroy(restoreFocus);
  }

  destroy(restoreFocus = true) {
    this.detachGlobalListeners();
    if (this.rafId) {
      cancelAnimationFrame(this.rafId);
      this.rafId = 0;
    }
    if (this.toastTimer) {
      window.clearTimeout(this.toastTimer);
      this.toastTimer = 0;
    }
    this.host?.remove();
    this.host = null;
    this.shadow = null;
    this.mode = "idle";
    this.hoveredEl = null;
    this.selectedEl = null;
    this.childHistory = [];
    this.isTargetAdjusted = false;
    this.adjustedFromHud = false;
    this.captureResult = null;
    this.isSaving = false;
    this.inFlightRequestId = null;
    this.fallbackDetailUrl = "";

    if (
      restoreFocus &&
      this.previousFocusEl &&
      document.contains(this.previousFocusEl)
    ) {
      const target = this.previousFocusEl;
      requestAnimationFrame(() => target.focus());
    }
    this.previousFocusEl = null;
  }

  private mount() {
    const existing = document.getElementById(HOST_ID);
    existing?.remove();

    const host = document.createElement("div");
    host.id = HOST_ID;
    host.setAttribute("data-karakeep-clip-ui", "true");
    const shadow = host.attachShadow({ mode: "open" });

    const style = document.createElement("style");
    style.textContent = SHADOW_STYLES;
    shadow.appendChild(style);

    const root = document.createElement("div");
    root.className = "kk-root";
    root.innerHTML = `
      <div class="kk-spotlight" id="kk-spotlight" aria-hidden="true">
        <div class="kk-mask" id="kk-m-top"></div>
        <div class="kk-mask" id="kk-m-right"></div>
        <div class="kk-mask" id="kk-m-bottom"></div>
        <div class="kk-mask" id="kk-m-left"></div>
        <div class="kk-box" id="kk-box"></div>
        <div class="kk-tag" id="kk-tag">
          <span id="kk-tag-name">元素</span>
          <span class="kk-tag-dim" id="kk-tag-dim">0 × 0</span>
        </div>
      </div>

      <div class="kk-hud-wrap" id="kk-hud-wrap" role="region" aria-label="Karakeep 网页局部收藏控制栏">
        <div class="kk-hud" id="kk-hud-card" tabindex="-1">
          <div class="kk-hud-row">
            <div class="kk-hud-left">
              <span class="kk-brand-mark" aria-hidden="true">
                <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">
                  <path d="m19 21-7-4-7 4V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2v16z"></path>
                </svg>
              </span>
              <span class="kk-pill" id="kk-hud-pill">拾取中</span>
              <span class="kk-hud-text" id="kk-hud-text">悬停高亮容器，↑/↓ 调父子级，点击或 Enter 直接收藏</span>
              <span class="kk-hud-meta" id="kk-hud-meta" hidden>—</span>
            </div>
            <div class="kk-hud-actions">
              <button type="button" class="kk-btn" id="kk-btn-parent" hidden disabled>父级 <kbd class="kk-kbd">↑</kbd></button>
              <button type="button" class="kk-btn" id="kk-btn-child" hidden disabled>子级 <kbd class="kk-kbd">↓</kbd></button>
              <button type="button" class="kk-btn kk-btn-primary" id="kk-btn-retry-save" hidden>重试保存</button>
              <button type="button" class="kk-btn" id="kk-btn-export-html" hidden>导出独立 HTML</button>
              <button type="button" class="kk-btn" id="kk-btn-repick" hidden>重选</button>
              <button type="button" class="kk-btn kk-btn-primary" id="kk-btn-open-detail" hidden>打开详情</button>
              <button type="button" class="kk-btn kk-btn-ghost" id="kk-btn-exit">退出 <kbd class="kk-kbd">Esc</kbd></button>
            </div>
          </div>
          <div class="kk-crumbs" id="kk-crumbs" hidden></div>
        </div>
      </div>

      <div class="kk-toast" id="kk-toast" role="status" aria-live="polite"></div>
    `;
    shadow.appendChild(root);
    document.documentElement.appendChild(host);

    this.host = host;
    this.shadow = shadow;
    this.bindElements();
    this.bindUIEvents();
  }

  private q<T extends HTMLElement>(id: string): T {
    return this.shadow!.getElementById(id) as T;
  }

  private bindElements() {
    this.spotlight = this.q("kk-spotlight");
    this.maskTop = this.q("kk-m-top");
    this.maskRight = this.q("kk-m-right");
    this.maskBottom = this.q("kk-m-bottom");
    this.maskLeft = this.q("kk-m-left");
    this.highlightBox = this.q("kk-box");
    this.highlightTag = this.q("kk-tag");
    this.highlightTagName = this.q("kk-tag-name");
    this.highlightTagDim = this.q("kk-tag-dim");

    this.hudWrap = this.q("kk-hud-wrap");
    this.hudCard = this.q("kk-hud-card");
    this.hudPill = this.q("kk-hud-pill");
    this.hudText = this.q("kk-hud-text");
    this.hudMeta = this.q("kk-hud-meta");
    this.btnParent = this.q("kk-btn-parent");
    this.btnChild = this.q("kk-btn-child");
    this.btnRetrySave = this.q("kk-btn-retry-save");
    this.btnExportHtml = this.q("kk-btn-export-html");
    this.btnRepick = this.q("kk-btn-repick");
    this.btnOpenDetail = this.q("kk-btn-open-detail");
    this.btnExit = this.q("kk-btn-exit");
    this.crumbsRow = this.q("kk-crumbs");
    this.toastEl = this.q("kk-toast");
  }

  private bindUIEvents() {
    this.btnExit.addEventListener("click", () => this.cancelAndDestroy(true));
    this.btnRepick.addEventListener("click", () => this.enterPicking());
    this.btnParent.addEventListener("click", () =>
      this.expandHoveredToParent(true),
    );
    this.btnChild.addEventListener("click", () =>
      this.shrinkHoveredToChild(true),
    );
    this.btnRetrySave.addEventListener("click", () => {
      void this.retrySave();
    });
    this.btnExportHtml.addEventListener("click", () => this.exportHtml());
    this.btnOpenDetail.addEventListener("click", () => {
      if (this.fallbackDetailUrl) {
        void chrome.runtime.sendMessage({
          type: "ELEMENT_CLIP_OPEN_TAB",
          url: this.fallbackDetailUrl,
        });
        this.destroy(false);
      }
    });
  }

  private isEventInsideOwnUi(e: Event): boolean {
    if (!this.host) return false;
    return e.composedPath().includes(this.host);
  }

  private normalizeTarget(raw: Element | null): Element | null {
    if (!raw || raw === document.documentElement || raw === document.body) {
      return null;
    }
    if (this.host && (raw === this.host || this.host.contains(raw))) {
      return null;
    }
    if (raw.closest('[data-karakeep-clip-ui="true"]')) {
      return null;
    }
    let node: Element = raw;
    const svg = node.closest("svg");
    if (svg) {
      const parentCtrl = svg.closest("button, a");
      node = parentCtrl ?? svg;
    }
    if (node === document.body || node === document.documentElement) {
      return null;
    }
    return node;
  }

  private pickElementAtPoint(x: number, y: number): Element | null {
    const stack = document.elementsFromPoint(x, y);
    for (const candidate of stack) {
      if (
        this.host &&
        (candidate === this.host || this.host.contains(candidate))
      ) {
        continue;
      }
      const norm = this.normalizeTarget(candidate);
      if (norm) return norm;
    }
    return null;
  }

  private isPointInsideElement(el: Element, x: number, y: number): boolean {
    const rect = el.getBoundingClientRect();
    return (
      x >= rect.left - 4 &&
      x <= rect.right + 4 &&
      y >= rect.top - 4 &&
      y <= rect.bottom + 4
    );
  }

  private onPointerMove = (e: PointerEvent) => {
    if (this.mode !== "picking") return;
    if (e.pointerType === "touch") return;
    if (this.isEventInsideOwnUi(e)) return;

    this.lastPointerX = e.clientX;
    this.lastPointerY = e.clientY;

    if (
      this.isTargetAdjusted &&
      this.hoveredEl &&
      document.contains(this.hoveredEl)
    ) {
      if (this.adjustedFromHud) {
        if (this.isPointInsideElement(this.hoveredEl, e.clientX, e.clientY)) {
          return;
        }
        this.isTargetAdjusted = false;
        this.adjustedFromHud = false;
        this.childHistory = [];
      } else {
        const dist = Math.hypot(
          e.clientX - this.adjustedAnchorX,
          e.clientY - this.adjustedAnchorY,
        );
        if (dist <= ADJUST_MOVE_DEADZONE_PX) {
          return;
        }
        this.isTargetAdjusted = false;
        this.childHistory = [];
      }
    }

    const picked = this.pickElementAtPoint(e.clientX, e.clientY);
    if (!picked || picked === this.hoveredEl) return;
    this.hoveredEl = picked;

    if (this.rafId) cancelAnimationFrame(this.rafId);
    this.rafId = requestAnimationFrame(() => {
      if (this.mode !== "picking" || !this.hoveredEl) return;
      this.syncPickingTargetUi(this.hoveredEl);
    });
  };

  private onPointerBlock = (e: Event) => {
    if (this.mode !== "picking" && this.mode !== "saving") return;
    if (this.isEventInsideOwnUi(e)) return;
    e.stopImmediatePropagation();
  };

  private onAuxClickCapture = (e: MouseEvent) => {
    if (this.mode !== "picking" && this.mode !== "saving") return;
    if (this.isEventInsideOwnUi(e)) return;
    e.preventDefault();
    e.stopImmediatePropagation();
  };

  private onWheelCapture = (e: WheelEvent) => {
    if (this.mode !== "picking" || !e.altKey) return;
    if (!this.hoveredEl || !document.contains(this.hoveredEl)) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    if (e.deltaY < 0) {
      this.expandHoveredToParent(false);
    } else if (e.deltaY > 0) {
      this.shrinkHoveredToChild(false);
    }
  };

  private onClickCapture = (e: MouseEvent) => {
    if (this.mode !== "picking" && this.mode !== "saving") return;
    if (this.isEventInsideOwnUi(e)) return;

    e.preventDefault();
    e.stopImmediatePropagation();

    if (this.mode !== "picking" || this.isSaving) return;

    let target: Element | null = null;
    if (
      this.isTargetAdjusted &&
      this.hoveredEl &&
      document.contains(this.hoveredEl)
    ) {
      const dist = Math.hypot(
        e.clientX - this.adjustedAnchorX,
        e.clientY - this.adjustedAnchorY,
      );
      if (
        dist <= ADJUST_MOVE_DEADZONE_PX ||
        this.isPointInsideElement(this.hoveredEl, e.clientX, e.clientY)
      ) {
        target = this.hoveredEl;
      }
    }

    if (!target) {
      target = this.pickElementAtPoint(e.clientX, e.clientY) ?? this.hoveredEl;
    }
    if (!target || !document.contains(target)) return;

    void this.submitElement(target);
  };

  private onKeyDown = (e: KeyboardEvent) => {
    const composedTarget = e.composedPath()[0];
    const tag =
      composedTarget instanceof HTMLElement
        ? composedTarget.tagName.toLowerCase()
        : "";

    if (e.key === "Escape") {
      e.preventDefault();
      e.stopImmediatePropagation();
      this.cancelAndDestroy(true);
      return;
    }

    if (this.mode !== "picking") return;

    if (e.key === "ArrowUp") {
      e.preventDefault();
      e.stopImmediatePropagation();
      this.expandHoveredToParent(false);
    } else if (e.key === "ArrowDown") {
      e.preventDefault();
      e.stopImmediatePropagation();
      this.shrinkHoveredToChild(false);
    } else if (
      e.key === "Enter" &&
      tag !== "button" &&
      tag !== "a" &&
      this.hoveredEl &&
      document.contains(this.hoveredEl)
    ) {
      e.preventDefault();
      e.stopImmediatePropagation();
      void this.submitElement(this.hoveredEl);
    }
  };

  private onViewportChange = () => {
    if (
      (this.mode === "saving" || this.mode === "failed") &&
      this.selectedEl &&
      document.contains(this.selectedEl)
    ) {
      this.renderSpotlight(this.selectedEl, true);
    } else if (
      this.mode === "picking" &&
      this.hoveredEl &&
      document.contains(this.hoveredEl)
    ) {
      this.renderSpotlight(this.hoveredEl, false);
    }
  };

  private onRouteMutation = () => {
    if (
      this.mode === "picking" &&
      this.hoveredEl &&
      !document.contains(this.hoveredEl)
    ) {
      this.hoveredEl = null;
      this.childHistory = [];
      this.isTargetAdjusted = false;
      this.adjustedFromHud = false;
      this.spotlight.classList.remove("is-visible", "is-locked");
      this.hudMeta.hidden = true;
      this.crumbsRow.hidden = true;
      this.btnParent.disabled = true;
      this.btnChild.disabled = true;
    }
  };

  private onPageUnload = () => {
    if (this.mode === "idle") return;
    // If local capture is still running before background save was dispatched,
    // increment sessionToken so no half-captured snapshot is sent from an unloading page.
    this.sessionToken += 1;
    this.destroy(false);
  };

  private attachGlobalListeners() {
    window.addEventListener("pointermove", this.onPointerMove, true);
    window.addEventListener("pointerdown", this.onPointerBlock, true);
    window.addEventListener("pointerup", this.onPointerBlock, true);
    window.addEventListener("mousedown", this.onPointerBlock, true);
    window.addEventListener("mouseup", this.onPointerBlock, true);
    window.addEventListener("click", this.onClickCapture, true);
    window.addEventListener("auxclick", this.onAuxClickCapture, true);
    window.addEventListener("wheel", this.onWheelCapture, {
      capture: true,
      passive: false,
    });
    window.addEventListener("keydown", this.onKeyDown, true);
    window.addEventListener("scroll", this.onViewportChange, true);
    window.addEventListener("resize", this.onViewportChange, true);
    window.addEventListener("popstate", this.onRouteMutation, true);
    window.addEventListener("hashchange", this.onRouteMutation, true);
    window.addEventListener("pagehide", this.onPageUnload, true);
  }

  private detachGlobalListeners() {
    window.removeEventListener("pointermove", this.onPointerMove, true);
    window.removeEventListener("pointerdown", this.onPointerBlock, true);
    window.removeEventListener("pointerup", this.onPointerBlock, true);
    window.removeEventListener("mousedown", this.onPointerBlock, true);
    window.removeEventListener("mouseup", this.onPointerBlock, true);
    window.removeEventListener("click", this.onClickCapture, true);
    window.removeEventListener("auxclick", this.onAuxClickCapture, true);
    window.removeEventListener("wheel", this.onWheelCapture, true);
    window.removeEventListener("keydown", this.onKeyDown, true);
    window.removeEventListener("scroll", this.onViewportChange, true);
    window.removeEventListener("resize", this.onViewportChange, true);
    window.removeEventListener("popstate", this.onRouteMutation, true);
    window.removeEventListener("hashchange", this.onRouteMutation, true);
    window.removeEventListener("pagehide", this.onPageUnload, true);
  }

  private enterPicking() {
    this.sessionToken += 1;
    this.mode = "picking";
    this.hoveredEl = null;
    this.selectedEl = null;
    this.childHistory = [];
    this.isTargetAdjusted = false;
    this.adjustedFromHud = false;
    this.captureResult = null;
    this.isSaving = false;
    this.inFlightRequestId = null;
    this.fallbackDetailUrl = "";

    this.hudWrap.hidden = false;
    this.hudWrap.classList.remove("is-bottom");
    this.hudCard.className = "kk-hud";
    this.hudPill.textContent = "拾取中";
    this.hudPill.className = "kk-pill";
    this.hudText.className = "kk-hud-text";
    this.hudText.textContent =
      "悬停高亮容器，↑/↓ 调父子级，点击或 Enter 直接收藏";
    this.hudMeta.hidden = true;

    this.btnParent.hidden = false;
    this.btnParent.disabled = true;
    this.btnChild.hidden = false;
    this.btnChild.disabled = true;
    this.btnRetrySave.hidden = true;
    this.btnExportHtml.hidden = true;
    this.btnRepick.hidden = true;
    this.btnOpenDetail.hidden = true;
    this.btnExit.innerHTML = '退出 <kbd class="kk-kbd">Esc</kbd>';

    this.crumbsRow.hidden = true;
    this.spotlight.classList.remove("is-visible", "is-locked");

    // Focus the non-button HUD card so Enter submits a hovered target instead of activating Exit.
    requestAnimationFrame(() => this.hudCard.focus());
  }

  private syncPickingTargetUi(target: Element) {
    if (!document.contains(target)) return;
    this.updateHudTargetMeta(target);
    const canExpand =
      Boolean(target.parentElement) &&
      target.parentElement !== document.body &&
      target.parentElement !== document.documentElement;
    this.btnParent.disabled = !canExpand;
    this.btnChild.disabled = this.childHistory.length === 0;
    this.renderBreadcrumbs(target);
    this.renderSpotlight(target, false);
  }

  private expandHoveredToParent(fromHud: boolean) {
    if (this.mode !== "picking" || !this.hoveredEl) return;
    const parent = this.hoveredEl.parentElement;
    if (
      parent &&
      parent !== document.body &&
      parent !== document.documentElement
    ) {
      this.childHistory.push(this.hoveredEl);
      this.hoveredEl = parent;
      this.isTargetAdjusted = true;
      this.adjustedFromHud = fromHud;
      this.adjustedAnchorX = this.lastPointerX;
      this.adjustedAnchorY = this.lastPointerY;
      this.syncPickingTargetUi(parent);
    }
  }

  private shrinkHoveredToChild(fromHud: boolean) {
    if (this.mode !== "picking") return;
    const prev = this.childHistory.pop();
    if (prev && document.contains(prev)) {
      this.hoveredEl = prev;
      this.isTargetAdjusted = true;
      this.adjustedFromHud = fromHud;
      this.adjustedAnchorX = this.lastPointerX;
      this.adjustedAnchorY = this.lastPointerY;
      this.syncPickingTargetUi(prev);
    }
  }

  private updateHudTargetMeta(target: Element) {
    const rect = target.getBoundingClientRect();
    this.hudMeta.hidden = false;
    this.hudMeta.textContent = `${getFriendlyElementLabel(target)} · ${getShortElementSelector(target)} · ${Math.round(rect.width)}×${Math.round(rect.height)}px`;
  }

  private renderBreadcrumbs(target: Element) {
    const chain: Element[] = [];
    let cur: Element | null = target;
    while (
      cur &&
      cur !== document.body &&
      cur !== document.documentElement &&
      chain.length < 7
    ) {
      chain.unshift(cur);
      cur = cur.parentElement;
    }

    this.crumbsRow.innerHTML = "";
    const label = document.createElement("span");
    label.className = "kk-crumbs-label";
    label.textContent = "容器层级：";
    this.crumbsRow.appendChild(label);

    chain.forEach((node, idx) => {
      if (idx > 0) {
        const sep = document.createElement("span");
        sep.className = "kk-crumb-sep";
        sep.textContent = "›";
        this.crumbsRow.appendChild(sep);
      }
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className =
        "kk-crumb" + (node === this.hoveredEl ? " is-current" : "");
      btn.textContent = getFriendlyElementLabel(node);
      btn.title = `${getShortElementSelector(node)}（点击调整范围）`;
      btn.addEventListener("click", () => {
        if (this.mode !== "picking" || node === this.hoveredEl) return;
        if (this.hoveredEl && node.contains(this.hoveredEl)) {
          this.childHistory.push(this.hoveredEl);
        } else {
          this.childHistory = [];
        }
        this.hoveredEl = node;
        this.isTargetAdjusted = true;
        this.adjustedFromHud = true;
        this.adjustedAnchorX = this.lastPointerX;
        this.adjustedAnchorY = this.lastPointerY;
        this.syncPickingTargetUi(node);
        requestAnimationFrame(() => this.hudCard.focus());
      });
      this.crumbsRow.appendChild(btn);
    });

    this.crumbsRow.hidden = chain.length === 0;
  }

  private renderSpotlight(target: Element, locked: boolean) {
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const rect = target.getBoundingClientRect();

    const left = Math.max(0, rect.left);
    const top = Math.max(0, rect.top);
    const right = Math.min(vw, rect.right);
    const bottom = Math.min(vh, rect.bottom);
    const width = Math.max(2, right - left);
    const height = Math.max(2, bottom - top);

    this.hudWrap.classList.toggle("is-bottom", top < 120 && bottom < vh - 120);

    this.maskTop.style.cssText = `left:0;top:0;width:${vw}px;height:${top}px;`;
    this.maskBottom.style.cssText = `left:0;top:${bottom}px;width:${vw}px;height:${Math.max(0, vh - bottom)}px;`;
    this.maskLeft.style.cssText = `left:0;top:${top}px;width:${left}px;height:${height}px;`;
    this.maskRight.style.cssText = `left:${right}px;top:${top}px;width:${Math.max(0, vw - right)}px;height:${height}px;`;

    this.highlightBox.style.cssText = `left:${left}px;top:${top}px;width:${width}px;height:${height}px;`;

    this.highlightTagName.textContent = getFriendlyElementLabel(target);
    this.highlightTagDim.textContent = `${Math.round(rect.width)} × ${Math.round(rect.height)} px`;

    const tagTop = top >= 32 ? top - 28 : Math.min(vh - 30, bottom + 6);
    const tagLeft = Math.max(8, Math.min(left, vw - 220));
    this.highlightTag.style.top = `${tagTop}px`;
    this.highlightTag.style.left = `${tagLeft}px`;

    this.spotlight.classList.add("is-visible");
    this.spotlight.classList.toggle("is-locked", locked);
  }

  private fetchResourceViaBackground = async (
    url: string,
  ): Promise<ClipFetchResourceResponse> => {
    try {
      const resp = (await chrome.runtime.sendMessage({
        type: "ELEMENT_CLIP_FETCH_RESOURCE",
        url,
      })) as ClipFetchResourceResponse | undefined;
      return resp ?? { ok: false, error: "扩展后台未响应资源抓取请求" };
    } catch (err) {
      return {
        ok: false,
        error: err instanceof Error ? err.message : String(err),
      };
    }
  };

  private enterSavingUi(statusText: string) {
    this.mode = "saving";
    this.isSaving = true;
    this.hudWrap.hidden = false;
    this.hudCard.className = "kk-hud";
    this.hudPill.textContent = "保存中";
    this.hudPill.className = "kk-pill kk-pill-saving";
    this.hudText.className = "kk-hud-text";
    this.hudText.textContent = statusText;

    this.btnParent.hidden = true;
    this.btnChild.hidden = true;
    this.btnRetrySave.hidden = true;
    this.btnExportHtml.hidden = true;
    this.btnRepick.hidden = true;
    this.btnOpenDetail.hidden = true;
    this.btnExit.innerHTML = '取消 <kbd class="kk-kbd">Esc</kbd>';
    this.crumbsRow.hidden = true;
  }

  private enterFailureUi(message: string, hasSnapshot: boolean) {
    this.mode = "failed";
    this.isSaving = false;
    this.inFlightRequestId = null;

    this.hudWrap.hidden = false;
    this.hudCard.className = "kk-hud is-error";
    this.hudPill.textContent = "保存失败";
    this.hudPill.className = "kk-pill kk-pill-err";
    this.hudText.className = "kk-hud-text is-err";
    this.hudText.textContent = hasSnapshot
      ? `保存失败：${message}（已保留快照，可直接重试或导出）`
      : `采集失败：${message}`;

    this.btnParent.hidden = true;
    this.btnChild.hidden = true;
    this.btnRetrySave.hidden = !hasSnapshot;
    this.btnRetrySave.disabled = false;
    this.btnExportHtml.hidden = !hasSnapshot;
    this.btnExportHtml.disabled = false;
    this.btnRepick.hidden = false;
    this.btnOpenDetail.hidden = true;
    this.btnExit.innerHTML = '退出 <kbd class="kk-kbd">Esc</kbd>';
    this.crumbsRow.hidden = true;

    requestAnimationFrame(() => {
      if (hasSnapshot) {
        this.btnRetrySave.focus();
      } else {
        this.btnRepick.focus();
      }
    });
  }

  private async submitElement(target: Element) {
    if (this.mode === "saving" || this.isSaving) return;
    if (!document.contains(target)) {
      this.enterFailureUi("目标元素已随页面变化移除，请重新拾取。", false);
      return;
    }

    const token = ++this.sessionToken;
    this.selectedEl = target;
    this.hoveredEl = target;
    this.updateHudTargetMeta(target);
    this.renderSpotlight(target, true);
    this.enterSavingUi("正在采集所选区块并保存到 Karakeep…");

    let captured: ClipCaptureResult;
    try {
      captured = await captureElementAsStaticHtml(target, {
        fetchResourceViaBackground: this.fetchResourceViaBackground,
      });
    } catch (err) {
      if (token !== this.sessionToken) return;
      const msg = err instanceof Error ? err.message : String(err);
      this.enterFailureUi(msg, false);
      return;
    }

    if (token !== this.sessionToken) {
      return;
    }

    this.captureResult = captured;
    await this.dispatchSaveRequest(captured, token);
  }

  private async retrySave() {
    if (!this.captureResult || this.isSaving) return;
    const token = ++this.sessionToken;
    this.enterSavingUi("正在重新保存到 Karakeep…");
    await this.dispatchSaveRequest(this.captureResult, token);
  }

  private async dispatchSaveRequest(
    captured: ClipCaptureResult,
    token: number,
  ) {
    const requestId = createClipRequestId();
    this.inFlightRequestId = requestId;
    this.hudText.textContent = "正在上传离线区块并打开 Karakeep…";

    const failedReasons =
      captured.imageStats.failed > 0
        ? Array.from(
            new Set(captured.imageStats.failedItems.map((i) => i.reason)),
          )
            .slice(0, 2)
            .join("；")
        : undefined;

    try {
      const resp = (await chrome.runtime.sendMessage({
        type: "ELEMENT_CLIP_SAVE",
        requestId,
        html: captured.html,
        filename: captured.filename,
        title: captured.title,
        sourceUrl: captured.sourceUrl,
        textSummary: captured.textSummary,
        selector: captured.selector,
        imageFailedCount:
          captured.imageStats.failed > 0
            ? captured.imageStats.failed
            : undefined,
        imageFailureReason: failedReasons,
      })) as ClipSaveToKarakeepResponse | undefined;

      if (token !== this.sessionToken || resp?.cancelled) {
        return;
      }

      if (!resp || !resp.ok) {
        throw new Error(
          resp?.error || "保存到 Karakeep 失败，请检查服务器连接与登录状态。",
        );
      }

      this.inFlightRequestId = null;

      if (resp.popupMode && resp.popupMode !== "none") {
        // Real BookmarkSavedPage popup or minimal fallback popup window has opened.
        this.destroy(false);
        return;
      }

      // Extreme fallback if browser blocked action popup, popup window, and tab creation.
      this.mode = "fallback-saved";
      this.isSaving = false;
      this.fallbackDetailUrl = resp.previewUrl || resp.archiveAssetUrl || "";
      this.hudCard.className = "kk-hud is-ok";
      this.hudPill.textContent = "已保存";
      this.hudPill.className = "kk-pill kk-pill-ok";
      this.hudText.className = "kk-hud-text";
      this.hudText.textContent = "已保存到 Karakeep，浏览器限制了自动弹窗。";
      this.btnRetrySave.hidden = true;
      this.btnExportHtml.hidden = false;
      this.btnRepick.hidden = true;
      this.btnOpenDetail.hidden = !this.fallbackDetailUrl;
      this.btnExit.innerHTML = '关闭 <kbd class="kk-kbd">Esc</kbd>';
    } catch (err) {
      if (token !== this.sessionToken) return;
      const msg = err instanceof Error ? err.message : String(err);
      this.enterFailureUi(msg, true);
    }
  }

  private exportHtml() {
    if (!this.captureResult) return;
    const blob = new Blob([this.captureResult.html], {
      type: "text/html;charset=utf-8",
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = this.captureResult.filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1500);
    this.showToast(`已导出独立 HTML：${this.captureResult.filename}`);
  }

  private showToast(message: string) {
    this.toastEl.textContent = message;
    this.toastEl.classList.add("is-show");
    if (this.toastTimer) window.clearTimeout(this.toastTimer);
    this.toastTimer = window.setTimeout(() => {
      this.toastEl.classList.remove("is-show");
    }, 2600);
  }
}

if (!window.__karakeepElementClipLoaded__) {
  window.__karakeepElementClipLoaded__ = true;
  const session = new ElementClipSession();
  window.__karakeepElementClipStart__ = () => session.start();

  chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
    if (message && message.type === "ELEMENT_CLIP_START") {
      try {
        session.start();
        sendResponse({ ok: true });
      } catch (err) {
        sendResponse({
          ok: false,
          error: err instanceof Error ? err.message : String(err),
        });
      }
      return true;
    }
    return undefined;
  });
}
