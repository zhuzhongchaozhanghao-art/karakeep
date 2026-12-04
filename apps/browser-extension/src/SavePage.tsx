import { useEffect, useState } from "react";
import { useMutation } from "@tanstack/react-query";
import { BookmarkPlus, Link2, Scan } from "lucide-react";
import { Navigate } from "react-router-dom";

import { IMAGE_ASSET_TYPES } from "@karakeep/shared/assetdb";
import {
  BookmarkTypes,
  MAX_BOOKMARK_TITLE_LENGTH,
  ZNewBookmarkRequest,
} from "@karakeep/shared/types/bookmarks";

import {
  NEW_BOOKMARK_REQUEST_KEY_NAME,
  PendingBookmark,
  SavedBookmarkHandoff,
  zPendingBookmarkSchema,
  zSavedBookmarkHandoffSchema,
} from "./background/protocol";
import { ErrorCallout } from "./components/ErrorCallout";
import { StatusMessage } from "./components/StatusMessage";
import { Switch } from "./components/ui/switch";
import { uploadAsset } from "./utils/assetUpload";
import { cn } from "./utils/css";
import { startElementClipOnTab } from "./utils/elementClipLauncher";
import { isValidSavedBookmarkHandoff } from "./utils/elementClipPopup";
import { MessageKey, useExtT } from "./utils/i18n";
import { getImageFileName, readImage } from "./utils/imageCapture";
import { hasHostPermission, requestHostPermission } from "./utils/permissions";
import usePluginSettings from "./utils/settings";
import {
  capturePageWithSingleFile,
  uploadSingleFileAsset,
} from "./utils/singlefile";
import { useTRPC } from "./utils/trpc";
import { MessageType } from "./utils/type";
import { isHttpUrl } from "./utils/url";

