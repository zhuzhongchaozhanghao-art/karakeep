import * as React from "react";
import { useQuery } from "@tanstack/react-query";
import { useSet } from "@uidotdev/usehooks";
import { Check } from "lucide-react";

import {
  useAddBookmarkToList,
  useBookmarkLists,
  useRemoveBookmarkFromList,
} from "@karakeep/shared-react/hooks/lists";

import { cn } from "../utils/css";
import { useExtT } from "../utils/i18n";
import { useTRPC } from "../utils/trpc";
import { byListPathName, getListDotColor } from "./BookmarkLists";

export function ListsSelector({ bookmarkId }: { bookmarkId: string }) {
  const api = useTRPC();
  const { t } = useExtT();
  const currentlyUpdating = useSet<string>();
  const [filter, setFilter] = React.useState("");

  const { mutate: addToList } = useAddBookmarkToList();
  const { mutate: removeFromList } = useRemoveBookmarkFromList();
  const { data: existingLists } = useQuery(
    api.lists.getListsOfBookmark.queryOptions({
      bookmarkId,
    }),
  );

  const { data: allLists } = useBookmarkLists();

  const existingListIds = new Set(existingLists?.lists.map((list) => list.id));

  const toggleList = (listId: string) => {
    if (currentlyUpdating.has(listId)) return;
    currentlyUpdating.add(listId);
    if (existingListIds.has(listId)) {
      removeFromList(
        { bookmarkId, listId },
        {
          onSettled: (_resp, _err, req) => currentlyUpdating.delete(req.listId),
        },
      );
    } else {
      addToList(
        { bookmarkId, listId },
        {
          onSettled: (_resp, _err, req) => currentlyUpdating.delete(req.listId),
        },
      );
    }
  };

  const editablePaths = (allLists?.allPaths ?? [])
    .filter((path) => path[path.length - 1].userRole !== "viewer")
    .filter((path) => path[path.length - 1].type !== "smart")
    .sort(byListPathName);

  const query = filter.trim().toLowerCase();
  const filteredPaths = query
    ? editablePaths.filter((path) =>
        path.some((l) => l.name.toLowerCase().includes(query)),
      )
    : editablePaths;

  return (
    <div className="overflow-hidden rounded-[7px] border border-[var(--kk-border-sub)] bg-[var(--kk-s0)]">
      <input
        type="text"
        value={filter}
        onChange={(e) => setFilter(e.target.value)}
        placeholder={t("search_lists")}
        aria-label={t("search_lists")}
        className="w-full border-b border-[var(--kk-border-sub)] bg-transparent px-2.5 py-1.5 text-[11.5px] text-[var(--kk-text-1)] outline-none placeholder:text-[var(--kk-text-3)]"
      />
      <div className="max-h-40 divide-y divide-[var(--kk-border-sub)] overflow-y-auto">
        {filteredPaths.length === 0 ? (
          <div className="px-2.5 py-3 text-center text-[11.5px] text-[var(--kk-text-3)]">
            {t("no_lists_found")}
          </div>
        ) : (
          filteredPaths.map((path) => {
            const list = path[path.length - 1];
            const parent = path.length > 1 ? path[path.length - 2] : undefined;
            const checked = existingListIds.has(list.id);
            const dotColor = getListDotColor(list.id);

            return (
              <button
                key={list.id}
                type="button"
                disabled={currentlyUpdating.has(list.id)}
                onClick={() => toggleList(list.id)}
                title={path.map((l) => l.name).join(" / ")}
                className={cn(
                  "flex w-full items-center justify-between gap-2 px-2.5 py-1.5 text-left text-xs transition-colors hover:bg-[var(--kk-s2)] hover:text-[var(--kk-text-1)] disabled:opacity-50",
                  checked
                    ? "bg-[var(--kk-accent)]/[0.08] text-[var(--kk-text-1)]"
                    : "text-[var(--kk-text-2)]",
                )}
              >
                <span className="flex min-w-0 flex-1 items-center gap-2">
                  <span
                    className="size-[7px] shrink-0 rounded-full"
                    style={{ backgroundColor: dotColor }}
                  />
                  <span className="min-w-0 truncate">{list.name}</span>
                  {parent && (
                    <span className="truncate text-[10.5px] text-[var(--kk-text-3)]">
                      · {parent.name}
                    </span>
                  )}
                </span>
                <span
                  aria-hidden
                  className={cn(
                    "grid size-3.5 shrink-0 place-items-center rounded-[3.5px] border transition-colors",
                    checked
                      ? "border-[var(--kk-accent)] bg-[var(--kk-accent)] text-white"
                      : "border-[var(--kk-border-strong)] text-transparent",
                  )}
                >
                  <Check className="size-2.5" strokeWidth={3} />
                </span>
              </button>
            );
          })
        )}
      </div>
    </div>
  );
}
