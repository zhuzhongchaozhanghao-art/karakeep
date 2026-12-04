import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  Archive,
  Check,
  Download,
  ExternalLink,
  Star,
  Trash2,
} from "lucide-react";
import { useNavigate, useParams } from "react-router-dom";

import {
  useAutoRefreshingBookmarkQuery,
  useDeleteBookmark,
  useUpdateBookmark,
} from "@karakeep/shared-react/hooks/bookmarks";
import { BookmarkTypes } from "@karakeep/shared/types/bookmarks";
import {
  getSourceUrl,
  isBookmarkStillCrawling,
} from "@karakeep/shared/utils/bookmarkUtils";

import {
  CLIP_ARCHIVE_META_KEY_NAME,
  ClipArchiveMeta,
  zClipArchiveMetaSchema,
} from "./background/protocol";
import { ErrorCallout } from "./components/ErrorCallout";
import { ListsSelector } from "./components/ListsSelector";
import { NoteEditor } from "./components/NoteEditor";
import TagList from "./components/TagList";
import { TagsSelector } from "./components/TagsSelector";
import { TitleEditor } from "./components/TitleEditor";
import Spinner from "./Spinner";
import { cn } from "./utils/css";
import { useExtT } from "./utils/i18n";
import usePluginSettings from "./utils/settings";
import { useTRPC } from "./utils/trpc";
import { MessageType } from "./utils/type";

