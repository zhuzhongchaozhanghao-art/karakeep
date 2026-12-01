"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import { usePathname } from "next/navigation";
import BookmarkInspector from "@/components/dashboard/inspector/BookmarkInspector";
import { toast } from "@/components/ui/sonner";
import { useTranslation } from "@/lib/i18n/client";
import { useInBookmarkGridStore } from "@/lib/store/useInBookmarkGridStore";
import {
  DEFAULT_INSPECTOR_WIDTH,
  DEFAULT_SIDEBAR_WIDTH,
  MAX_INSPECTOR_WIDTH,
  MAX_SIDEBAR_WIDTH,
  MIN_INSPECTOR_WIDTH,
  MIN_SIDEBAR_WIDTH,
  useWorkbenchStore,
} from "@/lib/store/useWorkbenchStore";
import { cn } from "@/lib/utils";

export default function WorkbenchShell({
  header,
  sidebar,
  mobileSidebar,
  modal,
  demoBanner,
  enableInspector = false,
  children,
}: {
  header: React.ReactNode;
  sidebar: React.ReactNode;
  mobileSidebar?: React.ReactNode;
  modal?: React.ReactNode;
  demoBanner?: React.ReactNode;
  enableInspector?: boolean;
  children: React.ReactNode;
}) {
  const { t } = useTranslation();
  const pathname = usePathname();
  const shellRef = useRef<HTMLDivElement>(null);
  const [containerWidth, setContainerWidth] = useState(1280);
  const [draggingHandle, setDraggingHandle] = useState<
    "sidebar" | "inspector" | null
  >(null);

  const inBookmarkGrid = useInBookmarkGridStore((s) => s.inBookmarkGrid);
  const breakpoint = useWorkbenchStore((s) => s.breakpoint);
  const sidebarOpen = useWorkbenchStore((s) => s.sidebarOpen);
  const inspectorOpen = useWorkbenchStore((s) => s.inspectorOpen);
  const sidebarWidth = useWorkbenchStore((s) => s.sidebarWidth);
  const inspectorWidth = useWorkbenchStore((s) => s.inspectorWidth);
  const isResizing = useWorkbenchStore((s) => s.isResizing);
  const resizingHud = useWorkbenchStore((s) => s.resizingHud);

  const updateBreakpoint = useWorkbenchStore((s) => s.updateBreakpoint);
  const setSidebarOpen = useWorkbenchStore((s) => s.setSidebarOpen);
  const setInspectorOpen = useWorkbenchStore((s) => s.setInspectorOpen);
  const setSidebarWidth = useWorkbenchStore((s) => s.setSidebarWidth);
  const resetSidebarWidth = useWorkbenchStore((s) => s.resetSidebarWidth);
  const setInspectorWidth = useWorkbenchStore((s) => s.setInspectorWidth);
  const resetInspectorWidth = useWorkbenchStore((s) => s.resetInspectorWidth);
  const setResizing = useWorkbenchStore((s) => s.setResizing);

  // Observe real browser/container width for the 4 responsive breakpoints
  useEffect(() => {
    const el = shellRef.current;
    if (!el) return;

    const sync = () => {
      const w = el.clientWidth || window.innerWidth;
      setContainerWidth(w);
      updateBreakpoint(w);
    };

    sync();
    const observer = new ResizeObserver(sync);
    observer.observe(el);
    return () => observer.disconnect();
  }, [updateBreakpoint]);

  // Auto-close mobile/tablet navigation drawer when route changes
  const prevPathRef = useRef(pathname);
  useEffect(() => {
    if (pathname !== prevPathRef.current) {
      prevPathRef.current = pathname;
      if (breakpoint === "tablet" || breakpoint === "mobile") {
        setSidebarOpen(false);
      }
    }
  }, [pathname, breakpoint, setSidebarOpen]);

  const showInspector = enableInspector && inBookmarkGrid;

  const maxInspectorW =
    breakpoint === "wide"
      ? Math.max(
          260,
          Math.min(
            MAX_INSPECTOR_WIDTH,
            containerWidth - (sidebarOpen ? sidebarWidth : 0) - 340,
          ),
        )
      : Math.min(500, Math.floor(containerWidth * 0.86));

  const clampedInspectorWidth = Math.max(
    MIN_INSPECTOR_WIDTH,
    Math.min(inspectorWidth, maxInspectorW),
  );

  const isSidebarDrawer = breakpoint === "tablet" || breakpoint === "mobile";
  const isInspectorDrawer = breakpoint !== "wide";

  const hasBackdrop =
    (breakpoint === "laptop" && showInspector && inspectorOpen) ||
    ((breakpoint === "tablet" || breakpoint === "mobile") &&
      (sidebarOpen || (showInspector && inspectorOpen)));

  const startResize = useCallback(
    (mode: "sidebar" | "inspector") =>
      (e: React.PointerEvent<HTMLDivElement>) => {
        e.preventDefault();
        const target = e.currentTarget;
        target.setPointerCapture(e.pointerId);
        setDraggingHandle(mode);
        setResizing(true, null);

        const startX = e.clientX;
        const startW =
          mode === "sidebar" ? sidebarWidth : clampedInspectorWidth;

        const onMove = (ev: PointerEvent) => {
          const dx = ev.clientX - startX;
          if (mode === "sidebar") {
            const next = Math.round(
              Math.max(
                MIN_SIDEBAR_WIDTH,
                Math.min(startW + dx, MAX_SIDEBAR_WIDTH),
              ),
            );
            setSidebarWidth(next);
            setResizing(
              true,
              t("workbench.sidebar_width_hud", {
                width: next,
                min: MIN_SIDEBAR_WIDTH,
                max: MAX_SIDEBAR_WIDTH,
              }),
            );
          } else {
            const appW = shellRef.current?.clientWidth || window.innerWidth;
            const maxW =
              breakpoint === "wide"
                ? Math.max(
                    260,
                    Math.min(
                      MAX_INSPECTOR_WIDTH,
                      appW - (sidebarOpen ? sidebarWidth : 0) - 340,
                    ),
                  )
                : Math.min(500, Math.floor(appW * 0.86));
            const next = Math.round(
              Math.max(MIN_INSPECTOR_WIDTH, Math.min(startW - dx, maxW)),
            );
            setInspectorWidth(next);
            setResizing(
              true,
              t("workbench.inspector_width_hud", {
                width: next,
                min: MIN_INSPECTOR_WIDTH,
                max: Math.round(maxW),
              }),
            );
          }
        };

        const onUp = () => {
          setDraggingHandle(null);
          setResizing(false, null);
          target.removeEventListener("pointermove", onMove);
          target.removeEventListener("pointerup", onUp);
          target.removeEventListener("pointercancel", onUp);
        };

        target.addEventListener("pointermove", onMove);
        target.addEventListener("pointerup", onUp);
        target.addEventListener("pointercancel", onUp);
      },
    [
      breakpoint,
      clampedInspectorWidth,
      setInspectorWidth,
      setResizing,
      setSidebarWidth,
      sidebarOpen,
      sidebarWidth,
      t,
    ],
  );

  const handleResetSidebar = () => {
    resetSidebarWidth();
    toast({
      description: t("workbench.sidebar_width_reset", {
        width: DEFAULT_SIDEBAR_WIDTH,
      }),
    });
  };

  const handleResetInspector = () => {
    resetInspectorWidth();
    toast({
      description: t("workbench.inspector_width_reset", {
        width: DEFAULT_INSPECTOR_WIDTH,
      }),
    });
  };

  return (
    <div
      ref={shellRef}
      data-breakpoint={breakpoint}
      className={cn(
        "fixed inset-0 flex flex-col overflow-hidden bg-[var(--kk-s0)] text-[var(--kk-text-1)]",
        isResizing && "kk-resizing-active",
      )}
    >
      {/* Compact Top Toolbar (44px) */}
      {header}

      {/* Floating Resize Width HUD */}
      <div
        aria-live="polite"
        className={cn(
          "pointer-events-none fixed right-4 top-[52px] z-[60] rounded-[5px] border border-[var(--kk-accent-border)] bg-[#232433] px-2 py-0.5 font-mono text-[11px] text-[#e0e7ff] shadow-md transition-all duration-150",
          isResizing && resizingHud
            ? "translate-y-0 opacity-100"
            : "-translate-y-1 opacity-0",
        )}
      >
        {resizingHud}
      </div>

      {/* 3-Pane Responsive Body */}
      <div className="relative flex min-h-0 flex-1 overflow-hidden">
        {/* Drawer Backdrop for Laptop / Tablet / Mobile */}
        <button
          type="button"
          tabIndex={-1}
          aria-hidden={!hasBackdrop}
          aria-label={t("actions.close")}
          onClick={() => {
            if (breakpoint === "laptop") {
              setInspectorOpen(false);
            } else {
              setSidebarOpen(false);
              setInspectorOpen(false);
            }
          }}
          className={cn(
            "absolute inset-0 z-20 cursor-default border-0 bg-black/55 p-0 backdrop-blur-[2px] transition-opacity duration-150",
            hasBackdrop
              ? "pointer-events-auto opacity-100"
              : "pointer-events-none opacity-0",
          )}
        />

        {/* Left Sidebar Pane */}
        <div
          style={
            isSidebarDrawer
              ? { width: 248 }
              : { width: sidebarOpen ? sidebarWidth : 0 }
          }
          className={cn(
            "flex h-full shrink-0 flex-col overflow-hidden bg-[var(--kk-s0)]",
            !sidebarOpen && "hidden",
            isSidebarDrawer &&
              "absolute bottom-0 left-0 top-0 z-30 border-r border-[var(--kk-border-strong)] shadow-2xl",
          )}
        >
          {sidebar}
        </div>

        {/* Left Resizable Splitter (Wide & Laptop) */}
        {sidebarOpen && !isSidebarDrawer && (
          <div
            role="separator"
            aria-orientation="vertical"
            aria-label={t("workbench.resize_sidebar_hint")}
            title={t("workbench.resize_sidebar_hint")}
            data-dragging={draggingHandle === "sidebar"}
            onPointerDown={startResize("sidebar")}
            onDoubleClick={handleResetSidebar}
            className="kk-resizer"
          />
        )}

        {/* Center Main Canvas */}
        <main className="flex min-h-0 min-w-0 flex-1 flex-col overflow-y-auto bg-[var(--kk-s1)]">
          {demoBanner}
          {mobileSidebar && breakpoint === "mobile" && (
            <div className="hidden">{mobileSidebar}</div>
          )}
          {modal}
          <div
            className={cn(
              "min-h-full w-full flex-1",
              enableInspector ? "p-3 sm:p-4" : "mx-auto max-w-5xl p-4 sm:p-6",
            )}
          >
            {children}
          </div>
        </main>

        {/* Right Resizable Splitter (Wide 3-pane mode) */}
        {showInspector && inspectorOpen && !isInspectorDrawer && (
          <div
            role="separator"
            aria-orientation="vertical"
            aria-label={t("workbench.resize_inspector_hint")}
            title={t("workbench.resize_inspector_hint")}
            data-dragging={draggingHandle === "inspector"}
            onPointerDown={startResize("inspector")}
            onDoubleClick={handleResetInspector}
            className="kk-resizer"
          />
        )}

        {/* Right Property Inspector Pane */}
        {showInspector && inspectorOpen && (
          <aside
            style={
              breakpoint === "mobile"
                ? undefined
                : { width: clampedInspectorWidth }
            }
            className={cn(
              "relative flex shrink-0 flex-col overflow-hidden bg-[var(--kk-s2)]",
              breakpoint === "wide" && "h-full",
              (breakpoint === "laptop" || breakpoint === "tablet") &&
                "absolute bottom-0 right-0 top-0 z-30 border-l border-[var(--kk-border-strong)] shadow-[-14px_0_36px_rgba(0,0,0,0.45)]",
              breakpoint === "mobile" &&
                "absolute bottom-0 left-0 right-0 top-[12%] z-30 w-full rounded-t-xl border-t border-[var(--kk-border-strong)] shadow-[0_-16px_40px_rgba(0,0,0,0.6)]",
            )}
          >
            {/* Left-edge drag resizer in Laptop / Tablet drawer mode */}
            {(breakpoint === "laptop" || breakpoint === "tablet") && (
              <div
                role="separator"
                aria-orientation="vertical"
                aria-label={t("workbench.resize_inspector_hint")}
                title={t("workbench.resize_inspector_hint")}
                data-dragging={draggingHandle === "inspector"}
                onPointerDown={startResize("inspector")}
                onDoubleClick={handleResetInspector}
                className="kk-drawer-resizer"
              />
            )}
            <BookmarkInspector clampedWidth={clampedInspectorWidth} />
          </aside>
        )}
      </div>
    </div>
  );
}
