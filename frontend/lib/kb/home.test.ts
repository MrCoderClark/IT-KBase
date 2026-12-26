import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { Article, ArticleStatus } from "../types/article";
import { formatDuration, pickFeatured, topicCounts, watchedPercent } from "./home";

function article(id: string, status: ArticleStatus, authorId = "me", category?: string): Article {
  return {
    id,
    status,
    author: { id: authorId, name: authorId },
    category: category ? { name: category, slug: category } : null,
  } as Article;
}

describe("home", () => {
  it("features the most opened published article, never a popular draft", () => {
    const rows = [article("draft", "draft"), article("a", "published"), article("b", "published")];
    const featured = pickFeatured(rows, new Map([["draft", 9], ["a", 1], ["b", 4]]), "me");
    assert.deepEqual([featured?.kind, featured?.article.id], ["popular", "b"]);
  });

  it("falls back to the newest published article, then to my own draft", () => {
    const drafts = [article("theirs", "draft", "other"), article("mine", "draft")];
    assert.equal(pickFeatured([...drafts, article("a", "published")], new Map(), "me")?.kind, "latest");
    assert.equal(pickFeatured(drafts, new Map(), "me")?.article.id, "mine");
    assert.equal(pickFeatured(drafts, new Map(), "nobody"), null);
  });

  it("orders topics by article count and keeps empty ones", () => {
    const categories = ["Linux", "Security", "Windows"].map((name) => ({ name, slug: name }));
    const topics = topicCounts(categories, [article("a", "published", "me", "Windows"), article("b", "draft")]);
    assert.deepEqual(topics.map((topic) => [topic.name, topic.count]), [["Windows", 1], ["Linux", 0], ["Security", 0]]);
  });

  it("only shows 100% for a finished video", () => {
    assert.equal(watchedPercent({ positionSeconds: 45, completed: false }, 90), 50);
    assert.equal(watchedPercent({ positionSeconds: 90, completed: false }, 90), 99);
    assert.equal(watchedPercent({ positionSeconds: 3, completed: true }, 90), 100);
    assert.equal(watchedPercent({ positionSeconds: 3, completed: false }, null), 0);
  });

  it("formats video lengths", () => {
    assert.deepEqual([7, 247, 3729].map(formatDuration), ["0:07", "4:07", "1:02:09"]);
  });
});
