"use client";

import { useTransition } from "react";
import BulkBookmarksAction from "@/components/dashboard/BulkBookmarksAction";
import NewItemButton from "@/components/dashboard/NewItemButton";
import SortOrderToggle from "@/components/dashboard/SortOrderToggle";
import ViewOptions from "@/components/dashboard/ViewOptions";
import { Button } from "@/components/ui/button";
import {
  Tooltip,
  TooltipContent,
  TooltipPortal,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { useTranslation } from "@/lib/i18n/client";
import { useInBookmarkGridStore } from "@/lib/store/useInBookmarkGridStore";
import { useWorkbenchStore } from "@/lib/store/useWorkbenchStore";
import { useBookmarkLayout } from "@/lib/userLocalSettings/bookmarksLayout";
import { updateBookmarksLayout } from "@/lib/userLocalSettings/userLocalSettings";
import { cn } from "@/lib/utils";
import { LayoutGrid, LayoutList, PanelRight } from "lucide-react";

export default function GlobalActions() {
  const { t } = useTranslation();
  const inBookmarkGrid = useInBookmarkGridStore(
    (state) => state.inBookmarkGrid,
  );
  const layout = useBookmarkLayout();
  const [, startTransition] = useTransition();
  const breakpoint = useWorkbenchStore((s) => s.breakpoint);
  const inspectorOpen = useWorkbenchStore((s) => s.inspectorOpen);
  const toggleInspector = useWorkbenchStore((s) => s.toggleInspector);

  if (!inBookmarkGrid) {
    return null;
  }

  const isGridLike = layout === "grid" || layout === "masonry";
  const isListLike = layout === "list" || layout === "compact";

  return (
    <div className="flex shrink-0 items-center gap-1">
      {/* Compact Grid / List Segmented Switcher */}
      {breakpoint !== "mobile" && (
        <div
          role="group"
          aria-label={t("view_options.layout")}
          className="inline-flex items-center gap-0.5 rounded-md border border-[var(--kk-border-sub)] bg-[var(--kk-s2)] p-0.5"
        >
          <button
            type="button"
            title={t("layouts.grid")}
            onClick={() =>
              startTransition(async () => {
                await updateBookmarksLayout("grid");
              })
            }
            className={cn(
              "inline-flex h-[22px] items-center gap-1 rounded-[4px] px-1.5 text-[11px] transition-colors",
              isGridLike
                ? "bg-[var(--kk-s4)] text-[var(--kk-text-1)]"
                : "text-[var(--kk-text-3)] hover:text-[var(--kk-text-2)]",
            )}
          >
            <LayoutGrid className="size-3" />
            <span className="hidden md:inline">{t("layouts.grid")}</span>
          </button>
          <button
            type="button"
            title={t("layouts.list")}
            onClick={() =>
              startTransition(async () => {
                await updateBookmarksLayout("list");
              })
            }
            className={cn(
              "inline-flex h-[22px] items-center gap-1 rounded-[4px] px-1.5 text-[11px] transition-colors",
              isListLike
                ? "bg-[var(--kk-s4)] text-[var(--kk-text-1)]"
                : "text-[var(--kk-text-3)] hover:text-[var(--kk-text-2)]",
            )}
          >
            <LayoutList className="size-3" />
            <span className="hidden md:inline">{t("layouts.list")}</span>
          </button>
        </div>
      )}

      {/* Compact Toolbar Actions */}
      <div className="flex items-center [&_button]:h-7 [&_button]:px-1.5">
        <ViewOptions />
        <BulkBookmarksAction />
        <SortOrderToggle />
      </div>

      {breakpoint !== "mobile" && (
        <div className="mx-0.5 h-4 w-px bg-[var(--kk-border-sub)]" />
      )}

      <NewItemButton />

      <Tooltip delayDuration={150}>
        <TooltipTrigger asChild>
          <Button
            type="button"
            variant="ghost"
            size="none"
            aria-label={t("workbench.toggle_inspector")}
            aria-pressed={inspectorOpen}
            onClick={toggleInspector}
            className={cn(
              "inline-flex size-7 items-center justify-center rounded-md border border-transparent text-[var(--kk-text-2)] transition-colors hover:bg-[var(--kk-s3)] hover:text-[var(--kk-text-1)]",
              inspectorOpen &&
                "border-[var(--kk-border)] bg-[var(--kk-s3)] text-[var(--kk-text-1)]",
            )}
          >
            <PanelRight className="size-4" strokeWidth={1.75} />
          </Button>
        </TooltipTrigger>
        <TooltipPortal>
          <TooltipContent>{t("workbench.toggle_inspector")}</TooltipContent>
        </TooltipPortal>
      </Tooltip>
    </div>
  );
}
