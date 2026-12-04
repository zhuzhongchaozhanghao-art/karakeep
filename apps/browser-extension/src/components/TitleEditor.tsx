import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";

import type { ZBookmark } from "@karakeep/shared/types/bookmarks";
import {
  useAutoRefreshingBookmarkQuery,
  useUpdateBookmark,
} from "@karakeep/shared-react/hooks/bookmarks";
import { BookmarkTypes } from "@karakeep/shared/types/bookmarks";
import { isBookmarkStillCrawling } from "@karakeep/shared/utils/bookmarkUtils";

import { useExtT } from "../utils/i18n";
import { useTRPC } from "../utils/trpc";

function getFallbackTitle(bookmark: ZBookmark) {
  switch (bookmark.content.type) {
    case BookmarkTypes.LINK:
      return bookmark.content.title ?? null;
    case BookmarkTypes.ASSET:
      return bookmark.content.fileName ?? null;
    default:
      return null;
  }
}

export function TitleEditor({ bookmarkId }: { bookmarkId: string }) {
  const api = useTRPC();
  const queryClient = useQueryClient();
  const { t } = useExtT();
  const { data: bookmark } = useAutoRefreshingBookmarkQuery({ bookmarkId });
  const [draft, setDraft] = useState<string | null>(null);

  const { mutate, isPending, error } = useUpdateBookmark({
    onSuccess: () =>
      queryClient
        .invalidateQueries(
          api.bookmarks.getBookmark.queryFilter({ bookmarkId }),
        )
        .then(() => setDraft(null)),
  });

  if (!bookmark) {
    return null;
  }

  const newTitle = draft?.trim() || null;
  const hasChanges = draft !== null && newTitle !== (bookmark.title ?? null);

  const save = () => {
    if (hasChanges && !isPending) {
      mutate({ bookmarkId, title: newTitle });
    }
  };

  return (
    <section className="flex flex-col gap-1.5">
      <div className="flex items-center justify-between text-[11px] font-semibold text-[var(--kk-text-3)]">
        <label htmlFor="ext-title-input">{t("section_title")}</label>
        <span className="text-[10.5px] font-normal">
          {error ? (
            <span className="text-red-400">{error.message}</span>
          ) : isPending ? (
            <span>{t("saving")}</span>
          ) : hasChanges ? (
            <span className="text-amber-400">{t("unsaved_changes")}</span>
          ) : (
            <span className="text-emerald-400">{t("synced")}</span>
          )}
        </span>
      </div>
      <input
        id="ext-title-input"
        value={draft ?? bookmark.title ?? ""}
        placeholder={
          getFallbackTitle(bookmark) ??
          (isBookmarkStillCrawling(bookmark)
            ? t("fetching_title")
            : t("untitled"))
        }
        aria-label={t("section_title")}
        disabled={isPending}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={save}
        onKeyDown={(e) => {
          if (e.key === "Enter") {
            e.preventDefault();
            save();
          } else if (e.key === "Escape" && draft !== null) {
            e.preventDefault();
            setDraft(null);
          }
        }}
        className="w-full rounded-[6px] border border-[var(--kk-border-sub)] bg-[var(--kk-s0)] px-2.5 py-1.5 text-xs text-[var(--kk-text-1)] outline-none transition-colors placeholder:text-[var(--kk-text-3)] focus:border-[var(--kk-border-strong)] disabled:opacity-50"
      />
    </section>
  );
}