export default function SavePage() {
  const api = useTRPC();
  const { t } = useExtT();
  const {
    settings,
    setSettings,
    isLoaded: isSettingsLoaded,
  } = usePluginSettings();
  const [error, setError] = useState<string | undefined>(undefined);
  const [imageError, setImageError] = useState<MessageKey>();
  const [imagePreviewFailed, setImagePreviewFailed] = useState(false);
  const [clipLaunchError, setClipLaunchError] = useState<string | undefined>(
    undefined,
  );
  const [isCapturing, setIsCapturing] = useState(false);
  const [savedBookmarkRedirectId, setSavedBookmarkRedirectId] = useState<
    string | null
  >(null);
  const [pendingBookmark, setPendingBookmark] =
    useState<PendingBookmark | null>(null);
  const [hasCheckedRequest, setHasCheckedRequest] = useState(false);
  const [currentTabId, setCurrentTabId] = useState<number | undefined>(
    undefined,
  );
  const [currentTabUrl, setCurrentTabUrl] = useState<string | undefined>(
    undefined,
  );
  const [singleFileOn, setSingleFileOn] = useState(false);

  useEffect(() => {
    if (!isSettingsLoaded) return;
    let cancelled = false;
    hasHostPermission().then((granted) => {
      if (!cancelled) {
        setSingleFileOn(settings.useSingleFile && granted);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [isSettingsLoaded, settings.useSingleFile]);

  const {
    data,
    mutate: createBookmark,
    status,
  } = useMutation(
    api.bookmarks.createBookmark.mutationOptions({
      onError: (e) => {
        setError(e.message);
      },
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
      },
    }),
  );

  useEffect(() => {
    async function consumeSessionRequestFromBackground(): Promise<
      | { kind: "saved-bookmark"; handoff: SavedBookmarkHandoff }
      | { kind: "pending"; bookmark: PendingBookmark }
      | null
    > {
      const { [NEW_BOOKMARK_REQUEST_KEY_NAME]: req } =
        await chrome.storage.session.get(NEW_BOOKMARK_REQUEST_KEY_NAME);
      if (!req) {
        return null;
      }
      await chrome.storage.session.remove(NEW_BOOKMARK_REQUEST_KEY_NAME);

      const savedHandoff = zSavedBookmarkHandoffSchema.safeParse(req);
      if (savedHandoff.success) {
        return {
          kind: "saved-bookmark",
          handoff: savedHandoff.data,
        };
      }

      const parsed = zPendingBookmarkSchema.safeParse(req);
      return parsed.success ? { kind: "pending", bookmark: parsed.data } : null;
    }

    async function loadBookmarkRequest() {
      try {
        const [currentTab] = await chrome.tabs.query({
          active: true,
          lastFocusedWindow: true,
        });
        setCurrentTabId(currentTab?.id);
        setCurrentTabUrl(currentTab?.url);

        const staged = await consumeSessionRequestFromBackground();
        if (
          staged?.kind === "saved-bookmark" &&
          isValidSavedBookmarkHandoff(staged.handoff, currentTab?.id)
        ) {
          setSavedBookmarkRedirectId(staged.handoff.bookmarkId);
          setHasCheckedRequest(true);
          return;
        }

        let newBookmarkRequest: PendingBookmark | null =
          staged?.kind === "pending" ? staged.bookmark : null;
        if (!newBookmarkRequest) {
          if (!currentTab?.url) {
            setError(t("no_link_to_save"));
            setHasCheckedRequest(true);
            return;
          }

          if (!isHttpUrl(currentTab.url)) {
            setError(t("only_http_supported"));
            setHasCheckedRequest(true);
            return;
          }

          newBookmarkRequest = {
            type: BookmarkTypes.LINK,
            title: currentTab.title,
            url: currentTab.url,
            source: "extension",
          };
        }

        if (newBookmarkRequest.type === "image") {
          if (!newBookmarkRequest.url) {
            setError(t("only_http_supported"));
            setHasCheckedRequest(true);
            return;
          }
          newBookmarkRequest.title ||= getImageFileName(
            newBookmarkRequest.url,
          ).slice(0, MAX_BOOKMARK_TITLE_LENGTH);
        }

        setPendingBookmark(newBookmarkRequest);
        setHasCheckedRequest(true);
      } catch (e) {
        setError(e instanceof Error ? e.message : t("something_went_wrong"));
        setHasCheckedRequest(true);
      }
    }

    if (!isSettingsLoaded) return;
    loadBookmarkRequest();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isSettingsLoaded]);

  const saveBookmark = async (
    bookmark: PendingBookmark,
    captureSnapshot: boolean,
  ) => {
    let finalBookmark: ZNewBookmarkRequest;
    if (bookmark.type === "image") {
      setImageError(undefined);
      setIsCapturing(true);
      let failure: MessageKey = "image_read_failed";
      try {
        const file = await readImage(bookmark);
        failure = "image_upload_failed";
        const uploaded = await uploadAsset(file);
        if (
          !uploaded.contentType ||
          !IMAGE_ASSET_TYPES.has(uploaded.contentType)
        ) {
          throw new Error("Unsupported uploaded image type");
        }
        finalBookmark = {
          type: BookmarkTypes.ASSET,
          assetId: uploaded.assetId,
          assetType: "image",
          fileName: uploaded.fileName ?? file.name,
          sourceUrl: bookmark.sourceUrl,
          title: bookmark.title,
          note: bookmark.note,
        };
      } catch (e) {
        console.warn("Image capture failed:", e);
        setImageError(failure);
        return;
      } finally {
        setIsCapturing(false);
      }
    } else {
      finalBookmark = bookmark;
    }

    if (
      captureSnapshot &&
      currentTabId !== undefined &&
      bookmark.type === BookmarkTypes.LINK &&
      !bookmark.precrawledArchiveId &&
      currentTabUrl !== undefined &&
      bookmark.url === currentTabUrl &&
      (await hasHostPermission())
    ) {
      try {
        setIsCapturing(true);
        const html = await capturePageWithSingleFile(currentTabId, {
          includeImages: settings.singleFileIncludeImages,
        });
        const precrawledArchiveId = await uploadSingleFileAsset(
          html,
          bookmark.title ?? undefined,
        );
        finalBookmark = { ...bookmark, precrawledArchiveId };
      } catch (e) {
        console.warn("Client-side crawl failed, saving without archive:", e);
      } finally {
        setIsCapturing(false);
      }
    }
    createBookmark({
      ...finalBookmark,
      source: finalBookmark.source || "extension",
    });
  };

  useEffect(() => {
    if (
      hasCheckedRequest &&
      pendingBookmark &&
      settings.autoSave &&
      status === "idle" &&
      !isCapturing &&
      !imageError &&
      !error
    ) {
      saveBookmark(pendingBookmark, settings.useSingleFile);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    hasCheckedRequest,
    pendingBookmark,
    settings.autoSave,
    status,
    isCapturing,
    imageError,
    error,
  ]);

  const handleManualSave = () => {
    if (pendingBookmark && !isCapturing) {
      saveBookmark(pendingBookmark, singleFileOn);
    }
  };

  const handleStartElementClip = async () => {
    setClipLaunchError(undefined);
    try {
      await startElementClipOnTab({ id: currentTabId, url: currentTabUrl });
      window.close();
    } catch (e) {
      setClipLaunchError(
        e instanceof Error ? e.message : t("clip_element_start_failed"),
      );
    }
  };

  const saveImageLink = () => {
    if (pendingBookmark?.type !== "image" || !imageError || isCapturing) return;
    const { url, title, note, sourceUrl } = pendingBookmark;
    saveBookmark(
      {
        type: BookmarkTypes.LINK,
        url,
        title,
        note: sourceUrl
          ? [note, `${t("image_source_page")}: ${sourceUrl}`]
              .filter(Boolean)
              .join("\n\n")
          : note,
      },
      false,
    );
  };

  const handleToggleSingleFile = async (checked: boolean) => {
    if (checked) {
      const granted = await requestHostPermission();
      if (!granted) return;
      setSingleFileOn(true);
      await setSettings((s) => ({ ...s, useSingleFile: true }));
    } else {
      setSingleFileOn(false);
    }
  };

  if (savedBookmarkRedirectId) {
    return <Navigate to={`/bookmark/${savedBookmarkRedirectId}`} replace />;
  }

  if (error) {
    return <ErrorCallout title={t("could_not_save")}>{error}</ErrorCallout>;
  }

  const pendingLabel =
    pendingBookmark?.type === BookmarkTypes.LINK ||
    pendingBookmark?.type === "image"
      ? pendingBookmark.url
      : pendingBookmark?.type === BookmarkTypes.TEXT
        ? pendingBookmark.text
        : pendingBookmark?.fileName;

  if (isCapturing) {
    return (
      <StatusMessage
        label={t(
          pendingBookmark?.type === "image"
            ? "saving_to_karakeep"
            : "capturing_page",
        )}
        detail={pendingLabel}
      />
    );
  }

  switch (status) {
    case "error": {
      return <ErrorCallout title={t("could_not_save")}>{error}</ErrorCallout>;
    }
    case "success": {
      return <Navigate to={`/bookmark/${data.id}`} />;
    }
    case "pending": {
      return (
        <StatusMessage label={t("saving_to_karakeep")} detail={pendingLabel} />
      );
    }
    case "idle": {
      if (
        (!settings.autoSave || imageError) &&
        pendingBookmark &&
        hasCheckedRequest
      ) {
        const canCaptureSingleFile =
          pendingBookmark.type === BookmarkTypes.LINK &&
          currentTabUrl !== undefined &&
          pendingBookmark.url === currentTabUrl;
        const canLaunchElementClip =
          currentTabId !== undefined &&
          currentTabUrl !== undefined &&
          isHttpUrl(currentTabUrl);

        return (
          <form
            className="flex flex-col gap-3"
            onSubmit={(e) => {
              e.preventDefault();
              handleManualSave();
            }}
          >
            {/* Source indicator strip */}
            <div className="flex flex-col gap-1.5">
              <div className="flex items-center justify-between text-[11px] font-semibold text-[var(--kk-text-3)]">
                <span>{t("capture_source")}</span>
                <span className="text-[10.5px] font-normal">
                  {t("manual_confirm_mode")}
                </span>
              </div>
              <div className="grid grid-cols-3 gap-0.5 rounded-[6px] border border-[var(--kk-border-sub)] bg-[var(--kk-s0)] p-0.5 text-[11px]">
                <span
                  className={cn(
                    "flex h-6 items-center justify-center rounded-[4px]",
                    pendingBookmark.type === BookmarkTypes.LINK
                      ? "bg-[var(--kk-s3)] font-medium text-[var(--kk-text-1)]"
                      : "text-[var(--kk-text-3)]",
                  )}
                >
                  {t("source_tab")}
                </span>
                <span
                  className={cn(
                    "flex h-6 items-center justify-center rounded-[4px]",
                    pendingBookmark.type === BookmarkTypes.TEXT
                      ? "bg-[var(--kk-s3)] font-medium text-[var(--kk-text-1)]"
                      : "text-[var(--kk-text-3)]",
                  )}
                >
                  {t("source_text")}
                </span>
                <span
                  className={cn(
                    "flex h-6 items-center justify-center rounded-[4px]",
                    pendingBookmark.type === BookmarkTypes.ASSET ||
                      pendingBookmark.type === "image"
                      ? "bg-[var(--kk-s3)] font-medium text-[var(--kk-text-1)]"
                      : "text-[var(--kk-text-3)]",
                  )}
                >
                  {t("source_asset")}
                </span>
              </div>
            </div>

            {canLaunchElementClip && pendingBookmark.type === BookmarkTypes.LINK && (
              <button
                type="button"
                onClick={handleStartElementClip}
                className="flex w-full items-center justify-between gap-2.5 rounded-[7px] border border-[var(--kk-accent-border)] bg-[var(--kk-accent-soft)] px-2.5 py-2 text-left transition-colors hover:bg-[var(--kk-accent)]/25"
              >
                <div className="min-w-0">
                  <p className="flex items-center gap-1.5 text-xs font-medium text-[var(--kk-text-1)]">
                    <Scan className="size-3.5 shrink-0 text-[#a5b4fc]" />
                    <span>{t("clip_element_btn")}</span>
                  </p>
                  <p className="mt-0.5 text-[10.5px] leading-snug text-[var(--kk-text-2)]">
                    {t("clip_element_desc")}
                  </p>
                </div>
                <span className="shrink-0 rounded-[4px] border border-[var(--kk-accent-border)] bg-[var(--kk-s0)]/80 px-1.5 py-0.5 text-[10.5px] font-medium text-[#c7d2fe]">
                  {t("clip_element")}
                </span>
              </button>
            )}

            {clipLaunchError && (
              <ErrorCallout title={t("clip_element_start_failed")}>
                {clipLaunchError}
              </ErrorCallout>
            )}

            {pendingBookmark.type !== BookmarkTypes.TEXT && (
              <div className="flex flex-col gap-1.5">
                <label
                  htmlFor="bookmark-title"
                  className="text-[11px] font-semibold text-[var(--kk-text-3)]"
                >
                  {t("section_title")}
                </label>
                <input
                  id="bookmark-title"
                  value={pendingBookmark.title ?? ""}
                  maxLength={MAX_BOOKMARK_TITLE_LENGTH}
                  onChange={(e) =>
                    setPendingBookmark((prev) =>
                      prev ? { ...prev, title: e.target.value } : prev,
                    )
                  }
                  placeholder={
                    pendingBookmark.type === BookmarkTypes.ASSET
                      ? (pendingBookmark.fileName ?? t("source_asset"))
                      : t("untitled")
                  }
                  className="w-full rounded-[6px] border border-[var(--kk-border-sub)] bg-[var(--kk-s0)] px-2.5 py-1.5 text-xs text-[var(--kk-text-1)] outline-none focus:border-[var(--kk-border-strong)]"
                />
                {pendingBookmark.type === BookmarkTypes.LINK && (
                  <p className="flex items-center gap-1.5 font-mono text-[10.5px] text-[var(--kk-text-3)]">
                    <Link2 className="size-3 shrink-0" />
                    <span className="truncate">{pendingBookmark.url}</span>
                  </p>
                )}
              </div>
            )}

            {pendingBookmark.type === BookmarkTypes.TEXT && (
              <div className="flex flex-col gap-1.5">
                <span className="text-[11px] font-semibold text-[var(--kk-text-3)]">
                  {t("source_text")}
                </span>
                <p className="line-clamp-4 whitespace-pre-wrap rounded-[6px] border border-[var(--kk-border-sub)] bg-[var(--kk-s0)] px-2.5 py-2 text-xs text-[var(--kk-text-2)]">
                  {pendingBookmark.text}
                </p>
              </div>
            )}

            {pendingBookmark.type === "image" && (
              <div className="flex flex-col gap-1.5">
                {imagePreviewFailed ? (
                  <p className="text-xs text-[var(--kk-text-2)]">
                    {t("image_preview_unavailable")}
                  </p>
                ) : (
                  <img
                    src={pendingBookmark.url}
                    alt={t("image_preview")}
                    referrerPolicy="no-referrer"
                    onError={() => setImagePreviewFailed(true)}
                    className="max-h-40 w-full rounded-[6px] border border-[var(--kk-border-sub)] bg-[var(--kk-s0)] object-contain"
                  />
                )}
                {pendingBookmark.sourceUrl && (
                  <a
                    href={pendingBookmark.sourceUrl}
                    title={pendingBookmark.sourceUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="flex items-center gap-1.5 text-xs text-[var(--kk-text-2)] underline"
                  >
                    <Link2 className="size-3 shrink-0" />
                    <span className="truncate">
                      {t("image_source_page")} · {pendingBookmark.sourceUrl}
                    </span>
                  </a>
                )}
              </div>
            )}

            <div className="flex flex-col gap-1.5">
              <div className="flex items-center justify-between text-[11px] font-semibold text-[var(--kk-text-3)]">
                <label htmlFor="bookmark-note">{t("section_note")}</label>
                <span className="text-[10.5px] font-normal">
                  {t("optional")}
                </span>
              </div>
              <textarea
                id="bookmark-note"
                value={pendingBookmark.note ?? ""}
                onChange={(e) =>
                  setPendingBookmark((prev) =>
                    prev ? { ...prev, note: e.target.value } : prev,
                  )
                }
                onKeyDown={(e) => {
                  if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
                    e.preventDefault();
                    handleManualSave();
                  }
                }}
                placeholder={t("manual_note_placeholder")}
                className="min-h-[60px] w-full resize-none rounded-[6px] border border-[var(--kk-border-sub)] bg-[var(--kk-s0)] px-2.5 py-2 text-xs leading-relaxed text-[var(--kk-text-1)] outline-none placeholder:text-[var(--kk-text-3)] focus:border-[var(--kk-border-strong)]"
              />
            </div>

            {canCaptureSingleFile && (
              <div className="overflow-hidden rounded-[7px] border border-[var(--kk-border-sub)] bg-[var(--kk-s0)]">
                <div className="flex items-center justify-between gap-3 px-2.5 py-2">
                  <div className="min-w-0">
                    <p className="text-xs font-medium text-[var(--kk-text-1)]">
                      {t("singlefile_label")}
                    </p>
                    <p className="mt-0.5 text-[10.5px] leading-snug text-[var(--kk-text-3)]">
                      {t("singlefile_desc")}
                    </p>
                  </div>
                  <Switch
                    checked={singleFileOn}
                    onCheckedChange={handleToggleSingleFile}
                  />
                </div>
              </div>
            )}

            {imageError && <ErrorCallout>{t(imageError)}</ErrorCallout>}

            <div className="flex gap-2">
              <button
                type="submit"
                className="inline-flex h-[34px] flex-1 items-center justify-center gap-1.5 rounded-[6px] border border-white/15 bg-[var(--kk-accent)] text-[12.5px] font-medium text-white transition-colors hover:bg-[#6b76de]"
              >
                <BookmarkPlus className="size-3.5" />
                <span>{t("save_to_karakeep_btn")}</span>
              </button>
              {imageError && (
                <button
                  type="button"
                  onClick={saveImageLink}
                  className="shrink-0 rounded-[6px] border border-[var(--kk-border-sub)] px-2.5 py-1.5 text-xs text-[var(--kk-text-2)] hover:text-[var(--kk-text-1)]"
                >
                  {t("save_image_link_instead")}
                </button>
              )}
            </div>
          </form>
        );
      }
      return (
        <StatusMessage label={t("saving_to_karakeep")} detail={pendingLabel} />
      );
    }
  }
}
