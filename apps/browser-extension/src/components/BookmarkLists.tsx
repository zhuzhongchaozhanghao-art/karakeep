import { useQuery } from "@tanstack/react-query";
import { X } from "lucide-react";

import type { ZBookmarkList } from "@karakeep/shared/types/lists";
import {
  useBookmarkLists,
  useRemoveBookmarkFromList,
} from "@karakeep/shared-react/hooks/lists";

import { useExtT } from "../utils/i18n";
import { useTRPC } from "../utils/trpc";

const LIST_DOT_PALETTE = [
  "#818cf8",
  "#a78bfa",
  "#34d399",
  "#f472b6",
  "#60a5fa",
  "#fb923c",
];

export function getListDotColor(id: string): string {
  let hash = 0;
  for (let i = 0; i < id.length; i++) {
    hash = (hash * 31 + id.charCodeAt(i)) >>> 0;
  }
  return LIST_DOT_PALETTE[hash % LIST_DOT_PALETTE.length];
}

export function byListPathName(a: ZBookmarkList[], b: ZBookmarkList[]) {
  const commonPathLength = Math.min(a.length, b.length);

  for (let index = 0; index < commonPathLength; index++) {
    const comparison = a[index].name.localeCompare(b[index].name);
    if (comparison !== 0) return comparison;
  }

  return a.length - b.length;
}

export function ListPathLabel({ path }: { path: ZBookmarkList[] }) {
  const { t } = useExtT();
  const list = path[path.length - 1];
  const parent = path.length > 1 ? path[path.length - 2] : undefined;
  return (
    <span
      className="flex min-w-0 flex-1 items-center gap-2"
      title={path.map((l) => l.name).join(" / ")}
    >
      <span
        className="size-[7px] shrink-0 rounded-full"
        style={{ backgroundColor: getListDotColor(list.id) }}
      />
      <span className="flex min-w-0 flex-col">
        <span className="truncate text-xs">{list.name}</span>
        {parent && (
          <span className="truncate text-[10.5px] text-[var(--kk-text-3)]">
            {t("in_parent", { parent: parent.name })}
          </span>
        )}
      </span>
    </span>
  );
}

export default function BookmarkLists({ bookmarkId }: { bookmarkId: string }) {
  const api = useTRPC();
  const { t } = useExtT();
  const { data: allLists } = useBookmarkLists();

  const { mutate: deleteFromList } = useRemoveBookmarkFromList();

  const { data: lists } = useQuery(
    api.lists.getListsOfBookmark.queryOptions({ bookmarkId }),
  );
  if (!lists || !allLists) {
    return null;
  }

  const paths = lists.lists
    .map((l) => allLists.getPathById(l.id) ?? [l])
    .sort(byListPathName);

  return (
    <>
      {paths.map((path) => {
        const list = path[path.length - 1];
        return (
          <div
            key={list.id}
            className="flex h-8 items-center gap-2 pl-2.5 pr-1 text-xs"
          >
            <ListPathLabel path={path} />
            <button
              type="button"
              onClick={() => deleteFromList({ bookmarkId, listId: list.id })}
              className="shrink-0 rounded p-1 text-[var(--kk-text-3)] hover:bg-[var(--kk-s3)] hover:text-[var(--kk-text-1)]"
              aria-label={`${t("remove_from_list")}: ${list.name}`}
              title={t("remove_from_list")}
            >
              <X className="size-3.5" />
            </button>
          </div>
        );
      })}
    </>
  );
}
