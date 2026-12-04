"use client";

import Link from "next/link";
import { Button } from "@/components/ui/button";
import {
  Tooltip,
  TooltipContent,
  TooltipPortal,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { useTranslation } from "@/lib/i18n/client";
import { useWorkbenchStore } from "@/lib/store/useWorkbenchStore";
import { cn } from "@/lib/utils";
import { Bookmark, PanelLeft } from "lucide-react";

export default function WorkbenchHeaderLeft() {
  const { t } = useTranslation();
  const sidebarOpen = useWorkbenchStore((s) => s.sidebarOpen);
  const toggleSidebar = useWorkbenchStore((s) => s.toggleSidebar);
  const breakpoint = useWorkbenchStore((s) => s.breakpoint);

  return (
    <div className="flex shrink-0 items-center gap-1.5">
      <Tooltip delayDuration={150}>
        <TooltipTrigger asChild>
          <Button
            type="button"
            variant="ghost"
            size="none"
            aria-label={t("workbench.toggle_sidebar")}
            aria-pressed={sidebarOpen}
            onClick={toggleSidebar}
            className={cn(
              "inline-flex size-7 items-center justify-center rounded-md border border-transparent text-[var(--kk-text-2)] transition-colors hover:bg-[var(--kk-s3)] hover:text-[var(--kk-text-1)]",
              sidebarOpen &&
                "border-[var(--kk-border)] bg-[var(--kk-s3)] text-[var(--kk-text-1)]",
            )}
          >
            <PanelLeft className="size-4" strokeWidth={1.75} />
          </Button>
        </TooltipTrigger>
        <TooltipPortal>
          <TooltipContent>{t("workbench.toggle_sidebar")}</TooltipContent>
        </TooltipPortal>
      </Tooltip>

      <Link
        href="/dashboard/bookmarks"
        className="flex items-center gap-2 rounded-md px-1.5 py-1 text-[13px] font-semibold tracking-tight text-[var(--kk-text-1)] transition-colors hover:bg-[var(--kk-s3)]"
      >
        <span className="grid size-5 place-items-center rounded-[5px] border border-[var(--kk-border-strong)] bg-gradient-to-b from-[#2b2b32] to-[#1d1d22] text-[#ededef] dark:from-[#2b2b32] dark:to-[#1d1d22]">
          <Bookmark className="size-3" strokeWidth={2.2} />
        </span>
        {breakpoint !== "mobile" && <span>Karakeep</span>}
      </Link>
    </div>
  );
}