export default function BookmarkSavedPage() {
  const { bookmarkId } = useParams();
  const navigate = useNavigate();
  const api = useTRPC();
  const { t } = useExtT();
  const [error, setError] = useState("");
  const [storedClipMeta, setStoredClipMeta] = useState<ClipArchiveMeta | null>(
    null,
  );
  const [exportStatus, setExportStatus] = useState<
    "idle" | "exporting" | "done" | "error"
  >("idle");
  const [exportError, setExportError] = useState<string | null>(null);

  useEffect(() => {
    if (!bookmarkId) {
      return;
    }
    let cancelled = false;
    chrome.storage.session
      .get(CLIP_ARCHIVE_META_KEY_NAME)
      .then((stored) => {
        if (cancelled) return;
        const map = stored[CLIP_ARCHIVE_META_KEY_NAME] as
          | Record<string, unknown>
          | undefined;
        const parsed = zClipArchiveMetaSchema.safeParse(map?.[bookmarkId]);
        setStoredClipMeta(parsed.success ? parsed.data : null);
      })
      .catch(() => {
        if (!cancelled) setStoredClipMeta(null);
      });
    return () => {
      cancelled = true;
    };
  }, [bookmarkId]);

  const clipMeta =
    bookmarkId && storedClipMeta?.bookmarkId === bookmarkId
      ? storedClipMeta
      : null;

  const { mutate: deleteBookmark, isPending } = useDeleteBookmark({
    onSuccess: async () => {
      try {
        const [currentTab] = await chrome.tabs.query({
          active: true,
          lastFocusedWindow: true,
        });
        await chrome.runtime.sendMessage({
          type: MessageType.BOOKMARK_REFRESH_BADGE,
          currentTab: currentTab,
        });
      } catch {
        // Badge refresh is best-effort
      }
      navigate("/bookmarkdeleted");
    },
    onError: (e) => {
      setError(e.message);
    },
  });

  const { mutate: updateBookmark, isPending: isUpdatingQuickAction } =
    useUpdateBookmark({
      onError: (e) => {
        setError(e.message);
      },
    });

  const { settings } = usePluginSettings();
  const { data: bookmark } = useAutoRefreshingBookmarkQuery({
    bookmarkId: bookmarkId ?? "",
  });
  const { data: existingLists } = useQuery(
    api.lists.getListsOfBookmark.queryOptions(
      { bookmarkId: bookmarkId ?? "" },
      { enabled: !!bookmarkId },
    ),
  );

  if (!bookmarkId) {
    return (
      <ErrorCallout title={t("bookmark_not_found")}>
        {t("bookmark_not_exist")}
      </ErrorCallout>
    );
  }

  const sourceUrl = bookmark ? getSourceUrl(bookmark) : null;
  let subtitle: string | null = null;
  if (sourceUrl) {
    try {
      const parsed = new URL(sourceUrl);
      subtitle = `${parsed.hostname.replace(/^www\./, "")}${parsed.pathname === "/" ? "" : parsed.pathname}`;
    } catch {
      subtitle = sourceUrl;
    }
  } else if (bookmark?.content.type === BookmarkTypes.TEXT) {
    subtitle = bookmark.content.text;
  }

  const serverArchiveAsset = bookmark?.assets?.find(
    (a) =>
      a.assetType === "precrawledArchive" || a.assetType === "fullPageArchive",
  );
  const offlineArchiveAssetId = clipMeta?.assetId ?? serverArchiveAsset?.id;
  const hasOfflineArchive = Boolean(offlineArchiveAssetId);
  const isCrawling = bookmark ? isBookmarkStillCrawling(bookmark) : false;
  const selectedListCount = existingLists?.lists.length ?? 0;
  const baseAddress = settings.address.replace(/\/+$/, "");
  const offlineArchiveHref =
    clipMeta?.savedAs === "text-attachment" && offlineArchiveAssetId
      ? `${baseAddress}/api/assets/${offlineArchiveAssetId}`
      : `${baseAddress}/dashboard/preview/${bookmarkId}?section=archive`;
  const directHtmlHref = offlineArchiveAssetId
    ? `${baseAddress}/api/assets/${offlineArchiveAssetId}`
    : null;

  const handleExportOfflineHtml = async () => {
    if (!offlineArchiveAssetId || exportStatus === "exporting") return;
    setExportStatus("exporting");
    setExportError(null);
    try {
      const response = await fetch(
        `${baseAddress}/api/assets/${offlineArchiveAssetId}`,
        {
          headers: {
            Authorization: `Bearer ${settings.apiKey}`,
            ...settings.customHeaders,
          },
        },
      );
      if (!response.ok) {
        throw new Error(`HTTP ${response.status}`);
      }
      const html = await response.text();
      const rawName =
        clipMeta?.filename ||
        `${(bookmark?.title || "karakeep-clip").replace(/[\\/:*?"<>|]+/g, "-").slice(0, 60)}.html`;
      const filename = rawName.toLowerCase().endsWith(".html")
        ? rawName
        : `${rawName}.html`;
      const blob = new Blob([html], { type: "text/html;charset=utf-8" });
      const blobUrl = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = blobUrl;
      link.download = filename;
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.setTimeout(() => URL.revokeObjectURL(blobUrl), 1500);
      setExportStatus("done");
      window.setTimeout(() => {
        setExportStatus((cur) => (cur === "done" ? "idle" : cur));
      }, 2200);
    } catch (e) {
      setExportStatus("error");
      setExportError(
        e instanceof Error ? e.message : t("export_html_failed"),
      );
    }
  };

  return (
    <div className="flex flex-col gap-3">
      {error && (
        <ErrorCallout title={t("could_not_delete")}>{error}</ErrorCallout>
      )}

      {/* Compact Saved Status Card */}
      <div className="flex items-center gap-2.5 rounded-[7px] border border-[var(--kk-border-sub)] bg-[var(--kk-s2)] px-2.5 py-2">
        <div className="grid size-6 shrink-0 place-items-center rounded-[6px] border border-emerald-400/35 bg-emerald-400/12 text-emerald-400">
          <Check className="size-3.5" strokeWidth={2.5} />
        </div>
        <div className="min-w-0 flex-1">
          <p className="text-[12.5px] font-semibold leading-tight text-[var(--kk-text-1)]">
            {t("saved_to_karakeep")}
          </p>
          <p className="truncate font-mono text-[10.5px] text-[var(--kk-text-3)]">
            {subtitle ?? t("saved_to_karakeep")}
          </p>
        </div>
        <a
          className="inline-flex h-6 shrink-0 items-center gap-1 whitespace-nowrap rounded-[5px] border border-[var(--kk-border)] bg-[var(--kk-s3)] px-2 text-[11px] font-medium text-[var(--kk-text-1)] transition-colors hover:border-[var(--kk-border-strong)] hover:bg-[var(--kk-s4)]"
          target="_blank"
          rel="noreferrer"
          href={`${baseAddress}/dashboard/preview/${bookmarkId}`}
        >
          <span>{t("open_detail")}</span>
          <ExternalLink className="size-3" />
        </a>
        <button
          type="button"
          onClick={() => deleteBookmark({ bookmarkId })}
          disabled={isPending}
          className="grid size-[26px] shrink-0 place-items-center rounded-[5px] text-[var(--kk-text-2)] transition-colors hover:bg-red-400/12 hover:text-red-400 disabled:opacity-50"
          aria-label={t("delete_bookmark")}
          title={t("delete_bookmark")}
        >
          {isPending ? (
            <Spinner className="size-3.5" />
          ) : (
            <Trash2 className="size-3.5" />
          )}
        </button>
      </div>

      {/* Quick Action Strip: Star + Archive + Snapshot/Index Badge */}
      <div className="grid grid-cols-[1fr_1fr_auto] gap-1.5">
        <button
          type="button"
          disabled={!bookmark || isUpdatingQuickAction}
          onClick={() => {
            if (!bookmark) return;
            updateBookmark({
              bookmarkId,
              favourited: !bookmark.favourited,
            });
          }}
          className={cn(
            "inline-flex h-[26px] items-center justify-center gap-1.5 rounded-[5px] border text-[11.5px] transition-colors disabled:opacity-50",
            bookmark?.favourited
              ? "border-amber-400/35 bg-amber-400/12 text-amber-400"
              : "border-[var(--kk-border-sub)] bg-[var(--kk-s0)] text-[var(--kk-text-2)] hover:border-[var(--kk-border)] hover:text-[var(--kk-text-1)]",
          )}
        >
          <Star
            className={cn("size-3", bookmark?.favourited && "fill-amber-400")}
          />
          <span>
            {bookmark?.favourited ? t("starred") : t("star_favourite")}
          </span>
        </button>

        <button
          type="button"
          disabled={!bookmark || isUpdatingQuickAction}
          onClick={() => {
            if (!bookmark) return;
            updateBookmark({
              bookmarkId,
              archived: !bookmark.archived,
            });
          }}
          className={cn(
            "inline-flex h-[26px] items-center justify-center gap-1.5 rounded-[5px] border text-[11.5px] transition-colors disabled:opacity-50",
            bookmark?.archived
              ? "border-[var(--kk-border-strong)] bg-[var(--kk-s3)] text-[var(--kk-text-1)]"
              : "border-[var(--kk-border-sub)] bg-[var(--kk-s0)] text-[var(--kk-text-2)] hover:border-[var(--kk-border)] hover:text-[var(--kk-text-1)]",
          )}
        >
          <Archive className="size-3" />
          <span>
            {bookmark?.archived ? t("archived") : t("move_to_archive")}
          </span>
        </button>

        {hasOfflineArchive ? (
          <a
            target="_blank"
            rel="noreferrer"
            href={offlineArchiveHref}
            title={t("open_offline_archive")}
            className="inline-flex h-[26px] items-center gap-1.5 rounded-[5px] border border-emerald-400/30 bg-emerald-400/10 px-2 text-[10.5px] font-medium text-emerald-300 transition-colors hover:border-emerald-400/50 hover:bg-emerald-400/18"
          >
            <span className="size-1.5 rounded-full bg-emerald-400" />
            <span>{t("open_offline_archive")}</span>
          </a>
        ) : (
          <span className="inline-flex h-[26px] items-center gap-1.5 rounded-[5px] border border-[var(--kk-border-sub)] bg-[var(--kk-s0)] px-2 text-[10.5px] text-[var(--kk-text-3)]">
            <span
              className={cn(
                "size-1.5 rounded-full",
                isCrawling
                  ? "animate-pulse bg-indigo-400"
                  : "bg-[var(--kk-text-3)]",
              )}
            />
            <span>
              {isCrawling ? t("status_crawling") : t("status_indexed")}
            </span>
          </span>
        )}
      </div>

      {/* Compact Offline Snapshot / Export Strip (only when offline archive exists) */}
      {hasOfflineArchive && directHtmlHref && (
        <div className="flex flex-col gap-1">
          <div className="flex items-center justify-between gap-2 rounded-[6px] border border-[var(--kk-border-sub)] bg-[var(--kk-s0)] px-2.5 py-1.5">
            <span
              className={cn(
                "min-w-0 truncate text-[10.5px]",
                clipMeta?.imageFailedCount
                  ? "text-amber-300"
                  : "text-[var(--kk-text-2)]",
              )}
              title={clipMeta?.imageFailureReason}
            >
              {clipMeta?.imageFailedCount
                ? t("clip_images_partial", {
                    count: clipMeta.imageFailedCount,
                  })
                : clipMeta
                  ? t("clip_snapshot_ready")
                  : t("offline_snapshot_ready")}
            </span>
            <div className="flex shrink-0 items-center gap-1.5">
              <a
                target="_blank"
                rel="noreferrer"
                href={directHtmlHref}
                className="inline-flex h-[22px] items-center rounded-[4px] border border-[var(--kk-border)] bg-[var(--kk-s2)] px-1.5 text-[10.5px] text-[var(--kk-text-2)] transition-colors hover:border-[var(--kk-border-strong)] hover:text-[var(--kk-text-1)]"
              >
                {t("open_html")}
              </a>
              <button
                type="button"
                onClick={handleExportOfflineHtml}
                disabled={exportStatus === "exporting"}
                className="inline-flex h-[22px] items-center gap-1 rounded-[4px] border border-[var(--kk-border)] bg-[var(--kk-s2)] px-1.5 text-[10.5px] font-medium text-[var(--kk-text-1)] transition-colors hover:border-[var(--kk-border-strong)] hover:bg-[var(--kk-s3)] disabled:opacity-50"
              >
                <Download className="size-3" />
                <span>
                  {exportStatus === "exporting"
                    ? t("exporting_html")
                    : exportStatus === "done"
                      ? t("exported_html")
                      : t("export_html")}
                </span>
              </button>
            </div>
          </div>
          {exportError && (
            <p className="px-0.5 text-[10.5px] text-red-400">
              {t("export_html_failed")}: {exportError}
            </p>
          )}
        </div>
      )}

      {/* Title */}
      <TitleEditor bookmarkId={bookmarkId} />

      {/* Tags */}
      <section className="flex flex-col gap-1.5">
        <div className="flex items-center justify-between text-[11px] font-semibold text-[var(--kk-text-3)]">
          <span>{t("section_tags")}</span>
          <span className="text-[10.5px] font-normal">{t("ai_auto_tag")}</span>
        </div>
        <div className="flex flex-wrap items-center gap-1.5 rounded-[6px] border border-[var(--kk-border-sub)] bg-[var(--kk-s0)] p-1.5">
          <TagList bookmarkId={bookmarkId} />
          <TagsSelector bookmarkId={bookmarkId} />
        </div>
      </section>

      {/* Lists with Inline Search & Semantic Color Dots */}
      <section className="flex flex-col gap-1.5">
        <div className="flex items-center justify-between text-[11px] font-semibold text-[var(--kk-text-3)]">
          <span>{t("section_lists")}</span>
          <span className="text-[10.5px] font-normal">
            {t("selected_lists_count", { count: selectedListCount })}
          </span>
        </div>
        <ListsSelector bookmarkId={bookmarkId} />
      </section>

      {/* Auto-saving Note */}
      <NoteEditor bookmarkId={bookmarkId} />
    </div>
  );
}
