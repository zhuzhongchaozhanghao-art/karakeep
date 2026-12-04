"use client";

import { useEffect, useRef } from "react";
import Link from "next/link";
import SummarizeBookmarkArea from "@/components/dashboard/bookmarks/SummarizeBookmarkArea";
import { Button } from "@/components/ui/button";
import FormattedDate from "@/components/ui/formatted-date";
import { useTranslation } from "@/lib/i18n/client";
import { useMediaQuery } from "@/lib/hooks/useMediaQuery";
import { useQuery } from "@tanstack/react-query";
import type { inferRouterOutputs } from "@trpc/server";
import {
  ArrowUpRight,
  Bookmark,
  BookOpen,
  ChevronRight,
  Tag,
} from "lucide-react";

import { useTRPC } from "@karakeep/shared-react/trpc";
import { getBookmarkDisplayTitle } from "@karakeep/shared/utils/bookmarkUtils";
import type { AppRouter } from "@karakeep/trpc/routers/_app";

import type { GraphNode } from "./graphLayout";
import type { MotionMode } from "./graphMotion";

export type TagGraphData = inferRouterOutputs<AppRouter>["tags"]["graph"];

export function graphNodeId(kind: GraphNode["kind"], id: string) {
  return `${kind}:${id}`;
}

const rowClass =
  "flex min-h-9 w-full items-center justify-between gap-2 rounded-md px-2 py-1.5 text-start text-xs motion-safe:transition-colors hover:bg-[var(--kk-s3)] active:bg-[var(--kk-s4)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring max-sm:min-h-11";

function GraphBookmarkDetails({
  node,
  onNavigate,
}: {
  node: GraphNode;
  onNavigate: () => void;
}) {
  const { t } = useTranslation();
  const api = useTRPC();
  const {
    data: bookmark,
    isError,
    isPending,
  } = useQuery(
    api.bookmarks.getBookmark.queryOptions(
      { bookmarkId: node.entityId },
      { retry: 1 },
    ),
  );
  return (
    <div className="space-y-3">
      <div className="space-y-1">
        <h3 className="break-words text-base font-semibold">
          {(bookmark && getBookmarkDisplayTitle(bookmark)) || node.label}
        </h3>
        {bookmark && (
          <p className="text-xs text-muted-foreground">
            <FormattedDate date={bookmark.createdAt} formatStr="PP" />
          </p>
        )}
      </div>
      {isPending && (
        <p role="status" className="text-xs text-muted-foreground">
          {t("graph.loading_bookmark")}
        </p>
      )}
      {isError && (
        <p role="alert" className="text-xs text-muted-foreground">
          {t("graph.bookmark_error")}
        </p>
      )}
      <Button
        asChild
        size="sm"
        variant="outline"
        className="w-full justify-start max-sm:min-h-11"
      >
        <Link
          href={`/dashboard/preview/${node.entityId}`}
          onNavigate={onNavigate}
        >
          <BookOpen className="size-4" />
          {t("workbench.open_reader")}
        </Link>
      </Button>
      {bookmark && <SummarizeBookmarkArea bookmark={bookmark} readOnly />}
    </div>
  );
}

