import { and, desc, eq, inArray, sql } from "drizzle-orm";

import type { KarakeepDBTransaction } from "@karakeep/db";
import {
  bookmarkAssets,
  bookmarkLinks,
  bookmarks,
  bookmarkTags,
  bookmarkTexts,
  tagsOnBookmarks,
} from "@karakeep/db/schema";
import { getTextDisplayTitle } from "@karakeep/shared/utils/bookmarkUtils";

import type { AuthedContext } from "../index";

const limits = {
  sampledBookmarks: 500,
  tagsPerBookmark: 40,
  tagNodes: 72,
  bookmarkNodes: 100,
  edges: 360,
  relatedBookmarks: 8,
};

function compareIds(a: string, b: string) {
  return a < b ? -1 : a > b ? 1 : 0;
}

export function getTagGraph(ctx: AuthedContext, includeAITags: boolean) {
  const userId = ctx.user.id;
  return ctx.db.transaction((tx) => {
    // Use the owner/archive/last-saved index, then bound each association lookup
    // on the (bookmarkId, tagId) primary key before filtering ownership/source.
    const recentBookmarks = tx.$with("recentBookmarks").as(
      tx
        .select({ id: bookmarks.id, savedAt: bookmarks.createdAt })
        .from(bookmarks)
        .where(and(eq(bookmarks.userId, userId), eq(bookmarks.archived, false)))
        .orderBy(desc(bookmarks.createdAt), desc(bookmarks.id))
        .limit(limits.sampledBookmarks + 1),
    );
    const rows = tx
      .with(recentBookmarks)
      .select({
        id: recentBookmarks.id,
        tagAssignments: sql<string>`(
          select json_group_array(
            case when ${bookmarkTags.id} is not null
              then json_array(${bookmarkTags.id}, limited."attachedBy")
            end order by limited."tagId"
          )
          from (
            select ${tagsOnBookmarks.tagId}, ${tagsOnBookmarks.attachedBy}
            from ${tagsOnBookmarks}
            where ${tagsOnBookmarks.bookmarkId} = ${recentBookmarks.id}
            order by ${tagsOnBookmarks.tagId}
            limit ${limits.tagsPerBookmark + 1}
          ) as limited
          left join ${bookmarkTags} on ${bookmarkTags.id} = limited."tagId"
            and ${bookmarkTags.userId} = ${userId}
            and (${Number(includeAITags)} or limited."attachedBy" = 'human')
        )`,
      })
      .from(recentBookmarks)
      .orderBy(desc(recentBookmarks.savedAt), desc(recentBookmarks.id))
      .all();

    let associationsTruncated = false;
    const tagStats = new Map<
      string,
      { count: number; bookmarkIds: string[]; aiOnly: boolean }
    >();
    const sample = rows.slice(0, limits.sampledBookmarks).map((bookmark) => {
      const assignments: ([string, "ai" | "human"] | null)[] = JSON.parse(
        bookmark.tagAssignments,
      );
      associationsTruncated ||= assignments.length > limits.tagsPerBookmark;
      const tagIds: string[] = [];
      for (const assignment of assignments.slice(0, limits.tagsPerBookmark)) {
        if (!assignment) continue;
        const [tagId, attachedBy] = assignment;
        tagIds.push(tagId);
        const stats = tagStats.get(tagId) ?? {
          count: 0,
          bookmarkIds: [],
          aiOnly: true,
        };
        stats.count++;
        stats.aiOnly &&= attachedBy === "ai";
        if (stats.bookmarkIds.length < limits.relatedBookmarks) {
          stats.bookmarkIds.push(bookmark.id);
        }
        tagStats.set(tagId, stats);
      }
      return { id: bookmark.id, tagIds };
    });

    const tagIds = [...tagStats.keys()]
      .sort(
        (a, b) =>
          tagStats.get(b)!.count - tagStats.get(a)!.count || compareIds(a, b),
      )
      .slice(0, limits.tagNodes);
    const includedTags = new Set(tagIds);
    const pairs = new Map<string, Map<string, number>>();
    const linkedBookmarks = sample.flatMap(({ id, tagIds }) => {
      const visibleTags = tagIds.filter((tagId) => includedTags.has(tagId));
      for (const [index, source] of visibleTags.entries()) {
        const weights = pairs.get(source) ?? new Map<string, number>();
        // The SQLite primary key ensures one association per tag and bookmark.
        for (let target = index + 1; target < visibleTags.length; target++) {
          const tagId = visibleTags[target];
          weights.set(tagId, (weights.get(tagId) ?? 0) + 1);
        }
        pairs.set(source, weights);
      }
      return visibleTags.length ? [{ id, tagIds: visibleTags }] : [];
    });
    const cooccurrences = [...pairs.entries()]
      .flatMap(([source, weights]) =>
        [...weights.entries()].map(([target, weight]) => ({
          source,
          target,
          weight,
        })),
      )
      .sort(
        (a, b) =>
          b.weight - a.weight ||
          compareIds(a.source, b.source) ||
          compareIds(a.target, b.target),
      );

    const associations = [];
    for (const bookmark of linkedBookmarks.slice(0, limits.bookmarkNodes)) {
      if (associations.length + bookmark.tagIds.length > limits.edges) break;
      associations.push(
        ...bookmark.tagIds.map((tagId) => ({ tagId, bookmarkId: bookmark.id })),
      );
    }
    const bookmarkNodeIds = [
      ...new Set(associations.map((edge) => edge.bookmarkId)),
    ];

    const names = tagIds.length
      ? tx
          .select({ id: bookmarkTags.id, name: bookmarkTags.name })
          .from(bookmarkTags)
          .where(
            and(
              eq(bookmarkTags.userId, userId),
              inArray(bookmarkTags.id, tagIds),
            ),
          )
          .all()
      : [];
    const nameById = new Map(names.map((tag) => [tag.id, tag.name]));
    const tags = tagIds.map((id) => ({
      id,
      name: nameById.get(id)!,
      ...tagStats.get(id)!,
    }));
    const detailIds = [
      ...new Set([
        ...bookmarkNodeIds,
        ...tags.flatMap((tag) => tag.bookmarkIds),
      ]),
    ];
    return {
      tags,
      bookmarks: detailIds.length
        ? loadBookmarkLabels(tx, userId, detailIds)
        : [],
      cooccurrences: cooccurrences.slice(0, limits.edges),
      associations,
      bookmarkNodeIds,
      scope: {
        limits,
        sampledBookmarks: sample.length,
        bookmarksTruncated: rows.length > limits.sampledBookmarks,
        associationsTruncated,
        tagsTruncated: tagStats.size > limits.tagNodes,
        cooccurrencesTruncated: cooccurrences.length > limits.edges,
        bookmarkGraphTruncated: linkedBookmarks.length > bookmarkNodeIds.length,
      },
    };
  });
}

