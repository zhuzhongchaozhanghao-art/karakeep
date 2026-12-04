import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, test } from "vitest";

import {
  bookmarks,
  bookmarkTags,
  bookmarkTexts,
  tagsOnBookmarks,
  users,
} from "@karakeep/db/schema";
import { BookmarkTypes } from "@karakeep/shared/types/bookmarks";

import type { CustomTestContext } from "../testUtils";
import { defaultBeforeEach, getApiCaller } from "../testUtils";

beforeEach<CustomTestContext>(defaultBeforeEach(true));

const savedAt = new Date("2026-03-10T00:00:00Z");

describe("Tag graph", () => {
  test<CustomTestContext>("counts each shared bookmark once and filters by attachment source", async ({
    apiCallers,
    db,
  }) => {
    const [owner, other] = await db.select().from(users);
    await db.insert(bookmarkTags).values([
      { id: "a", name: "Research", userId: owner.id },
      { id: "b", name: "Writing", userId: owner.id },
      { id: "c", name: "AI suggestion", userId: owner.id },
      { id: "foreign", name: "Private tag", userId: other.id },
    ]);
    await db.insert(bookmarks).values([
      ...["first", "second", "deleted", "archived"].map<
        typeof bookmarks.$inferInsert
      >((id) => ({
        id,
        type: BookmarkTypes.TEXT,
        userId: owner.id,
        archived: id === "archived",
        createdAt: savedAt,
      })),
      {
        id: "foreign-bookmark",
        title: "Private bookmark",
        type: BookmarkTypes.TEXT,
        userId: other.id,
        createdAt: savedAt,
      },
    ]);
    await db
      .insert(bookmarkTexts)
      .values({ id: "second", text: "# Second note" });
    await db.insert(tagsOnBookmarks).values([
      { bookmarkId: "first", tagId: "a", attachedBy: "human" },
      { bookmarkId: "first", tagId: "b", attachedBy: "human" },
      { bookmarkId: "first", tagId: "c", attachedBy: "ai" },
      { bookmarkId: "second", tagId: "a", attachedBy: "ai" },
      { bookmarkId: "second", tagId: "b", attachedBy: "human" },
      { bookmarkId: "second", tagId: "foreign", attachedBy: "human" },
      { bookmarkId: "archived", tagId: "a", attachedBy: "human" },
      { bookmarkId: "deleted", tagId: "a", attachedBy: "human" },
      { bookmarkId: "foreign-bookmark", tagId: "foreign", attachedBy: "human" },
      { bookmarkId: "foreign-bookmark", tagId: "a", attachedBy: "human" },
    ]);
    await db.delete(bookmarks).where(eq(bookmarks.id, "deleted"));

    const graph = await apiCallers[0].tags.graph({});
    expect(graph.scope.sampledBookmarks).toBe(2);
    expect(graph.tags.map(({ id, count }) => [id, count])).toEqual([
      ["a", 2],
      ["b", 2],
      ["c", 1],
    ]);
    expect(graph.cooccurrences).toEqual([
      { source: "a", target: "b", weight: 2 },
      { source: "a", target: "c", weight: 1 },
      { source: "b", target: "c", weight: 1 },
    ]);
    expect(graph.bookmarkNodeIds).toEqual(["second", "first"]);
    expect(graph.tags[0].bookmarkIds).toEqual(["second", "first"]);
    expect(graph.tags.map(({ id, aiOnly }) => [id, aiOnly])).toEqual([
      ["a", false],
      ["b", false],
      ["c", true],
    ]);
    expect(graph.bookmarks[0].title).toBe("Second note");
    expect(graph.associations).toHaveLength(5);

    const human = await apiCallers[0].tags.graph({ includeAITags: false });
    expect(human.tags.map(({ id, count }) => [id, count])).toEqual([
      ["b", 2],
      ["a", 1],
    ]);
    expect(human.cooccurrences).toEqual([
      { source: "a", target: "b", weight: 1 },
    ]);
    expect(human.associations).toEqual([
      { bookmarkId: "second", tagId: "b" },
      { bookmarkId: "first", tagId: "a" },
      { bookmarkId: "first", tagId: "b" },
    ]);
    expect(human.tags.find((tag) => tag.id === "a")?.bookmarkIds).toEqual([
      "first",
    ]);

    const otherGraph = await apiCallers[1].tags.graph({});
    expect(otherGraph.tags.map((tag) => tag.id)).toEqual(["foreign"]);
    expect(otherGraph.bookmarkNodeIds).toEqual(["foreign-bookmark"]);
    expect(otherGraph.cooccurrences).toEqual([]);
    expect(await apiCallers[2].tags.graph({})).toMatchObject({
      tags: [],
      bookmarks: [],
      scope: { sampledBookmarks: 0 },
    });
  });

  test<CustomTestContext>("bounds the sample, high-degree bookmarks, and graph output", async ({
    apiCallers,
    db,
  }) => {
    const [{ id: userId }] = await db.select().from(users);
    const api = apiCallers[0].tags;
    const {
      scope: { limits },
    } = await api.graph({});
    const tagIds = Array.from(
      { length: limits.tagNodes + 2 },
      (_, index) => `tag-${String(index).padStart(3, "0")}`,
    );
    await db
      .insert(bookmarkTags)
      .values(tagIds.map((id) => ({ id, name: id, userId })));
    const bookmarkIds = Array.from(
      { length: limits.sampledBookmarks + 1 },
      (_, index) => `bookmark-${String(index).padStart(4, "0")}`,
    );
    await db.insert(bookmarks).values(
      bookmarkIds.map<typeof bookmarks.$inferInsert>((id) => ({
        id,
        type: BookmarkTypes.TEXT,
        userId,
        createdAt: savedAt,
      })),
    );
    const newest = bookmarkIds.at(-1)!;
    await db.insert(tagsOnBookmarks).values([
      ...tagIds.map((tagId) => ({
        bookmarkId: newest,
        tagId,
        attachedBy: "human" as const,
      })),
      ...bookmarkIds.slice(1, -1).map((bookmarkId, index) => ({
        bookmarkId,
        tagId: tagIds[index % tagIds.length],
        attachedBy: "human" as const,
      })),
      { bookmarkId: bookmarkIds[0], tagId: tagIds[0], attachedBy: "human" },
    ]);

    const graph = await api.graph({});
    expect(graph.scope).toMatchObject({
      sampledBookmarks: limits.sampledBookmarks,
      bookmarksTruncated: true,
      associationsTruncated: true,
      tagsTruncated: true,
      cooccurrencesTruncated: true,
      bookmarkGraphTruncated: true,
    });
    expect(graph.tags).toHaveLength(limits.tagNodes);
    expect(graph.bookmarkNodeIds).toHaveLength(limits.bookmarkNodes);
    expect(graph.cooccurrences).toHaveLength(limits.edges);
    expect(
      graph.associations.filter((edge) => edge.bookmarkId === newest),
    ).toHaveLength(limits.tagsPerBookmark);
    expect(
      graph.bookmarks.some((bookmark) => bookmark.id === bookmarkIds[0]),
    ).toBe(false);
    expect(
      graph.tags.every(
        (tag) => tag.bookmarkIds.length <= limits.relatedBookmarks,
      ),
    ).toBe(true);
    expect(await api.graph({})).toEqual(graph);
  });

  test<CustomTestContext>("requires a signed-in user session", async ({
    db,
    unauthedAPICaller,
  }) => {
    await expect(unauthedAPICaller.tags.graph({})).rejects.toMatchObject({
      code: "UNAUTHORIZED",
    });
    const [{ id }] = await db.select().from(users);
    const keyCaller = getApiCaller(db, id, undefined, "user", {
      type: "apiKey",
      keyId: "test-key",
      scopes: [],
    });
    await expect(keyCaller.tags.graph({})).rejects.toMatchObject({
      code: "FORBIDDEN",
    });
  });
});