export default function TagGraphDetails({
  graph,
  node,
  minimum,
  visibleIds,
  onSelect,
  onNavigate,
  motion,
}: {
  graph: TagGraphData;
  node: GraphNode;
  minimum: number;
  visibleIds: ReadonlySet<string>;
  onSelect: (id: string) => void;
  onNavigate: () => void;
  motion: MotionMode | null;
}) {
  const { t } = useTranslation();
  const reducedMotion = useMediaQuery("(prefers-reduced-motion: reduce)");
  const content = useRef<HTMLDivElement>(null);
  const activeMotion = motion ?? (reducedMotion ? "off" : "lively");
  useEffect(() => {
    if (activeMotion === "off") return;
    const fade = content.current?.animate([{ opacity: 0.65 }, { opacity: 1 }], {
      duration: 150,
      easing: "ease-out",
    });
    return () => fade?.cancel();
  }, [activeMotion, node.id]);
  const tagsById = new Map(graph.tags.map((tag) => [tag.id, tag]));
  const bookmarksById = new Map(
    graph.bookmarks.map((bookmark) => [bookmark.id, bookmark]),
  );
  const tag = node.kind === "tag" ? tagsById.get(node.entityId) : undefined;
  const relatedTags = tag
    ? graph.cooccurrences.flatMap(({ source, target, weight }) => {
        if (weight < minimum) return [];
        if (source === tag.id) return [{ id: target, weight }];
        if (target === tag.id) return [{ id: source, weight }];
        return [];
      })
    : graph.associations
        .filter((edge) => edge.bookmarkId === node.entityId)
        .map(({ tagId }) => ({ id: tagId, weight: null }));

  return (
    <div ref={content} className="space-y-4 p-3.5 text-foreground sm:p-4">
      {tag ? (
        <div className="space-y-3">
          <div className="flex items-start gap-2.5">
            <span
              aria-hidden
              className="grid size-9 shrink-0 place-items-center rounded-lg border border-[var(--kk-accent-border)] bg-[var(--kk-accent-soft)] text-indigo-700 dark:text-indigo-300"
            >
              <Tag className="size-4" />
            </span>
            <div className="min-w-0 space-y-0.5">
              <h3 className="break-words text-base font-semibold">
                {tag.name}
              </h3>
              <p className="text-xs text-muted-foreground">
                {t("graph.bookmark_count", { count: tag.count })}
              </p>
            </div>
          </div>
          <Button
            asChild
            size="sm"
            variant="outline"
            className="w-full justify-start max-sm:min-h-11"
          >
            <Link href={`/dashboard/tags/${tag.id}`} onNavigate={onNavigate}>
              <ArrowUpRight className="size-4" />
              {t("graph.open_tag")}
            </Link>
          </Button>
        </div>
      ) : (
        <GraphBookmarkDetails
          key={node.id}
          node={node}
          onNavigate={onNavigate}
        />
      )}
      <section className="space-y-1.5 border-t border-[var(--kk-border-sub)] pt-3">
        <h4 className="text-xs font-semibold">
          {t(tag ? "graph.related_tags" : "common.tags")}
        </h4>
        {relatedTags.length ? (
          <ul className="-mx-2">
            {relatedTags.map(({ id, weight }) => {
              const label = tagsById.get(id)!.name;
              return (
                <li key={id}>
                  <button
                    type="button"
                    className={rowClass}
                    onClick={() => onSelect(graphNodeId("tag", id))}
                  >
                    <span className="flex min-w-0 items-center gap-2">
                      <Tag
                        aria-hidden
                        className="size-3.5 shrink-0 text-muted-foreground"
                      />
                      <span className="truncate" title={label}>
                        {label}
                      </span>
                    </span>
                    {weight !== null ? (
                      <span
                        className="shrink-0 tabular-nums text-muted-foreground"
                        aria-label={t("graph.shared_bookmarks", {
                          count: weight,
                        })}
                      >
                        {weight}
                      </span>
                    ) : (
                      <ChevronRight
                        aria-hidden
                        className="size-3.5 shrink-0 text-muted-foreground"
                      />
                    )}
                  </button>
                </li>
              );
            })}
          </ul>
        ) : (
          <p className="text-xs text-muted-foreground">
            {t("graph.no_related_tags")}
          </p>
        )}
      </section>
      {tag && (
        <section className="space-y-1.5 border-t border-[var(--kk-border-sub)] pt-3">
          <h4 className="text-xs font-semibold">
            {t("graph.related_bookmarks")}
          </h4>
          {tag.count > tag.bookmarkIds.length && (
            <p className="text-xs text-muted-foreground">
              {t("graph.latest_bookmarks", { count: tag.bookmarkIds.length })}
            </p>
          )}
          <ul className="-mx-2">
            {tag.bookmarkIds.map((id) => {
              const nodeId = graphNodeId("bookmark", id);
              const label =
                bookmarksById.get(id)?.title ?? t("graph.untitled_bookmark");
              const visible = visibleIds.has(nodeId);
              const Icon = visible ? ChevronRight : ArrowUpRight;
              const content = (
                <>
                  <span className="flex min-w-0 items-center gap-2">
                    <Bookmark
                      aria-hidden
                      className="size-3.5 shrink-0 text-muted-foreground"
                    />
                    <span className="truncate" title={label}>
                      {label}
                    </span>
                  </span>
                  <Icon
                    aria-hidden
                    className="size-3.5 shrink-0 text-muted-foreground"
                  />
                </>
              );
              return (
                <li key={id}>
                  {visible ? (
                    <button
                      className={rowClass}
                      type="button"
                      onClick={() => onSelect(nodeId)}
                    >
                      {content}
                    </button>
                  ) : (
                    <Link
                      className={rowClass}
                      href={`/dashboard/preview/${id}`}
                      prefetch={false}
                      onNavigate={onNavigate}
                    >
                      {content}
                    </Link>
                  )}
                </li>
              );
            })}
          </ul>
        </section>
      )}
    </div>
  );
}
