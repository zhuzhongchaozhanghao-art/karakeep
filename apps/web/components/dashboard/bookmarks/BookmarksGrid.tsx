import { memo, useEffect, useMemo, useRef, useState, useTransition } from "react";
import KeyboardShortcutsDialog from "@/components/dashboard/KeyboardShortcutsDialog";
import NoBookmarksBanner from "@/components/dashboard/bookmarks/NoBookmarksBanner";
import { ActionButton } from "@/components/ui/action-button";
import ActionConfirmingDialog from "@/components/ui/action-confirming-dialog";
import useBulkActionsStore from "@/lib/bulkActions";
import { useBookmarkKeyboardNavigation } from "@/lib/hooks/useBookmarkKeyboardNavigation";
import { useTranslation } from "@/lib/i18n/client";
import { useInBookmarkGridStore } from "@/lib/store/useInBookmarkGridStore";
import { useKeyboardNavigationStore } from "@/lib/store/useKeyboardNavigationStore";
import {
  BookmarkTypeFilter,
  useWorkbenchStore,
} from "@/lib/store/useWorkbenchStore";
import {
  bookmarkLayoutSwitch,
  useBookmarkLayout,
  useGridColumns,
} from "@/lib/userLocalSettings/bookmarksLayout";
import {
  updateBookmarksLayout,
  updateGridColumns,
} from "@/lib/userLocalSettings/userLocalSettings";
import { cn } from "@/lib/utils";
import { Slot } from "@radix-ui/react-slot";
import { ErrorBoundary } from "react-error-boundary";
import { useInView } from "react-intersection-observer";
import Masonry from "react-masonry-css";

import type { ZBookmark } from "@karakeep/shared/types/bookmarks";
import { useBookmarkListContext } from "@karakeep/shared-react/hooks/bookmark-list-context";
import { BookmarkTypes } from "@karakeep/shared/types/bookmarks";

import BookmarkCard from "./BookmarkCard";
import EditorCard from "./EditorCard";
import UnknownCard from "./UnknownCard";

const TYPE_FILTER_OPTIONS: readonly {
  id: BookmarkTypeFilter;
  labelKey:
    | "workbench.filter_all"
    | "workbench.filter_link"
    | "workbench.filter_image"
    | "workbench.filter_text"
    | "workbench.filter_pdf";
  dotColor?: string;
}[] = [
  { id: "all", labelKey: "workbench.filter_all" },
  { id: "link", labelKey: "workbench.filter_link", dotColor: "#60a5fa" },
  { id: "image", labelKey: "workbench.filter_image", dotColor: "#f472b6" },
  { id: "text", labelKey: "workbench.filter_text", dotColor: "#34d399" },
  { id: "pdf", labelKey: "workbench.filter_pdf", dotColor: "#fb923c" },
];

function matchesTypeFilter(
  bookmark: ZBookmark,
  filter: BookmarkTypeFilter,
): boolean {
  if (filter === "all") return true;
  if (filter === "link") return bookmark.content.type === BookmarkTypes.LINK;
  if (filter === "text") return bookmark.content.type === BookmarkTypes.TEXT;
  if (filter === "image") {
    return (
      bookmark.content.type === BookmarkTypes.ASSET &&
      bookmark.content.assetType === "image"
    );
  }
  if (filter === "pdf") {
    return (
      bookmark.content.type === BookmarkTypes.ASSET &&
      bookmark.content.assetType === "pdf"
    );
  }
  return true;
}

function StyledBookmarkCard({
  children,
  className,
  ...props
}: {
  children: React.ReactNode;
  className?: string;
} & React.HTMLAttributes<HTMLElement>) {
  return (
    <Slot
      className={cn(
        "border border-[var(--kk-border-sub)] bg-card transition-colors hover:border-[var(--kk-border-strong)] hover:bg-[var(--kk-s3)]/40",
        className,
      )}
      {...props}
    >
      {children}
    </Slot>
  );
}

const BookmarkGridItem = memo(function BookmarkGridItem({
  bookmark,
  index,
  inMasonry,
}: {
  bookmark: ZBookmark;
  index: number;
  inMasonry?: boolean;
}) {
  const isFocused = useKeyboardNavigationStore(
    (state) => state.isNavigating && state.focusedIndex === index,
  );
  const isInspected = useWorkbenchStore(
    (state) => state.selectedBookmarkId === bookmark.id,
  );

  return (
    <ErrorBoundary fallback={<UnknownCard bookmark={bookmark} />}>
      <StyledBookmarkCard
        className={cn(
          inMasonry && "mb-3",
          isInspected &&
            "border-[var(--kk-accent)] ring-1 ring-[var(--kk-accent)]",
          isFocused &&
            "ring-2 ring-primary ring-offset-2 ring-offset-background",
        )}
      >
        <BookmarkCard bookmark={bookmark} bookmarkIndex={index} />
      </StyledBookmarkCard>
    </ErrorBoundary>
  );
});

