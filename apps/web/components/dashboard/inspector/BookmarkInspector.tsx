"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import BookmarkFormattedCreatedAt from "@/components/dashboard/bookmarks/BookmarkFormattedCreatedAt";
import { BookmarkTagsEditor } from "@/components/dashboard/bookmarks/BookmarkTagsEditor";
import {
  ArchivedActionIcon,
  FavouritedActionIcon,
} from "@/components/dashboard/bookmarks/icons";
import SummarizeBookmarkArea from "@/components/dashboard/bookmarks/SummarizeBookmarkArea";
import { useArchiveBookmarkWithUndo } from "@/components/dashboard/bookmarks/useArchiveBookmarkWithUndo";
import { BookmarkListsField } from "@/components/dashboard/preview/BookmarkListsField";
import HighlightsBox from "@/components/dashboard/preview/HighlightsBox";
import { NoteEditor } from "@/components/dashboard/preview/NoteEditor";
import { Button } from "@/components/ui/button";
import { toast } from "@/components/ui/sonner";
import {
  Tooltip,
  TooltipContent,
  TooltipPortal,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { useSession } from "@/lib/auth/client";
import useBulkActionsStore from "@/lib/bulkActions";
import { useClientConfig } from "@/lib/clientConfig";
import { useTranslation } from "@/lib/i18n/client";
import { useWorkbenchStore } from "@/lib/store/useWorkbenchStore";
import { cn } from "@/lib/utils";
import { useQuery } from "@tanstack/react-query";
import {
  BookOpen,
  Check,
  Copy,
  ExternalLink,
  FileText,
  Globe,
  Image as ImageIcon,
  NotebookPen,
  X,
} from "lucide-react";

import type { ZBookmark } from "@karakeep/shared/types/bookmarks";
import { useUpdateBookmark } from "@karakeep/shared-react/hooks/bookmarks";
import { useTRPC } from "@karakeep/shared-react/trpc";
import { BookmarkTypes } from "@karakeep/shared/types/bookmarks";
import { getAssetUrl } from "@karakeep/shared/utils/assetUtils";
import {
  getBookmarkDisplayTitle,
  getBookmarkLinkImageUrl,
  getSourceUrl,
  isBookmarkStillCrawling,
} from "@karakeep/shared/utils/bookmarkUtils";

const WIDTH_PRESETS = [260, 300, 380, 460];

function getTypeLabelKey(
  bookmark: ZBookmark,
):
  | "workbench.filter_link"
  | "workbench.filter_text"
  | "workbench.filter_pdf"
  | "workbench.filter_image"
  | "common.bookmarks" {
  switch (bookmark.content.type) {
    case BookmarkTypes.LINK:
      return "workbench.filter_link";
    case BookmarkTypes.TEXT:
      return "workbench.filter_text";
    case BookmarkTypes.ASSET:
      return bookmark.content.assetType === "pdf"
        ? "workbench.filter_pdf"
        : "workbench.filter_image";
    default:
      return "common.bookmarks";
  }
}

function getPreviewThumbnail(bookmark: ZBookmark): string | null {
  switch (bookmark.content.type) {
    case BookmarkTypes.LINK:
      return getBookmarkLinkImageUrl(bookmark.content)?.url ?? null;
    case BookmarkTypes.ASSET: {
      if (bookmark.content.assetType === "image") {
        return getAssetUrl(bookmark.content.assetId);
      }
      const pdfShot = bookmark.assets.find(
        (a) => a.assetType === "assetScreenshot",
      )?.id;
      return pdfShot ? getAssetUrl(pdfShot) : null;
    }
    case BookmarkTypes.TEXT: {
      const banner = bookmark.assets.find(
        (a) => a.assetType === "bannerImage",
      )?.id;
      return banner ? getAssetUrl(banner) : null;
    }
    default:
      return null;
  }
}

function getHostname(url: string | null | undefined): string | null {
  if (!url) return null;
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return url;
  }
}

