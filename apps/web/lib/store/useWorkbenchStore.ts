"use client";

import { create } from "zustand";

export type WorkbenchBreakpoint = "wide" | "laptop" | "tablet" | "mobile";
export type BookmarkTypeFilter = "all" | "link" | "image" | "text" | "pdf";

export const DEFAULT_SIDEBAR_WIDTH = 224;
export const MIN_SIDEBAR_WIDTH = 180;
export const MAX_SIDEBAR_WIDTH = 300;

export const DEFAULT_INSPECTOR_WIDTH = 300;
export const MIN_INSPECTOR_WIDTH = 240;
export const MAX_INSPECTOR_WIDTH = 520;

export const SIDEBAR_WIDTH_STORAGE_KEY = "karakeep:workbench:sidebar-width";
export const INSPECTOR_WIDTH_STORAGE_KEY = "karakeep:workbench:inspector-width";

export function getWorkbenchBreakpoint(width: number): WorkbenchBreakpoint {
  if (width >= 1060) return "wide";
  if (width >= 780) return "laptop";
  if (width >= 560) return "tablet";
  return "mobile";
}

function clamp(value: number, min: number, max: number) {
  return Math.round(Math.max(min, Math.min(value, max)));
}

function readStoredWidth(
  key: string,
  fallback: number,
  min: number,
  max: number,
): number {
  if (typeof window === "undefined") return fallback;
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return fallback;
    const parsed = Number(raw);
    if (!Number.isFinite(parsed)) return fallback;
    return clamp(parsed, min, max);
  } catch {
    return fallback;
  }
}

function persistWidth(key: string, value: number) {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(key, String(Math.round(value)));
  } catch {
    // Ignore storage quota or private mode failures
  }
}

interface WorkbenchState {
  breakpoint: WorkbenchBreakpoint;
  hasHydratedLayout: boolean;
  sidebarOpen: boolean;
  inspectorOpen: boolean;
  sidebarWidth: number;
  inspectorWidth: number;
  selectedBookmarkId: string | null;
  typeFilter: BookmarkTypeFilter;
  isResizing: boolean;
  resizingHud: string | null;

  hydrateFromStorage: (containerWidth: number) => void;
  updateBreakpoint: (containerWidth: number) => void;
  toggleSidebar: () => void;
  setSidebarOpen: (open: boolean) => void;
  toggleInspector: () => void;
  setInspectorOpen: (open: boolean) => void;
  setSidebarWidth: (width: number) => void;
  resetSidebarWidth: () => void;
  setInspectorWidth: (width: number) => void;
  resetInspectorWidth: () => void;
  selectBookmark: (
    bookmarkId: string | null,
    options?: { openInspector?: boolean },
  ) => void;
  setTypeFilter: (filter: BookmarkTypeFilter) => void;
  setResizing: (isResizing: boolean, hud?: string | null) => void;
}

