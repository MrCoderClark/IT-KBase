import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { Article } from "../types/article";
import { EMPTY_ARTICLE_FACETS } from "./article-filters";
import { UNCATEGORIZED, countByStatus, filterByTopicAndDate, matchesText, sortArticles, topicTiles } from "./article-list";

function article(title: string, category: string | null, updatedAt: string, views = 0): Article {
  return {
    title,
    summary: null,
    tags: [{ name: "BitLocker", slug: "bitlocker" }],
    status: views > 0 ? "published" : "draft",
    category: category ? { name: category, slug: category.toLowerCase() } : null,
    updatedAt,
    views,
  } as Article;
}

const rows = [
  article("Sysprep", "Windows", "2026-12-26T00:00:00.000Z", 4),
  article("Help", null, "2026-12-18T00:00:00.000Z"),
  article("Testing", null, "2026-10-01T00:00:00.000Z"),
];
const titles = (list: Article[]) => list.map((row) => row.title);

describe("article list", () => {
  it("puts No category last even when it is the largest", () => {
    assert.deepEqual(topicTiles(rows).map((tile) => [tile.slug, tile.count]), [["windows", 1], [UNCATEGORIZED, 2]]);
  });

  it("combines the topic and the updated window", () => {
    const now = new Date("2026-12-26T12:00:00.000Z");
    const facets = { ...EMPTY_ARTICLE_FACETS, category: UNCATEGORIZED };
    assert.deepEqual(titles(filterByTopicAndDate(rows, facets, now)), ["Help", "Testing"]);
    assert.deepEqual(titles(filterByTopicAndDate(rows, { ...facets, updated: "30d" }, now)), ["Help"]);
  });

  it("matches tags and counts statuses", () => {
    assert.equal(rows.every((row) => matchesText(row, " bitlocker ")), true);
    assert.equal(matchesText(rows[0]!, "exchange"), false);
    assert.deepEqual(countByStatus(rows), { published: 1, in_review: 0, draft: 2, archived: 0 });
  });

  it("sorts without changing the input", () => {
    assert.deepEqual(titles(sortArticles(rows, "oldest")), ["Testing", "Help", "Sysprep"]);
    assert.deepEqual(titles(sortArticles(rows, "title")), ["Help", "Sysprep", "Testing"]);
    assert.equal(rows[0]?.title, "Sysprep");
  });
});