function loadBookmarkLabels(
  tx: KarakeepDBTransaction,
  userId: string,
  ids: string[],
) {
  return tx
    .select({
      id: bookmarks.id,
      type: bookmarks.type,
      title: sql<string | null>`substr(${bookmarks.title}, 1, 160)`,
      linkTitle: sql<string | null>`substr(${bookmarkLinks.title}, 1, 160)`,
      url: sql<string | null>`substr(${bookmarkLinks.url}, 1, 160)`,
      text: sql<string | null>`substr(${bookmarkTexts.text}, 1, 512)`,
      fileName: sql<string | null>`substr(${bookmarkAssets.fileName}, 1, 160)`,
    })
    .from(bookmarks)
    .leftJoin(bookmarkLinks, eq(bookmarkLinks.id, bookmarks.id))
    .leftJoin(bookmarkTexts, eq(bookmarkTexts.id, bookmarks.id))
    .leftJoin(bookmarkAssets, eq(bookmarkAssets.id, bookmarks.id))
    .where(and(eq(bookmarks.userId, userId), inArray(bookmarks.id, ids)))
    .orderBy(desc(bookmarks.createdAt), desc(bookmarks.id))
    .all()
    .map(({ id, type, title, linkTitle, url, text, fileName }) => ({
      id,
      type,
      title:
        title?.trim() ||
        linkTitle?.trim() ||
        url ||
        fileName?.trim() ||
        (text ? getTextDisplayTitle(text) : null),
    }));
}
