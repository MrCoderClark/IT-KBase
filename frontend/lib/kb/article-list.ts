import type { ArticleFacetFilters } from "@/lib/kb/article-filters";
import type { Article, ArticleCategory, ArticleStatus } from "@/lib/types/article";

/** `?category=` value for articles without one. Slugs never start with "_". */
export const UNCATEGORIZED = "_none";

export type TopicTile = { slug: string; name: string; category: ArticleCategory | null; count: number };

export type ArticleSort = "newest" | "oldest" | "title" | "views";

export const ARTICLE_SORTS: { value: ArticleSort; label: string }[] = [
  { value: "newest", label: "Newest first" },
  { value: "oldest", label: "Oldest first" },
  { value: "title", label: "Title, A to Z" },
  { value: "views", label: "Most viewed" },
];

const topicSlug = (article: Article) => article.category?.slug ?? UNCATEGORIZED;

/** Categories in use, busiest first, with "No category" last. */
export function topicTiles(articles: Article[]): TopicTile[] {
  const tiles = new Map<string, TopicTile>();
  for (const article of articles) {
    const slug = topicSlug(article);
    const tile = tiles.get(slug);
    if (tile) tile.count += 1;
    else tiles.set(slug, { slug, name: article.category?.name ?? "No category", category: article.category, count: 1 });
  }
  return [...tiles.values()].sort(
    (a, b) =>
      Number(a.slug === UNCATEGORIZED) - Number(b.slug === UNCATEGORIZED) ||
      b.count - a.count ||
      a.name.localeCompare(b.name),
  );
}

/** Topic and updated-within. Status is separate so its tabs can show counts. */
export function filterByTopicAndDate(articles: Article[], facets: ArticleFacetFilters, now: Date): Article[] {
  const days = facets.updated ? Number.parseInt(facets.updated, 10) : null;
  const cutoff = days ? now.getTime() - days * 86_400_000 : null;
  return articles.filter(
    (article) =>
      (!facets.category || topicSlug(article) === facets.category) &&
      (cutoff === null || new Date(article.updatedAt).getTime() >= cutoff),
  );
}

export function matchesText(article: Article, search: string): boolean {
  const q = search.trim().toLowerCase();
  return (
    !q ||
    [article.title, article.summary, article.category?.name, ...article.tags.map((tag) => tag.name)].some((text) =>
      text?.toLowerCase().includes(q),
    )
  );
}

export function countByStatus(articles: Article[]): Record<ArticleStatus, number> {
  const counts = { published: 0, in_review: 0, draft: 0, archived: 0 };
  for (const article of articles) counts[article.status] += 1;
  return counts;
}

export function sortArticles(articles: Article[], sort: ArticleSort): Article[] {
  const newest = (a: Article, b: Article) => b.updatedAt.localeCompare(a.updatedAt);
  const compare = {
    newest,
    oldest: (a: Article, b: Article) => newest(b, a),
    title: (a: Article, b: Article) => a.title.localeCompare(b.title),
    views: (a: Article, b: Article) => b.views - a.views || newest(a, b),
  }[sort];
  return [...articles].sort(compare);
}
