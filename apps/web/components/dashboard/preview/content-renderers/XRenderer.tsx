"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { FullPageSpinner } from "@/components/ui/full-page-spinner";
import { formatLocalDate } from "@/lib/date-format";
import { useTranslation } from "@/lib/i18n/client";
import { cn } from "@/lib/utils";
import { useQuery } from "@tanstack/react-query";
import {
  ChevronLeft,
  ChevronRight,
  Download,
  ExternalLink,
  HardDrive,
  MessageSquare,
  Play,
  ZoomIn,
} from "lucide-react";
import { Tweet } from "react-tweet";

import { useTRPC } from "@karakeep/shared-react/trpc";
import { BookmarkTypes, ZBookmark } from "@karakeep/shared/types/bookmarks";
import { getAssetUrl } from "@karakeep/shared/utils/assetUtils";
import { isAllowedBookmarkUrl } from "@karakeep/shared/utils/url";
import type {
  XPostMediaItem,
  XPostParagraph,
  XPostQuotedData,
} from "@karakeep/shared/utils/xPost";
import {
  buildLocalFallbackXPost,
  extractXStatusId,
  isLocalAssetUrl,
} from "@karakeep/shared/utils/xPost";

import { retryBookmarkQuery } from "../BookmarkLoadError";
import { ContentRenderer } from "./types";

interface LocalPreviewImage {
  url: string;
  alt?: string;
}

function canRenderX(bookmark: ZBookmark): boolean {
  if (bookmark.content.type !== BookmarkTypes.LINK) {
    return false;
  }

  return extractXStatusId(bookmark.content.url) !== null;
}

function getInitials(name?: string, handle?: string): string {
  const source = (name || handle || "X").replace(/^@/, "").trim();
  return source.slice(0, 1).toUpperCase() || "X";
}

function LocalAuthorAvatar({
  avatarUrl,
  name,
  handle,
  size = "md",
}: {
  avatarUrl?: string;
  name?: string;
  handle?: string;
  size?: "sm" | "md";
}) {
  const [failed, setFailed] = useState(false);
  const safeAvatarUrl = isLocalAssetUrl(avatarUrl) ? avatarUrl : null;
  const sizeClass = size === "sm" ? "size-7 text-xs" : "size-11 text-sm";

  if (safeAvatarUrl && !failed) {
    return (
      // oxlint-disable-next-line nextjs/no-img-element -- 本地资产由应用自身 /api/assets 提供服务
      <img
        src={safeAvatarUrl}
        alt={name || handle || "Author avatar"}
        className={cn(
          "shrink-0 rounded-full border bg-muted object-cover",
          sizeClass,
        )}
        onError={() => setFailed(true)}
      />
    );
  }

  return (
    <div
      aria-hidden
      className={cn(
        "flex shrink-0 items-center justify-center rounded-full border bg-muted font-semibold text-muted-foreground",
        sizeClass,
      )}
    >
      {getInitials(name, handle)}
    </div>
  );
}

function XPostTextBody({
  text,
  paragraphs,
  compact = false,
}: {
  text: string;
  paragraphs?: XPostParagraph[];
  compact?: boolean;
}) {
  const textClass = compact
    ? "whitespace-pre-wrap break-words text-sm leading-relaxed text-foreground"
    : "whitespace-pre-wrap break-words text-[15px] leading-relaxed text-foreground";

  if (paragraphs && paragraphs.length > 0) {
    return (
      <div className="space-y-3">
        {paragraphs.map((paragraph, pIndex) => (
          <p key={pIndex} className={textClass}>
            {paragraph.segments.map((segment, sIndex) =>
              segment.type === "link" &&
              segment.href &&
              isAllowedBookmarkUrl(segment.href) ? (
                <a
                  key={sIndex}
                  href={segment.href}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-primary underline-offset-4 hover:underline"
                >
                  {segment.text}
                </a>
              ) : (
                <span key={sIndex}>{segment.text}</span>
              ),
            )}
          </p>
        ))}
      </div>
    );
  }

  if (!text.trim()) {
    return null;
  }

  return <p className={textClass}>{text}</p>;
}