/**
 * Computes anti-squish safe column count from the actual center canvas width
 * (never lets cards shrink narrower than ~225px when resizing inspector/window).
 */
function useSafeGridColumns(
  containerRef: React.RefObject<HTMLDivElement | null>,
  desiredColumns: number,
) {
  const [effectiveCols, setEffectiveCols] = useState(
    Math.max(1, Math.min(desiredColumns, 3)),
  );

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    const recalc = () => {
      const width = el.clientWidth;
      if (width <= 0) return;
      const maxSafeCols = Math.max(1, Math.floor((width + 12) / 225));
      setEffectiveCols(Math.max(1, Math.min(desiredColumns, maxSafeCols)));
    };

    recalc();
    const observer = new ResizeObserver(recalc);
    observer.observe(el);
    return () => observer.disconnect();
  }, [containerRef, desiredColumns]);

  return effectiveCols;
}

export default function BookmarksGrid({
  bookmarks,
  hasNextPage = false,
  fetchNextPage = () => ({}),
  isFetchingNextPage = false,
  showEditorCard = false,
  isSearch = false,
}: {
  bookmarks: ZBookmark[];
  showEditorCard?: boolean;
  isSearch?: boolean;
  hasNextPage?: boolean;
  isFetchingNextPage?: boolean;
  fetchNextPage?: () => void;
}) {
  const { t } = useTranslation();
  const layout = useBookmarkLayout();
  const gridColumns = useGridColumns();
  const [, startTransition] = useTransition();
  const [sliderCols, setSliderCols] = useState(gridColumns);
  const gridContainerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setSliderCols(gridColumns);
  }, [gridColumns]);

  const typeFilter = useWorkbenchStore((s) => s.typeFilter);
  const setTypeFilter = useWorkbenchStore((s) => s.setTypeFilter);
  const breakpoint = useWorkbenchStore((s) => s.breakpoint);

  const filteredBookmarks = useMemo(
    () => bookmarks.filter((b) => matchesTypeFilter(b, typeFilter)),
    [bookmarks, typeFilter],
  );

  const effectiveCols = useSafeGridColumns(gridContainerRef, sliderCols);

  const setVisibleBookmarks = useBulkActionsStore(
    (state) => state.setVisibleBookmarks,
  );
  const setListContext = useBulkActionsStore((state) => state.setListContext);
  const setInBookmarkGrid = useInBookmarkGridStore(
    (state) => state.setInBookmarkGrid,
  );
  const withinListContext = useBookmarkListContext();
  const { ref: loadMoreRef, inView: loadMoreButtonInView } = useInView();

  // For list/compact layouts, navigation is single-column
  const isListLayout = layout === "list" || layout === "compact";
  const navColumns = isListLayout ? 1 : effectiveCols;

  const {
    helpDialogOpen,
    setHelpDialogOpen,
    deleteDialogOpen,
    setDeleteDialogOpen,
    isBulkDelete,
    deleteCount,
    confirmDelete,
    isDeletePending,
  } = useBookmarkKeyboardNavigation({
    bookmarks: filteredBookmarks,
    columns: navColumns,
    hasNextPage,
    isFetchingNextPage,
    fetchNextPage,
  });

  useEffect(() => {
    setVisibleBookmarks(filteredBookmarks);
    setListContext(withinListContext);

    return () => {
      setVisibleBookmarks([]);
      setListContext(undefined);
    };
  }, [filteredBookmarks, setListContext, setVisibleBookmarks, withinListContext]);

  useEffect(() => {
    setInBookmarkGrid(true);
    return () => {
      setInBookmarkGrid(false);
    };
  }, [setInBookmarkGrid]);

  useEffect(() => {
    if (loadMoreButtonInView && hasNextPage && !isFetchingNextPage) {
      fetchNextPage();
    }
  }, [fetchNextPage, hasNextPage, isFetchingNextPage, loadMoreButtonInView]);

  const handleColSliderChange = (nextCols: number) => {
    setSliderCols(nextCols);
    startTransition(async () => {
      if (layout === "list" || layout === "compact") {
        await updateBookmarksLayout("grid");
      }
      await updateGridColumns(nextCols);
    });
  };

  if (bookmarks.length == 0 && !showEditorCard) {
    return (
      <>
        <NoBookmarksBanner isSearch={isSearch} />
        <KeyboardShortcutsDialog
          open={helpDialogOpen}
          setOpen={setHelpDialogOpen}
        />
      </>
    );
  }

  const isMasonry = layout === "masonry";
  const children = [
    showEditorCard && (
      <StyledBookmarkCard key={"editor"} className={cn(isMasonry && "mb-3")}>
        <EditorCard />
      </StyledBookmarkCard>
    ),
    ...filteredBookmarks.map((bookmark, index) => (
      <BookmarkGridItem
        key={bookmark.id}
        bookmark={bookmark}
        index={index}
        inMasonry={isMasonry}
      />
    )),
  ];

  return (
    <div ref={gridContainerRef} className="flex flex-col">
      {/* Compact Center Filter Bar */}
      <div className="-mx-3 -mt-3 mb-3 flex min-h-[38px] flex-wrap items-center justify-between gap-2 border-b border-[var(--kk-border-sub)] bg-[var(--kk-s1)] px-3 py-1.5 sm:-mx-4 sm:-mt-4 sm:px-4">
        <div className="flex max-w-full items-center gap-1 overflow-x-auto">
          {TYPE_FILTER_OPTIONS.map((opt) => {
            const active = typeFilter === opt.id;
            return (
              <button
                key={opt.id}
                type="button"
                onClick={() => setTypeFilter(opt.id)}
                className={cn(
                  "inline-flex h-6 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-[5px] border px-2 text-[11.5px] transition-colors",
                  active
                    ? "border-[var(--kk-border-strong)] bg-[var(--kk-s3)] text-[var(--kk-text-1)]"
                    : "border-[var(--kk-border-sub)] bg-transparent text-[var(--kk-text-2)] hover:border-[var(--kk-border)] hover:bg-[var(--kk-s2)] hover:text-[var(--kk-text-1)]",
                )}
              >
                {opt.dotColor && (
                  <span
                    className="size-1.5 shrink-0 rounded-full"
                    style={{ backgroundColor: opt.dotColor }}
                  />
                )}
                <span>{t(opt.labelKey)}</span>
              </button>
            );
          })}
        </div>

        <div className="ml-auto flex shrink-0 items-center gap-2">
          <span className="whitespace-nowrap font-mono text-[11px] text-[var(--kk-text-3)]">
            {t("workbench.items_count", { count: filteredBookmarks.length })}
          </span>
          {(breakpoint === "wide" || breakpoint === "laptop") && (
            <>
              <span className="h-3.5 w-px bg-[var(--kk-border-sub)]" />
              <label
                title={t("workbench.columns_hint")}
                className="inline-flex items-center gap-1.5 text-[11px] text-[var(--kk-text-3)]"
              >
                <span>{t("workbench.columns_label")}</span>
                <input
                  type="range"
                  min={1}
                  max={6}
                  step={1}
                  value={sliderCols}
                  onChange={(e) => handleColSliderChange(Number(e.target.value))}
                  className="h-1 w-16 cursor-pointer accent-[#9b9ba5]"
                />
              </label>
            </>
          )}
        </div>
      </div>

      {filteredBookmarks.length === 0 && !showEditorCard ? (
        <div className="flex flex-col items-center justify-center gap-3 rounded-lg border border-dashed border-[var(--kk-border)] bg-[var(--kk-s2)]/40 py-14 text-center">
          <p className="text-sm text-[var(--kk-text-2)]">
            {t("workbench.filter_empty_title")}
          </p>
          <button
            type="button"
            onClick={() => setTypeFilter("all")}
            className="rounded-md border border-[var(--kk-border)] bg-[var(--kk-s3)] px-3 py-1.5 text-xs font-medium text-[var(--kk-text-1)] transition-colors hover:border-[var(--kk-border-strong)]"
          >
            {t("workbench.filter_empty_reset")}
          </button>
        </div>
      ) : (
        bookmarkLayoutSwitch(layout, {
          masonry: (
            <Masonry
              className="-ml-3 flex w-auto"
              columnClassName="pl-3 [container-type:inline-size]"
              breakpointCols={effectiveCols}
            >
              {children}
            </Masonry>
          ),
          grid: (
            <div
              className="grid items-start gap-3"
              style={{
                gridTemplateColumns: `repeat(${effectiveCols}, minmax(0, 1fr))`,
              }}
            >
              {children}
            </div>
          ),
          list: <div className="flex flex-col gap-1.5">{children}</div>,
          compact: (
            <div className="flex flex-col divide-y divide-[var(--kk-border-sub)] overflow-hidden rounded-lg border border-[var(--kk-border-sub)] bg-card">
              {children}
            </div>
          ),
        })
      )}
      {hasNextPage && (
        <div className="mt-4 flex justify-center">
          <ActionButton
            ref={loadMoreRef}
            ignoreDemoMode={true}
            loading={isFetchingNextPage}
            onClick={() => fetchNextPage()}
            variant="ghost"
          >
            {t("actions.load_more")}
          </ActionButton>
        </div>
      )}

      <KeyboardShortcutsDialog
        open={helpDialogOpen}
        setOpen={setHelpDialogOpen}
      />

      <ActionConfirmingDialog
        open={deleteDialogOpen}
        setOpen={setDeleteDialogOpen}
        title={t("dialogs.bookmarks.delete_confirmation_title")}
        description={
          isBulkDelete
            ? t("dialogs.bookmarks.bulk_delete_confirmation_description", {
                count: deleteCount,
              })
            : t("dialogs.bookmarks.delete_confirmation_description")
        }
        actionButton={() => (
          <ActionButton
            type="button"
            variant="destructive"
            loading={isDeletePending}
            onClick={confirmDelete}
          >
            {t("actions.delete")}
          </ActionButton>
        )}
      />
    </div>
  );
}