function InspectorTitleInput({
  bookmark,
  disabled,
}: {
  bookmark: ZBookmark;
  disabled: boolean;
}) {
  const { t } = useTranslation();
  const displayTitle = getBookmarkDisplayTitle(bookmark) ?? "";
  const [draft, setDraft] = useState(displayTitle);

  useEffect(() => {
    setDraft(displayTitle);
  }, [bookmark.id, displayTitle]);

  const { mutate: updateBookmark } = useUpdateBookmark({
    onSuccess: () => {
      toast({ description: t("workbench.title_saved") });
    },
    onError: () => {
      toast({
        description: t("common.something_went_wrong"),
        variant: "destructive",
      });
    },
  });

  const commit = () => {
    if (disabled) return;
    const trimmed = draft.trim();
    const current = (bookmark.title ?? displayTitle).trim();
    if (trimmed === current) return;
    updateBookmark({
      bookmarkId: bookmark.id,
      title: trimmed.length > 0 ? trimmed : null,
    });
  };

  return (
    <textarea
      rows={2}
      value={draft}
      disabled={disabled}
      placeholder={t("workbench.title_placeholder")}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => {
        if (e.key === "Enter" && !e.shiftKey) {
          e.preventDefault();
          e.currentTarget.blur();
        }
      }}
      className="-mx-1.5 -my-1 w-[calc(100%+12px)] resize-none rounded-[5px] border border-transparent bg-transparent px-1.5 py-1 text-[13.5px] font-semibold leading-snug text-[var(--kk-text-1)] outline-none transition-colors placeholder:text-[var(--kk-text-3)] hover:border-[var(--kk-border-sub)] hover:bg-[var(--kk-s1)] focus:border-[var(--kk-border-strong)] focus:bg-[var(--kk-s1)] disabled:cursor-default disabled:hover:border-transparent disabled:hover:bg-transparent"
    />
  );
}

