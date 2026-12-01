"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { usePathname } from "next/navigation";
import SidebarItem from "@/components/shared/sidebar/SidebarItem";
import { Button } from "@/components/ui/button";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTriggerChevron,
} from "@/components/ui/collapsible";
import { toast } from "@/components/ui/sonner";
import { BOOKMARK_DRAG_MIME } from "@/lib/bookmark-drag";
import { useTranslation } from "@/lib/i18n/client";
import { cn } from "@/lib/utils";
import { MoreHorizontal, Plus } from "lucide-react";

import type { ZBookmarkList } from "@karakeep/shared/types/lists";
import {
  augmentBookmarkListsWithInitialData,
  useAddBookmarkToList,
  useBookmarkLists,
} from "@karakeep/shared-react/hooks/lists";
import { ZBookmarkListTreeNode } from "@karakeep/shared/utils/listUtils";

import { CollapsibleBookmarkLists } from "../lists/CollapsibleBookmarkLists";
import { EditListModal } from "../lists/EditListModal";
import { ListOptions } from "../lists/ListOptions";
import { InvitationNotificationBadge } from "./InvitationNotificationBadge";

function useDropTarget(listId: string, listName: string) {
  const { mutateAsync: addToList } = useAddBookmarkToList();
  const [dropHighlight, setDropHighlight] = useState(false);
  const dragCounterRef = useRef(0);
  const { t } = useTranslation();

  const onDragOver = useCallback((e: React.DragEvent) => {
    if (e.dataTransfer.types.includes(BOOKMARK_DRAG_MIME)) {
      e.preventDefault();
      e.dataTransfer.dropEffect = "copy";
    }
  }, []);

  const onDragEnter = useCallback((e: React.DragEvent) => {
    if (e.dataTransfer.types.includes(BOOKMARK_DRAG_MIME)) {
      e.preventDefault();
      dragCounterRef.current++;
      setDropHighlight(true);
    }
  }, []);

  const onDragLeave = useCallback(() => {
    dragCounterRef.current--;
    if (dragCounterRef.current <= 0) {
      dragCounterRef.current = 0;
      setDropHighlight(false);
    }
  }, []);

  const onDrop = useCallback(
    async (e: React.DragEvent) => {
      dragCounterRef.current = 0;
      setDropHighlight(false);
      const bookmarkId = e.dataTransfer.getData(BOOKMARK_DRAG_MIME);
      if (!bookmarkId) return;
      e.preventDefault();
      try {
        await addToList({ bookmarkId, listId });
        toast({
          description: t("lists.add_to_list_success", {
            list: listName,
            defaultValue: `Added to "${listName}"`,
          }),
        });
      } catch {
        toast({
          description: t("common.something_went_wrong", {
            defaultValue: "Something went wrong",
          }),
          variant: "destructive",
        });
      }
    },
    [addToList, listId, listName, t],
  );

  return { dropHighlight, onDragOver, onDragEnter, onDragLeave, onDrop };
}

const LIST_DOT_COLORS = [
  "#818cf8",
  "#a78bfa",
  "#34d399",
  "#f472b6",
  "#60a5fa",
  "#fb923c",
];

function getListAccentColor(id: string): string {
  let hash = 0;
  for (let i = 0; i < id.length; i++) {
    hash = (hash * 31 + id.charCodeAt(i)) >>> 0;
  }
  return LIST_DOT_COLORS[hash % LIST_DOT_COLORS.length];
}

function DroppableListSidebarItem({
  node,
  level,
  open,
  numBookmarks,
  selectedListId,
  setSelectedListId,
}: {
  node: ZBookmarkListTreeNode;
  level: number;
  open: boolean;
  numBookmarks?: number;
  selectedListId: string | null;
  setSelectedListId: (id: string | null) => void;
}) {
  const { t } = useTranslation();
  const canDrop =
    node.item.type === "manual" &&
    (node.item.userRole === "owner" || node.item.userRole === "editor");
  const { dropHighlight, onDragOver, onDragEnter, onDragLeave, onDrop } =
    useDropTarget(node.item.id, node.item.name);
  const dotColor = getListAccentColor(node.item.id);
  const isSmart = node.item.type === "smart";

  return (
    <SidebarItem
      collapseButton={
        node.children.length > 0 ? (
          <CollapsibleTriggerChevron
            className="ml-1 size-3.5 text-[var(--kk-text-3)]"
            open={open}
            aria-label={t(open ? "actions.collapse" : "actions.expand")}
          />
        ) : (
          <span className="ml-1 size-3.5 shrink-0" />
        )
      }
      logo={
        <span className="flex shrink-0 items-center gap-1.5">
          <span
            className="size-1.5 shrink-0 rounded-full"
            style={{ backgroundColor: dotColor }}
          />
          <span className="text-sm leading-none">{node.item.icon}</span>
        </span>
      }
      name={node.item.name}
      path={`/dashboard/lists/${node.item.id}`}
      className="group"
      right={
        <div className="flex shrink-0 items-center gap-1 pr-1">
          {isSmart && (
            <span className="rounded-[3px] border border-indigo-400/35 px-1 text-[9.5px] leading-[15px] text-indigo-400">
              {t("workbench.smart_badge")}
            </span>
          )}
          <ListOptions
            onOpenChange={(isOpen) => {
              if (isOpen) {
                setSelectedListId(node.item.id);
              } else {
                setSelectedListId(null);
              }
            }}
            list={node.item}
          >
            <Button
              size="none"
              variant="ghost"
              className="relative h-6 min-w-6"
              aria-label={t("actions.more_options")}
            >
              <MoreHorizontal
                className={cn(
                  "absolute inset-0 m-auto size-3.5 opacity-0 transition-opacity duration-100 group-hover:opacity-100",
                  selectedListId == node.item.id ? "opacity-100" : "opacity-0",
                )}
              />
              <span
                className={cn(
                  "px-1.5 font-mono text-[10.5px] text-[var(--kk-text-3)] opacity-100 transition-opacity duration-100 group-hover:opacity-0",
                  selectedListId == node.item.id || numBookmarks === undefined
                    ? "opacity-0"
                    : "opacity-100",
                )}
              >
                {numBookmarks}
              </span>
            </Button>
          </ListOptions>
        </div>
      }
      linkClassName="py-1 px-1"
      style={{ marginLeft: `${level * 0.75}rem` }}
      dropHighlight={canDrop && dropHighlight}
      onDragOver={canDrop ? onDragOver : undefined}
      onDragEnter={canDrop ? onDragEnter : undefined}
      onDragLeave={canDrop ? onDragLeave : undefined}
      onDrop={canDrop ? onDrop : undefined}
    />
  );
}