export const useWorkbenchStore = create<WorkbenchState>((set, get) => ({
  breakpoint: "wide",
  hasHydratedLayout: false,
  sidebarOpen: true,
  inspectorOpen: true,
  sidebarWidth: DEFAULT_SIDEBAR_WIDTH,
  inspectorWidth: DEFAULT_INSPECTOR_WIDTH,
  selectedBookmarkId: null,
  typeFilter: "all",
  isResizing: false,
  resizingHud: null,

  hydrateFromStorage: (containerWidth) => {
    const bp = getWorkbenchBreakpoint(containerWidth);
    const sidebarWidth = readStoredWidth(
      SIDEBAR_WIDTH_STORAGE_KEY,
      DEFAULT_SIDEBAR_WIDTH,
      MIN_SIDEBAR_WIDTH,
      MAX_SIDEBAR_WIDTH,
    );
    const inspectorWidth = readStoredWidth(
      INSPECTOR_WIDTH_STORAGE_KEY,
      DEFAULT_INSPECTOR_WIDTH,
      MIN_INSPECTOR_WIDTH,
      MAX_INSPECTOR_WIDTH,
    );

    set({
      hasHydratedLayout: true,
      breakpoint: bp,
      sidebarWidth,
      inspectorWidth,
      sidebarOpen: bp === "wide" || bp === "laptop",
      inspectorOpen: bp === "wide",
    });
  },

  updateBreakpoint: (containerWidth) => {
    const prev = get();
    const nextBp = getWorkbenchBreakpoint(containerWidth);
    if (!prev.hasHydratedLayout) {
      prev.hydrateFromStorage(containerWidth);
      return;
    }
    if (nextBp === prev.breakpoint) {
      return;
    }

    if (nextBp === "wide") {
      set({
        breakpoint: nextBp,
        sidebarOpen: true,
        inspectorOpen: true,
      });
    } else if (nextBp === "laptop") {
      set({
        breakpoint: nextBp,
        sidebarOpen: true,
        inspectorOpen: false,
      });
    } else {
      set({
        breakpoint: nextBp,
        sidebarOpen: false,
        inspectorOpen: false,
      });
    }
  },

  toggleSidebar: () =>
    set((state) => {
      const nextOpen = !state.sidebarOpen;
      const closeInspector =
        nextOpen &&
        (state.breakpoint === "tablet" || state.breakpoint === "mobile");
      return {
        sidebarOpen: nextOpen,
        inspectorOpen: closeInspector ? false : state.inspectorOpen,
      };
    }),

  setSidebarOpen: (open) =>
    set((state) => ({
      sidebarOpen: open,
      inspectorOpen:
        open && (state.breakpoint === "tablet" || state.breakpoint === "mobile")
          ? false
          : state.inspectorOpen,
    })),

  toggleInspector: () =>
    set((state) => {
      const nextOpen = !state.inspectorOpen;
      const closeSidebar =
        nextOpen &&
        (state.breakpoint === "tablet" || state.breakpoint === "mobile");
      return {
        inspectorOpen: nextOpen,
        sidebarOpen: closeSidebar ? false : state.sidebarOpen,
      };
    }),

  setInspectorOpen: (open) =>
    set((state) => ({
      inspectorOpen: open,
      sidebarOpen:
        open && (state.breakpoint === "tablet" || state.breakpoint === "mobile")
          ? false
          : state.sidebarOpen,
    })),

  setSidebarWidth: (width) => {
    const clamped = clamp(width, MIN_SIDEBAR_WIDTH, MAX_SIDEBAR_WIDTH);
    persistWidth(SIDEBAR_WIDTH_STORAGE_KEY, clamped);
    set({ sidebarWidth: clamped });
  },

  resetSidebarWidth: () => {
    persistWidth(SIDEBAR_WIDTH_STORAGE_KEY, DEFAULT_SIDEBAR_WIDTH);
    set({ sidebarWidth: DEFAULT_SIDEBAR_WIDTH });
  },

  setInspectorWidth: (width) => {
    const clamped = clamp(width, MIN_INSPECTOR_WIDTH, MAX_INSPECTOR_WIDTH);
    persistWidth(INSPECTOR_WIDTH_STORAGE_KEY, clamped);
    set({ inspectorWidth: clamped });
  },

  resetInspectorWidth: () => {
    persistWidth(INSPECTOR_WIDTH_STORAGE_KEY, DEFAULT_INSPECTOR_WIDTH);
    set({ inspectorWidth: DEFAULT_INSPECTOR_WIDTH });
  },

  selectBookmark: (bookmarkId, options) =>
    set((state) => {
      const shouldOpen = options?.openInspector ?? false;
      const nextInspectorOpen = shouldOpen ? true : state.inspectorOpen;
      const closeSidebar =
        shouldOpen &&
        (state.breakpoint === "tablet" || state.breakpoint === "mobile");
      return {
        selectedBookmarkId: bookmarkId,
        inspectorOpen: nextInspectorOpen,
        sidebarOpen: closeSidebar ? false : state.sidebarOpen,
      };
    }),

  setTypeFilter: (typeFilter) => set({ typeFilter }),

  setResizing: (isResizing, hud = null) =>
    set({
      isResizing,
      resizingHud: isResizing ? hud : null,
    }),
}));