export default function BookmarkInspector({
  clampedWidth,
}: {
  clampedWidth: number;
}) {
  const { t } = useTranslation();
  const router = useRouter();
  const api = useTRPC();
  const { data: session } = useSession();
  const demoMode = !!useClientConfig().demoMode;

  const breakpoint = useWorkbenchStore((s) => s.breakpoint);
  const selectedBookmarkId = useWorkbenchStore((s) => s.selectedBookmarkId);
  const selectBookmark = useWorkbenchStore((s) => s.selectBookmark);
  const setInspectorOpen = useWorkbenchStore((s) => s.setInspectorOpen);
  const setInspectorWidth = useWorkbenchStore((s) => s.setInspectorWidth);
  const visibleBookmarks = useBulkActionsStore((s) => s.visibleBookmarks);

  const [copied, setCopied] = useState(false);

  // Auto-select the first visible bookmark when nothing is selected on desktop
  useEffect(() => {
    if (visibleBookmarks.length === 0) {
      return;
    }
    const stillVisible =
      selectedBookmarkId &&
      visibleBookmarks.some((b) => b.id === selectedBookmarkId);
    if (!stillVisible) {
      selectBookmark(visibleBookmarks[0].id);
    }
  }, [visibleBookmarks, selectedBookmarkId, selectBookmark]);

  const fallbackBookmark = visibleBookmarks.find(
    (b) => b.id === selectedBookmarkId,
  );

  const { data: liveBookmark } = useQuery(
    api.bookmarks.getBookmark.queryOptions(
      { bookmarkId: selectedBookmarkId ?? "" },
      {
        enabled: !!selectedBookmarkId,
        initialData: fallbackBookmark,
      },
    ),
  );

  const bookmark = liveBookmark ?? fallbackBookmark ?? null;

  const { mutate: updateBookmark } = useUpdateBookmark({
    onError: () => {
      toast({
        description: t("common.something_went_wrong"),
        variant: "destructive",
      });
    },
  });
  const { setArchived } = useArchiveBookmarkWithUndo();

  const isWideInspector = clampedWidth >= 380 && breakpoint !== "mobile";
  const showCloseBtn = breakpoint !== "wide";

  const cycleWidthPreset = () => {
    const next =
      WIDTH_PRESETS.find((p) => p > clampedWidth + 10) ?? WIDTH_PRESETS[0];
    setInspectorWidth(next);
    toast({
      description: t("workbench.inspector_preset_toast", { width: next }),
    });
  };

  if (!bookmark) {
    return (
      <div className="flex h-full flex-col bg-[var(--kk-s2)]">
        <div className="flex h-[38px] min-h-[38px] items-center justify-between border-b border-[var(--kk-border-sub)] px-3">
          <span className="text-[11px] font-medium text-[var(--kk-text-2)]">
            {t("workbench.inspector_title")}
          </span>
          {showCloseBtn && (
            <Button
              type="button"
              variant="ghost"
              size="none"
              onClick={() => setInspectorOpen(false)}
              aria-label={t("workbench.close_inspector")}
              className="inline-flex size-6 items-center justify-center rounded-md text-[var(--kk-text-2)] hover:bg-[var(--kk-s3)] hover:text-[var(--kk-text-1)]"
            >
              <X className="size-3.5" />
            </Button>
          )}
        </div>
        <div className="flex flex-1 items-center justify-center p-6 text-center text-xs text-[var(--kk-text-3)]">
          {t("workbench.inspector_empty")}
        </div>
      </div>
    );
  }

  const isOwner = session?.user?.id === bookmark.userId;
  const readOnly = demoMode || !isOwner;
  const sourceUrl = getSourceUrl(bookmark);
  const thumbUrl = getPreviewThumbnail(bookmark);
  const typeLabel = t(getTypeLabelKey(bookmark));
  const previewPath = `/dashboard/preview/${bookmark.id}`;
  const domain = getHostname(sourceUrl);

  const statusText = bookmark.archived
    ? t("workbench.status_archived")
    : bookmark.content.type === BookmarkTypes.LINK
      ? isBookmarkStillCrawling(bookmark)
        ? t("workbench.status_crawling")
        : bookmark.content.crawlStatus === "failure"
          ? t("workbench.status_failed")
          : t("workbench.status_indexed")
      : t("workbench.status_local");

  const handleCopyUrl = async () => {
    if (!sourceUrl) return;
    try {
      await navigator.clipboard.writeText(sourceUrl);
      setCopied(true);
      toast({ description: t("workbench.copied") });
      setTimeout(() => setCopied(false), 1800);
    } catch {
      toast({
        description: t("common.something_went_wrong"),
        variant: "destructive",
      });
    }
  };

  return (
    <div className="flex h-full flex-col bg-[var(--kk-s2)] text-[var(--kk-text-1)]">
      {/* Inspector Header (38px) */}
      <div className="flex h-[38px] min-h-[38px] items-center justify-between gap-1.5 border-b border-[var(--kk-border-sub)] pl-3 pr-2">
        <span className="inline-flex min-w-0 items-center gap-1.5 truncate text-[11px] font-medium text-[var(--kk-text-2)]">
          {bookmark.content.type === BookmarkTypes.LINK && (
            <Globe className="size-3 shrink-0 text-blue-400" />
          )}
          {bookmark.content.type === BookmarkTypes.TEXT && (
            <NotebookPen className="size-3 shrink-0 text-emerald-400" />
          )}
          {bookmark.content.type === BookmarkTypes.ASSET &&
            (bookmark.content.assetType === "pdf" ? (
              <FileText className="size-3 shrink-0 text-orange-400" />
            ) : (
              <ImageIcon className="size-3 shrink-0 text-pink-400" />
            ))}
          <span className="truncate">
            {typeLabel} · {t("workbench.inspector_title")}
          </span>
        </span>

        <div className="flex shrink-0 items-center gap-0.5">
          {breakpoint !== "mobile" && (
            <Tooltip delayDuration={200}>
              <TooltipTrigger asChild>
                <button
                  type="button"
                  onClick={cycleWidthPreset}
                  className="mr-0.5 rounded-[4px] border border-[var(--kk-border-sub)] bg-[var(--kk-s1)] px-1.5 py-0.5 font-mono text-[10px] text-[var(--kk-text-3)] transition-colors hover:border-[var(--kk-border)] hover:text-[var(--kk-text-1)]"
                >
                  {Math.round(clampedWidth)}px
                </button>
              </TooltipTrigger>
              <TooltipPortal>
                <TooltipContent>{t("workbench.width_pill_hint")}</TooltipContent>
              </TooltipPortal>
            </Tooltip>
          )}

          <Tooltip delayDuration={150}>
            <TooltipTrigger asChild>
              <Link
                href={previewPath}
                aria-label={t("workbench.open_reader")}
                className="inline-flex size-7 items-center justify-center rounded-md text-[var(--kk-text-2)] transition-colors hover:bg-[var(--kk-s3)] hover:text-[var(--kk-text-1)]"
              >
                <BookOpen className="size-3.5" />
              </Link>
            </TooltipTrigger>
            <TooltipPortal>
              <TooltipContent>{t("workbench.open_reader")}</TooltipContent>
            </TooltipPortal>
          </Tooltip>

          {!readOnly && (
            <>
              <Tooltip delayDuration={150}>
                <TooltipTrigger asChild>
                  <button
                    type="button"
                    aria-label={
                      bookmark.favourited
                        ? t("actions.unfavorite")
                        : t("actions.favorite")
                    }
                    onClick={() =>
                      updateBookmark({
                        bookmarkId: bookmark.id,
                        favourited: !bookmark.favourited,
                      })
                    }
                    className="inline-flex size-7 items-center justify-center rounded-md text-[var(--kk-text-2)] transition-colors hover:bg-[var(--kk-s3)] hover:text-[var(--kk-text-1)]"
                  >
                    <FavouritedActionIcon
                      className="size-3.5"
                      favourited={bookmark.favourited}
                    />
                  </button>
                </TooltipTrigger>
                <TooltipPortal>
                  <TooltipContent>
                    {bookmark.favourited
                      ? t("actions.unfavorite")
                      : t("actions.favorite")}
                  </TooltipContent>
                </TooltipPortal>
              </Tooltip>

              <Tooltip delayDuration={150}>
                <TooltipTrigger asChild>
                  <button
                    type="button"
                    aria-label={
                      bookmark.archived
                        ? t("actions.unarchive")
                        : t("actions.archive")
                    }
                    onClick={() => setArchived(bookmark.id, !bookmark.archived)}
                    className="inline-flex size-7 items-center justify-center rounded-md text-[var(--kk-text-2)] transition-colors hover:bg-[var(--kk-s3)] hover:text-[var(--kk-text-1)]"
                  >
                    <ArchivedActionIcon
                      className="size-3.5"
                      archived={bookmark.archived}
                    />
                  </button>
                </TooltipTrigger>
                <TooltipPortal>
                  <TooltipContent>
                    {bookmark.archived
                      ? t("actions.unarchive")
                      : t("actions.archive")}
                  </TooltipContent>
                </TooltipPortal>
              </Tooltip>
            </>
          )}

          {showCloseBtn && (
            <button
              type="button"
              onClick={() => setInspectorOpen(false)}
              aria-label={t("workbench.close_inspector")}
              className="inline-flex size-7 items-center justify-center rounded-md text-[var(--kk-text-2)] transition-colors hover:bg-[var(--kk-s3)] hover:text-[var(--kk-text-1)]"
            >
              <X className="size-3.5" />
            </button>
          )}
        </div>
      </div>

      {/* Scrollable Inspector Body */}
      <div className="sidebar-scrollbar flex flex-1 flex-col gap-3.5 overflow-y-auto p-3">
        {/* Preview Thumbnail / Note Snippet */}
        {thumbUrl ? (
          <button
            type="button"
            onClick={() => router.push(previewPath)}
            className="group relative aspect-video w-full overflow-hidden rounded-[7px] border border-[var(--kk-border)] bg-[#131316] text-left"
          >
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={thumbUrl}
              alt=""
              className="size-full object-cover object-top transition-transform duration-200 group-hover:scale-[1.02]"
            />
            <div className="absolute inset-0 flex items-center justify-center bg-black/50 opacity-0 transition-opacity group-hover:opacity-100">
              <span className="inline-flex items-center gap-1.5 rounded-md border border-white/15 bg-[#27272e]/95 px-2.5 py-1 text-xs font-medium text-white">
                <BookOpen className="size-3.5" />
                {t("workbench.open_reader")}
              </span>
            </div>
          </button>
        ) : bookmark.content.type === BookmarkTypes.TEXT ? (
          <button
            type="button"
            onClick={() => router.push(previewPath)}
            className="group relative w-full overflow-hidden rounded-[7px] border border-[var(--kk-border)] bg-[var(--kk-s1)] p-2.5 text-left"
          >
            <p className="line-clamp-4 whitespace-pre-wrap font-mono text-[11px] leading-relaxed text-[var(--kk-text-2)]">
              {bookmark.content.text}
            </p>
            <div className="absolute inset-0 flex items-center justify-center bg-black/45 opacity-0 transition-opacity group-hover:opacity-100">
              <span className="inline-flex items-center gap-1.5 rounded-md border border-white/15 bg-[#27272e]/95 px-2.5 py-1 text-xs font-medium text-white">
                <BookOpen className="size-3.5" />
                {t("workbench.open_reader")}
              </span>
            </div>
          </button>
        ) : null}

        {/* Editable Title */}
        <InspectorTitleInput bookmark={bookmark} disabled={readOnly} />

        {/* Source URL Row */}
        {sourceUrl && (
          <div className="flex items-center gap-1.5 rounded-[5px] border border-[var(--kk-border-sub)] bg-[var(--kk-s1)] px-2 py-1.5 font-mono text-[11px] text-[var(--kk-text-3)]">
            <span className="min-w-0 flex-1 truncate" title={sourceUrl}>
              {sourceUrl}
            </span>
            <button
              type="button"
              onClick={handleCopyUrl}
              className="inline-flex shrink-0 items-center gap-1 rounded px-1.5 py-0.5 font-sans text-[11px] text-[var(--kk-text-2)] transition-colors hover:bg-[var(--kk-s3)] hover:text-[var(--kk-text-1)]"
              title={t("workbench.copy_url")}
            >
              {copied ? (
                <Check className="size-3 text-emerald-400" />
              ) : (
                <Copy className="size-3" />
              )}
              <span>{copied ? t("workbench.copied") : t("workbench.copy_url")}</span>
            </button>
            <a
              href={sourceUrl}
              target="_blank"
              rel="noreferrer"
              aria-label={t("actions.open_original")}
              title={t("actions.open_original")}
              className="inline-flex size-5 shrink-0 items-center justify-center rounded text-[var(--kk-text-2)] transition-colors hover:bg-[var(--kk-s3)] hover:text-[var(--kk-text-1)]"
            >
              <ExternalLink className="size-3" />
            </a>
          </div>
        )}

        {/* AI Summary */}
        <div className="[&_.bg-muted]:border [&_.bg-muted]:border-[var(--kk-border-sub)] [&_.bg-muted]:border-l-2 [&_.bg-muted]:border-l-[var(--kk-accent)] [&_.bg-muted]:bg-[var(--kk-s1)] [&_.bg-muted]:text-xs">
          <SummarizeBookmarkArea bookmark={bookmark} readOnly={readOnly} />
        </div>

        {/* Tags */}
        <section className="flex flex-col gap-1.5">
          <div className="flex items-center justify-between text-[11px] font-semibold text-[var(--kk-text-3)]">
            <span>{t("common.tags")}</span>
          </div>
          <BookmarkTagsEditor
            bookmark={bookmark}
            disabled={readOnly}
            variant="inline"
          />
        </section>

        {/* Lists */}
        <section className="flex flex-col gap-1.5">
          <div className="flex items-center justify-between text-[11px] font-semibold text-[var(--kk-text-3)]">
            <span>{t("common.lists")}</span>
          </div>
          <BookmarkListsField bookmarkId={bookmark.id} />
        </section>

        {/* Note Editor (debounced auto-save) */}
        <section className="flex flex-col gap-1">
          <NoteEditor bookmark={bookmark} disabled={readOnly} />
        </section>

        {/* Highlights */}
        <HighlightsBox bookmarkId={bookmark.id} readOnly={readOnly} />

        {/* Metadata Grid (auto-expands to 2-column matrix when width >= 380px) */}
        <div
          className={cn(
            "grid gap-x-2 gap-y-1.5 border-t border-[var(--kk-border-sub)] pt-2.5 text-[11.5px]",
            isWideInspector
              ? "grid-cols-[64px_1fr_64px_1fr]"
              : "grid-cols-[74px_1fr]",
          )}
        >
          <span className="text-[var(--kk-text-3)]">
            {t("workbench.meta_type")}
          </span>
          <span
            className={cn(
              "truncate text-[11px] text-[var(--kk-text-2)]",
              isWideInspector ? "text-left" : "text-right",
            )}
          >
            {typeLabel}
          </span>

          <span className="text-[var(--kk-text-3)]">
            {t("workbench.meta_created")}
          </span>
          <span
            suppressHydrationWarning
            className={cn(
              "truncate text-[11px] text-[var(--kk-text-2)]",
              isWideInspector ? "text-left" : "text-right",
            )}
          >
            <BookmarkFormattedCreatedAt createdAt={bookmark.createdAt} />
          </span>

          {domain && (
            <>
              <span className="text-[var(--kk-text-3)]">
                {t("workbench.meta_domain")}
              </span>
              <span
                title={domain}
                className={cn(
                  "truncate text-[11px] text-[var(--kk-text-2)]",
                  isWideInspector ? "text-left" : "text-right",
                )}
              >
                {domain}
              </span>
            </>
          )}

          {bookmark.content.type === BookmarkTypes.LINK &&
            bookmark.content.author && (
              <>
                <span className="text-[var(--kk-text-3)]">
                  {t("workbench.meta_author")}
                </span>
                <span
                  title={bookmark.content.author}
                  className={cn(
                    "truncate text-[11px] text-[var(--kk-text-2)]",
                    isWideInspector ? "text-left" : "text-right",
                  )}
                >
                  {bookmark.content.author}
                </span>
              </>
            )}

          <span className="text-[var(--kk-text-3)]">
            {t("workbench.meta_status")}
          </span>
          <span
            className={cn(
              "truncate text-[11px] text-[var(--kk-text-2)]",
              isWideInspector ? "text-left" : "text-right",
            )}
          >
            {statusText}
          </span>
        </div>

        {/* Full Reader CTA */}
        <div className="pt-1">
          <Link
            href={previewPath}
            className="flex h-8 w-full items-center justify-center gap-1.5 rounded-md border border-[var(--kk-border)] bg-[var(--kk-s3)] text-xs font-medium text-[var(--kk-text-1)] transition-colors hover:border-[var(--kk-border-strong)] hover:bg-[var(--kk-s4)]"
          >
            <BookOpen className="size-3.5" />
            <span>{t("workbench.open_reader")}</span>
          </Link>
        </div>
      </div>
    </div>
  );
}