function LocalMediaGrid({
  media,
  localVideoUrl,
  onOpenImage,
}: {
  media: XPostMediaItem[];
  localVideoUrl?: string;
  onOpenImage: (assetUrl: string) => void;
}) {
  const { t } = useTranslation();
  // 严格过滤，只允许渲染本地 /api/assets/... 图片
  const localMedia = media.filter((item) => isLocalAssetUrl(item.url));
  const videoPoster = localMedia.find(
    (item) => item.type === "video" || item.type === "animated_gif",
  );
  const imageItems = localVideoUrl
    ? localMedia.filter((item) => item.type === "photo")
    : localMedia;

  if (!localVideoUrl && imageItems.length === 0) {
    return null;
  }

  const gridClass =
    imageItems.length === 1
      ? "grid-cols-1"
      : imageItems.length === 2
        ? "grid-cols-1 sm:grid-cols-2"
        : "grid-cols-2";

  return (
    <div className="space-y-3">
      {localVideoUrl && (
        <div className="overflow-hidden rounded-xl border bg-black">
          {/* eslint-disable-next-line jsx-a11y/media-has-caption -- 本地抓取视频暂不包含字幕轨 */}
          <video
            controls
            playsInline
            poster={
              videoPoster && isLocalAssetUrl(videoPoster.url)
                ? videoPoster.url
                : undefined
            }
            className="mx-auto max-h-[540px] w-full"
          >
            <source src={localVideoUrl} />
          </video>
        </div>
      )}

      {imageItems.length > 0 && (
        <div className={cn("grid gap-2", gridClass)}>
          {imageItems.map((item, idx) => {
            const isVideoLike =
              item.type === "video" || item.type === "animated_gif";
            const isOddFirstOfThree = imageItems.length === 3 && idx === 0;
            return (
              <button
                key={`${item.url}-${idx}`}
                type="button"
                aria-label={
                  item.alt ||
                  t("preview.x.open_local_image", { index: idx + 1 })
                }
                onClick={() => onOpenImage(item.url)}
                className={cn(
                  "group relative block w-full overflow-hidden rounded-xl border bg-muted/40 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                  isOddFirstOfThree && "col-span-2",
                )}
              >
                {/* oxlint-disable-next-line nextjs/no-img-element -- 强制使用本地 /api/assets URL，由点击打开本地灯箱 */}
                <img
                  src={item.url}
                  alt={item.alt || ""}
                  loading="lazy"
                  className={cn(
                    "w-full transition-transform duration-200 group-hover:scale-[1.01]",
                    imageItems.length === 1
                      ? "max-h-[560px] object-contain"
                      : "aspect-[4/3] object-cover",
                  )}
                />
                {isVideoLike && (
                  <span className="pointer-events-none absolute left-2.5 top-2.5 inline-flex items-center gap-1 rounded-md bg-black/70 px-2 py-0.5 text-xs font-medium text-white">
                    <Play className="size-3 fill-current" />
                    {item.type === "animated_gif"
                      ? t("preview.x.gif_poster_badge")
                      : t("preview.x.video_poster_badge")}
                  </span>
                )}
                <span
                  aria-hidden
                  className="pointer-events-none absolute bottom-2.5 right-2.5 inline-flex size-8 items-center justify-center rounded-full bg-black/60 text-white opacity-0 transition-opacity group-hover:opacity-100 group-focus-visible:opacity-100"
                >
                  <ZoomIn className="size-4" />
                </span>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}

function QuotedXPostCard({
  quoted,
  onOpenImage,
}: {
  quoted: XPostQuotedData;
  onOpenImage: (assetUrl: string) => void;
}) {
  const { t, i18n } = useTranslation();
  const formattedDate = useMemo(() => {
    if (!quoted.publishedAt) {
      return null;
    }
    const parsed = new Date(quoted.publishedAt);
    return Number.isNaN(parsed.getTime())
      ? null
      : formatLocalDate(parsed, "PPp", i18n.language);
  }, [quoted.publishedAt, i18n.language]);

  return (
    <div className="space-y-3 rounded-xl border bg-muted/30 p-4">
      <div className="flex items-center gap-2.5">
        <LocalAuthorAvatar
          avatarUrl={quoted.avatarUrl}
          name={quoted.authorName}
          handle={quoted.authorHandle}
          size="sm"
        />
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-x-1.5 text-sm">
            {quoted.authorName && (
              <span className="truncate font-semibold text-foreground">
                {quoted.authorName}
              </span>
            )}
            {quoted.authorHandle && (
              <span className="truncate text-muted-foreground">
                @{quoted.authorHandle}
              </span>
            )}
          </div>
          {formattedDate && (
            <time
              dateTime={quoted.publishedAt}
              className="block text-xs text-muted-foreground"
            >
              {formattedDate}
            </time>
          )}
        </div>
      </div>

      <XPostTextBody
        text={quoted.text}
        paragraphs={quoted.paragraphs}
        compact
      />
      <LocalMediaGrid media={quoted.media} onOpenImage={onOpenImage} />

      {quoted.originalUrl && isAllowedBookmarkUrl(quoted.originalUrl) && (
        <div className="flex justify-end pt-1">
          <a
            href={quoted.originalUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1 text-xs text-muted-foreground underline-offset-4 hover:text-foreground hover:underline"
          >
            <ExternalLink className="size-3.5" />
            {t("preview.x.open_quoted_post")}
          </a>
        </div>
      )}
    </div>
  );
}

function LocalImageLightbox({
  images,
  activeIndex,
  onClose,
  onSelectIndex,
}: {
  images: LocalPreviewImage[];
  activeIndex: number | null;
  onClose: () => void;
  onSelectIndex: (index: number) => void;
}) {
  const { t } = useTranslation();
  const isOpen =
    activeIndex !== null && activeIndex >= 0 && activeIndex < images.length;
  const currentImage = isOpen ? images[activeIndex] : null;
  const hasMultiple = images.length > 1;

  const goPrevious = useCallback(() => {
    if (!hasMultiple || activeIndex === null) {
      return;
    }
    onSelectIndex((activeIndex - 1 + images.length) % images.length);
  }, [activeIndex, hasMultiple, images.length, onSelectIndex]);

  const goNext = useCallback(() => {
    if (!hasMultiple || activeIndex === null) {
      return;
    }
    onSelectIndex((activeIndex + 1) % images.length);
  }, [activeIndex, hasMultiple, images.length, onSelectIndex]);

  useEffect(() => {
    if (!isOpen || !hasMultiple) {
      return;
    }
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "ArrowLeft") {
        event.preventDefault();
        goPrevious();
      } else if (event.key === "ArrowRight") {
        event.preventDefault();
        goNext();
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [isOpen, hasMultiple, goPrevious, goNext]);

  return (
    <Dialog
      open={isOpen}
      onOpenChange={(open) => {
        if (!open) {
          onClose();
        }
      }}
    >
      <DialogContent size="lg" className="max-w-4xl gap-3 bg-card p-4 sm:p-6">
        <DialogHeader className="pr-8">
          <DialogTitle className="text-sm font-medium">
            {t("preview.x.image_preview_title")}
            {hasMultiple && activeIndex !== null
              ? ` (${activeIndex + 1} / ${images.length})`
              : ""}
          </DialogTitle>
          <DialogDescription className="sr-only">
            {t("preview.x.image_preview_description", {
              current: (activeIndex ?? 0) + 1,
              total: images.length,
            })}
          </DialogDescription>
        </DialogHeader>

        {currentImage && isLocalAssetUrl(currentImage.url) && (
          <div className="space-y-3">
            <div className="relative flex items-center justify-center overflow-hidden rounded-lg border bg-muted/30 p-2">
              {hasMultiple && (
                <Button
                  type="button"
                  variant="secondary"
                  size="icon"
                  aria-label={t("preview.x.previous_image")}
                  onClick={goPrevious}
                  className="absolute left-2 top-1/2 z-10 -translate-y-1/2 rounded-full opacity-90 shadow"
                >
                  <ChevronLeft className="size-4" />
                </Button>
              )}

              {/* oxlint-disable-next-line nextjs/no-img-element -- 仅展示本地资产预览 */}
              <img
                src={currentImage.url}
                alt={currentImage.alt || t("preview.x.image_preview_title")}
                className="max-h-[72dvh] max-w-full rounded object-contain"
              />

              {hasMultiple && (
                <Button
                  type="button"
                  variant="secondary"
                  size="icon"
                  aria-label={t("preview.x.next_image")}
                  onClick={goNext}
                  className="absolute right-2 top-1/2 z-10 -translate-y-1/2 rounded-full opacity-90 shadow"
                >
                  <ChevronRight className="size-4" />
                </Button>
              )}
            </div>

            {currentImage.alt && (
              <p className="text-sm text-muted-foreground">
                {currentImage.alt}
              </p>
            )}

            <div className="flex justify-end">
              <Button asChild variant="outline" size="sm">
                <a
                  href={currentImage.url}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  <Download className="size-4" />
                  {t("preview.x.open_asset_in_new_tab")}
                </a>
              </Button>
            </div>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}

function XRendererComponent({ bookmark }: { bookmark: ZBookmark }) {
  const { t, i18n } = useTranslation();
  const api = useTRPC();
  const [lightboxIndex, setLightboxIndex] = useState<number | null>(null);
  const [showLiveEmbed, setShowLiveEmbed] = useState(false);

  const linkContent =
    bookmark.content.type === BookmarkTypes.LINK ? bookmark.content : null;
  const linkUrl = linkContent ? linkContent.url : "";
  const tweetId = linkContent ? extractXStatusId(linkUrl) : null;
  const inlineHtmlContent = linkContent ? linkContent.htmlContent : null;

  const { data: fetchedHtmlContent, isPending: isLoadingContent } = useQuery(
    api.bookmarks.getBookmark.queryOptions(
      {
        bookmarkId: bookmark.id,
        includeContent: true,
      },
      {
        enabled: !!linkContent && !!tweetId && inlineHtmlContent == null,
        retry: retryBookmarkQuery,
        select: (data) =>
          data.content.type === BookmarkTypes.LINK
            ? data.content.htmlContent
            : null,
      },
    ),
  );

  const resolvedHtmlContent = inlineHtmlContent ?? fetchedHtmlContent ?? null;

  const localPost = useMemo(
    () => buildLocalFallbackXPost(bookmark, resolvedHtmlContent),
    [bookmark, resolvedHtmlContent],
  );

  const localVideoUrl = linkContent?.videoAssetId
    ? getAssetUrl(linkContent.videoAssetId)
    : undefined;

  // 收集当前帖子（含引用推文）内所有可打开本地灯箱预览的图片列表
  const previewImages = useMemo<LocalPreviewImage[]>(() => {
    if (!localPost) {
      return [];
    }
    const items: LocalPreviewImage[] = [];
    const seen = new Set<string>();
    const appendMedia = (mediaList: XPostMediaItem[], hasVideo: boolean) => {
      for (const item of mediaList) {
        if (!isLocalAssetUrl(item.url)) {
          continue;
        }
        if (hasVideo && item.type !== "photo") {
          continue;
        }
        if (seen.has(item.url)) {
          continue;
        }
        seen.add(item.url);
        items.push({ url: item.url, alt: item.alt });
      }
    };
    appendMedia(localPost.media, Boolean(localVideoUrl));
    if (localPost.quotedPost) {
      appendMedia(localPost.quotedPost.media, false);
    }
    return items;
  }, [localPost, localVideoUrl]);

  const handleOpenImage = useCallback(
    (assetUrl: string) => {
      if (!isLocalAssetUrl(assetUrl)) {
        return;
      }
      const index = previewImages.findIndex((item) => item.url === assetUrl);
      if (index >= 0) {
        setLightboxIndex(index);
      }
    },
    [previewImages],
  );

  const publishedAt = localPost?.publishedAt;
  const formattedPublishedAt = useMemo(() => {
    if (!publishedAt) {
      return null;
    }
    const parsed = new Date(publishedAt);
    return Number.isNaN(parsed.getTime())
      ? null
      : formatLocalDate(parsed, "PPp", i18n.language);
  }, [publishedAt, i18n.language]);

  if (!linkContent || !tweetId) {
    return null;
  }

  // 等待本地内容查询结果，避免先闪烁或错误回退到远端嵌入
  if (inlineHtmlContent == null && isLoadingContent && !localPost) {
    return <FullPageSpinner />;
  }

  const originalUrl = localPost?.originalUrl || linkUrl;
  const safeOriginalUrl = isAllowedBookmarkUrl(originalUrl)
    ? originalUrl
    : null;

  if (!localPost) {
    return (
      <div className="relative h-full w-full overflow-auto">
        <div className="mx-auto flex w-full max-w-2xl flex-col gap-4 px-4 py-8 sm:px-6">
          <div className="space-y-4 rounded-2xl border bg-card p-6 text-center shadow-sm">
            <div className="mx-auto flex size-12 items-center justify-center rounded-full bg-muted text-muted-foreground">
              <MessageSquare className="size-6" />
            </div>
            <div className="space-y-1.5">
              <h3 className="text-base font-semibold text-foreground">
                {t("preview.x.no_local_content_title")}
              </h3>
              <p className="text-sm leading-relaxed text-muted-foreground">
                {t("preview.x.no_local_content_description")}
              </p>
            </div>
            <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
              {safeOriginalUrl && (
                <Button asChild size="sm">
                  <a
                    href={safeOriginalUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                  >
                    <ExternalLink className="size-4" />
                    {t("preview.x.open_original_post")}
                  </a>
                </Button>
              )}
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setShowLiveEmbed((prev) => !prev)}
              >
                {showLiveEmbed
                  ? t("preview.x.back_to_local_notice")
                  : t("preview.x.load_live_embed")}
              </Button>
            </div>
          </div>

          {showLiveEmbed && (
            <div className="flex justify-center">
              <Tweet id={tweetId} />
            </div>
          )}
        </div>
      </div>
    );
  }

  return (
    <div className="relative h-full w-full overflow-auto">
      <div className="mx-auto w-full max-w-2xl px-4 py-6 sm:px-6 sm:py-8">
        <article className="space-y-4 rounded-2xl border bg-card p-5 shadow-sm sm:p-6">
          <header className="flex items-start justify-between gap-3">
            <div className="flex min-w-0 items-center gap-3">
              <LocalAuthorAvatar
                avatarUrl={localPost.avatarUrl}
                name={localPost.authorName}
                handle={localPost.authorHandle}
              />
              <div className="min-w-0">
                <p className="truncate font-semibold leading-tight text-foreground">
                  {localPost.authorName ||
                    (localPost.authorHandle
                      ? `@${localPost.authorHandle}`
                      : "X")}
                </p>
                {localPost.authorHandle && (
                  <p className="truncate text-sm text-muted-foreground">
                    @{localPost.authorHandle}
                  </p>
                )}
              </div>
            </div>

            <Badge
              variant="secondary"
              className="shrink-0 gap-1 font-normal text-muted-foreground"
            >
              <HardDrive className="size-3" />
              {t("preview.x.saved_locally")}
            </Badge>
          </header>

          <XPostTextBody
            text={localPost.text}
            paragraphs={localPost.paragraphs}
          />

          <LocalMediaGrid
            media={localPost.media}
            localVideoUrl={localVideoUrl}
            onOpenImage={handleOpenImage}
          />

          {localPost.quotedPost && (
            <QuotedXPostCard
              quoted={localPost.quotedPost}
              onOpenImage={handleOpenImage}
            />
          )}

          <footer className="flex flex-wrap items-center justify-between gap-3 border-t pt-3 text-xs text-muted-foreground">
            <div>
              {formattedPublishedAt && (
                <time dateTime={localPost.publishedAt}>
                  {formattedPublishedAt}
                </time>
              )}
            </div>

            {safeOriginalUrl && (
              <Button
                asChild
                variant="outline"
                size="sm"
                className="h-8 gap-1.5 text-xs"
              >
                <a
                  href={safeOriginalUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  <ExternalLink className="size-3.5" />
                  {t("preview.x.open_original_post")}
                </a>
              </Button>
            )}
          </footer>
        </article>
      </div>

      <LocalImageLightbox
        images={previewImages}
        activeIndex={lightboxIndex}
        onClose={() => setLightboxIndex(null)}
        onSelectIndex={setLightboxIndex}
      />
    </div>
  );
}

export const xRenderer: ContentRenderer = {
  id: "x",
  name: "X (Twitter)",
  icon: MessageSquare,
  canRender: canRenderX,
  component: XRendererComponent,
  priority: 10,
};