export default function AllLists({
  initialData,
}: {
  initialData: { lists: ZBookmarkList[] };
}) {
  const { t } = useTranslation();
  const pathName = usePathname();
  const isNodeOpen = useCallback(
    (node: ZBookmarkListTreeNode) => pathName.includes(node.item.id),
    [pathName],
  );

  const [selectedListId, setSelectedListId] = useState<string | null>(null);

  // Fetch live lists data
  const { data: listsData } = useBookmarkLists(undefined, {
    initialData: { lists: initialData.lists },
  });
  const lists = augmentBookmarkListsWithInitialData(
    listsData,
    initialData.lists,
  );

  // Check if any shared list is currently being viewed
  const isViewingSharedList = useMemo(() => {
    return lists.data.some(
      (list) => list.userRole !== "owner" && pathName.includes(list.id),
    );
  }, [lists.data, pathName]);

  // Check if there are any shared lists
  const hasSharedLists = useMemo(() => {
    return lists.data.some((list) => list.userRole !== "owner");
  }, [lists.data]);

  const [sharedListsOpen, setSharedListsOpen] = useState(isViewingSharedList);

  // Auto-open shared lists if viewing one
  useEffect(() => {
    if (isViewingSharedList && !sharedListsOpen) {
      setSharedListsOpen(true);
    }
  }, [isViewingSharedList, sharedListsOpen]);

  return (
    <ul className="space-y-0.5 text-[12.5px]">
      <li className="flex items-center justify-between px-2 pb-1 pt-0.5">
        <p className="text-[11px] font-semibold text-[var(--kk-text-3)]">
          {t("common.lists")}
        </p>
        <EditListModal>
          <button
            type="button"
            aria-label={t("lists.new_list")}
            title={t("lists.new_list")}
            className="grid size-[18px] place-items-center rounded text-[var(--kk-text-3)] transition-colors hover:bg-[var(--kk-s3)] hover:text-[var(--kk-text-1)]"
          >
            <Plus className="size-3.5" strokeWidth={1.75} />
          </button>
        </EditListModal>
      </li>
      <SidebarItem
        collapseButton={<span className="ml-1 size-3.5 shrink-0" />}
        logo={<span className="text-sm leading-none">📋</span>}
        name={t("lists.all_lists")}
        path={`/dashboard/lists`}
        linkClassName="py-1 px-1"
        right={<InvitationNotificationBadge />}
      />

      {/* Owned Lists */}
      <CollapsibleBookmarkLists
        listsData={lists}
        filter={(node) => node.item.userRole === "owner"}
        isOpenFunc={isNodeOpen}
        render={({ node, level, open, numBookmarks }) => (
          <DroppableListSidebarItem
            node={node}
            level={level}
            open={open}
            numBookmarks={numBookmarks}
            selectedListId={selectedListId}
            setSelectedListId={setSelectedListId}
          />
        )}
      />

      {/* Shared Lists */}
      {hasSharedLists && (
        <Collapsible open={sharedListsOpen} onOpenChange={setSharedListsOpen}>
          <SidebarItem
            collapseButton={
              <CollapsibleTriggerChevron
                className="size-4"
                open={sharedListsOpen}
                aria-label={t(
                  sharedListsOpen ? "actions.collapse" : "actions.expand",
                )}
              />
            }
            logo={<span className="text-lg">👥</span>}
            name={t("lists.shared_lists")}
            path="#"
            linkClassName="py-0.5 px-1"
          />
          <CollapsibleContent>
            <CollapsibleBookmarkLists
              listsData={lists}
              filter={(node) => node.item.userRole !== "owner"}
              isOpenFunc={isNodeOpen}
              indentOffset={1}
              render={({ node, level, open, numBookmarks }) => (
                <DroppableListSidebarItem
                  node={node}
                  level={level}
                  open={open}
                  numBookmarks={numBookmarks}
                  selectedListId={selectedListId}
                  setSelectedListId={setSelectedListId}
                />
              )}
            />
          </CollapsibleContent>
        </Collapsible>
      )}
    </ul>
  );
}
