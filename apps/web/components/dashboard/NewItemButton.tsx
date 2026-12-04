"use client";

import { useEffect } from "react";
import EditorCard from "@/components/dashboard/bookmarks/EditorCard";
import { Button } from "@/components/ui/button";
import {
  Tooltip,
  TooltipContent,
  TooltipPortal,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { useTranslation } from "@/lib/i18n/client";
import { useKeyboardNavigationStore } from "@/lib/store/useKeyboardNavigationStore";
import { useNewItemTargetStore } from "@/lib/store/useNewItemTargetStore";
import { useWorkbenchStore } from "@/lib/store/useWorkbenchStore";
import { getOS } from "@/lib/utils";
import { Plus } from "lucide-react";

import { BookmarkGridContextProvider } from "@karakeep/shared-react/hooks/bookmark-grid-context";

// Always accessible from the compact topbar on bookmark grid pages
export default function NewItemButton() {
  const query = useNewItemTargetStore((state) => state.query);

  if (!query) {
    return null;
  }

  return (
    <BookmarkGridContextProvider query={query}>
      <NewItemDialog />
    </BookmarkGridContextProvider>
  );
}

function NewItemDialog() {
  const { t } = useTranslation();
  const breakpoint = useWorkbenchStore((s) => s.breakpoint);
  const open = useKeyboardNavigationStore((state) => state.newItemDialogOpen);
  const setOpen = useKeyboardNavigationStore(
    (state) => state.setNewItemDialogOpen,
  );

  // Don't leave the grid's shortcuts paused if the button goes away while the
  // dialog is open (e.g. navigating to a page without a grid).
  useEffect(() => () => setOpen(false), [setOpen]);

  const label = `${t("workbench.quick_add")} (${getOS() === "macos" ? "⌘" : "Ctrl"} + E)`;

  return (
    <>
      <Tooltip delayDuration={100}>
        <TooltipTrigger asChild>
          <Button
            type="button"
            size="none"
            aria-label={t("workbench.quick_add")}
            onClick={() => setOpen(true)}
            className="inline-flex h-7 items-center gap-1 rounded-md border border-white/15 bg-[var(--kk-accent)] px-2 text-xs font-medium text-white shadow-none transition-colors hover:bg-[#6b76de]"
          >
            <Plus className="size-3.5" strokeWidth={2.4} />
            {breakpoint !== "mobile" && (
              <span className="hidden sm:inline">{t("workbench.quick_add")}</span>
            )}
          </Button>
        </TooltipTrigger>
        <TooltipPortal>
          <TooltipContent>{label}</TooltipContent>
        </TooltipPortal>
      </Tooltip>
      <EditorCard dialog={{ open, onOpenChange: setOpen }} />
    </>
  );
}
