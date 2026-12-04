import { X } from "lucide-react";

import {
  useAutoRefreshingBookmarkQuery,
  useUpdateBookmarkTags,
} from "@karakeep/shared-react/hooks/bookmarks";
import { isBookmarkStillTagging } from "@karakeep/shared/utils/bookmarkUtils";

import Spinner from "../Spinner";
import { cn } from "../utils/css";
import { useExtT } from "../utils/i18n";

export default function TagList({ bookmarkId }: { bookmarkId: string }) {
  const { t } = useExtT();
  const { data: bookmark } = useAutoRefreshingBookmarkQuery({ bookmarkId });
  const { mutate: updateTags } = useUpdateBookmarkTags();

  if (!bookmark) {
    return null;
  }

  return (
    <>
      {bookmark.tags.map((tag) => {
        const isAi = tag.attachedBy === "ai";
        return (
          <span
            key={tag.id}
            title={isAi ? t("added_by_ai") : undefined}
            className={cn(
              "inline-flex items-center gap-1 rounded-[4px] border px-1.5 py-0.5 text-[11px]",
              isAi
                ? "border-indigo-400/30 bg-[var(--kk-accent-soft)] text-indigo-500 dark:text-[#c7d2fe]"
                : "border-[var(--kk-border-sub)] bg-[var(--kk-s2)] text-[var(--kk-text-1)]",
            )}
          >
            <span>
              {isAi ? "✦ " : ""}#{tag.name}
            </span>
            <button
              type="button"
              aria-label={`${t("remove_tag")}: ${tag.name}`}
              title={t("remove_tag")}
              onClick={() =>
                updateTags({
                  bookmarkId,
                  attach: [],
                  detach: [{ tagId: tag.id }],
                })
              }
              className="inline-flex items-center text-[var(--kk-text-3)] transition-colors hover:text-[var(--kk-text-1)]"
            >
              <X className="size-3" />
            </button>
          </span>
        );
      })}
      {isBookmarkStillTagging(bookmark) && (
        <span className="inline-flex items-center gap-1 rounded-[4px] border border-[var(--kk-border-sub)] bg-[var(--kk-s2)] px-1.5 py-0.5 text-[10.5px] text-[var(--kk-text-3)]">
          <Spinner className="size-3" />
          {t("ai_tagging")}
        </span>
      )}
    </>
  );
}
