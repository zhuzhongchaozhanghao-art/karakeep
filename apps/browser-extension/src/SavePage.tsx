import { useEffect, useState } from "react";
import { useMutation } from "@tanstack/react-query";
import { BookmarkPlus, Link2 } from "lucide-react";
import { Navigate } from "react-router-dom";

import {
  BookmarkTypes,
  ZNewBookmarkRequest,
  zNewBookmarkRequestSchema,
} from "@karakeep/shared/types/bookmarks";

import { NEW_BOOKMARK_REQUEST_KEY_NAME } from "./background/protocol";
import { ErrorCallout } from "./components/ErrorCallout";
import { StatusMessage } from "./components/StatusMessage";
import { Switch } from "./components/ui/switch";
import { cn } from "./utils/css";
import { useExtT } from "./utils/i18n";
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
  const [isCapturing, setIsCapturing] = useState(false);
  const [pendingBookmark, setPendingBookmark] =
    useState<ZNewBookmarkRequest | null>(null);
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
    async function getNewBookmarkRequestFromBackgroundScriptIfAny(): Promise<ZNewBookmarkRequest | null> {
      const { [NEW_BOOKMARK_REQUEST_KEY_NAME]: req } =
        await chrome.storage.session.get(NEW_BOOKMARK_REQUEST_KEY_NAME);
      if (!req) {
        return null;
      }
      await chrome.storage.session.remove(NEW_BOOKMARK_REQUEST_KEY_NAME);
      const parsed = zNewBookmarkRequestSchema.safeParse(req);
      return parsed.success ? parsed.data : null;
    }

    async function loadBookmarkRequest() {
      try {
        const [currentTab] = await chrome.tabs.query({
          active: true,
          lastFocusedWindow: true,
        });
        setCurrentTabId(currentTab?.id);
        setCurrentTabUrl(currentTab?.url);

        let newBookmarkRequest =
          await getNewBookmarkRequestFromBackgroundScriptIfAny();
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
    bookmark: ZNewBookmarkRequest,
    captureSnapshot: boolean,
  ) => {
    let finalBookmark = bookmark;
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
    error,
  ]);

  const handleManualSave = () => {
    if (pendingBookmark) {
      saveBookmark(pendingBookmark, singleFileOn);
    }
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

  if (error) {
    return <ErrorCallout title={t("could_not_save")}>{error}</ErrorCallout>;
  }

  const pendingLabel =
    pendingBookmark?.type === BookmarkTypes.LINK
      ? pendingBookmark.url
      : pendingBookmark?.type === BookmarkTypes.TEXT
        ? pendingBookmark.text
        : pendingBookmark?.fileName;

  if (isCapturing) {
    return <StatusMessage label={t("capturing_page")} detail={pendingLabel} />;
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
      if (!settings.autoSave && pendingBookmark && hasCheckedRequest) {
        const canCaptureSingleFile =
          pendingBookmark.type === BookmarkTypes.LINK &&
          currentTabUrl !== undefined &&
          pendingBookmark.url === currentTabUrl;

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
                    pendingBookmark.type === BookmarkTypes.ASSET
                      ? "bg-[var(--kk-s3)] font-medium text-[var(--kk-text-1)]"
                      : "text-[var(--kk-text-3)]",
                  )}
                >
                  {t("source_asset")}
                </span>
              </div>
            </div>

            {pendingBookmark.type === BookmarkTypes.LINK && (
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
                  onChange={(e) =>
                    setPendingBookmark((prev) =>
                      prev ? { ...prev, title: e.target.value } : prev,
                    )
                  }
                  placeholder={t("untitled")}
                  className="w-full rounded-[6px] border border-[var(--kk-border-sub)] bg-[var(--kk-s0)] px-2.5 py-1.5 text-xs text-[var(--kk-text-1)] outline-none focus:border-[var(--kk-border-strong)]"
                />
                <p className="flex items-center gap-1.5 font-mono text-[10.5px] text-[var(--kk-text-3)]">
                  <Link2 className="size-3 shrink-0" />
                  <span className="truncate">{pendingBookmark.url}</span>
                </p>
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

            {pendingBookmark.type === BookmarkTypes.ASSET && (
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
                  onChange={(e) =>
                    setPendingBookmark((prev) =>
                      prev ? { ...prev, title: e.target.value } : prev,
                    )
                  }
                  placeholder={pendingBookmark.fileName ?? t("source_asset")}
                  className="w-full rounded-[6px] border border-[var(--kk-border-sub)] bg-[var(--kk-s0)] px-2.5 py-1.5 text-xs text-[var(--kk-text-1)] outline-none focus:border-[var(--kk-border-strong)]"
                />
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

            <button
              type="submit"
              className="inline-flex h-[34px] w-full items-center justify-center gap-1.5 rounded-[6px] border border-white/15 bg-[var(--kk-accent)] text-[12.5px] font-medium text-white transition-colors hover:bg-[#6b76de]"
            >
              <BookmarkPlus className="size-3.5" />
              <span>{t("save_to_karakeep_btn")}</span>
            </button>
          </form>
        );
      }
      return (
        <StatusMessage label={t("saving_to_karakeep")} detail={pendingLabel} />
      );
    }
  }
}
