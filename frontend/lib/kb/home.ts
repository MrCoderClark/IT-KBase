import type { Article, ArticleCategory } from "@/lib/types/article";

export type Featured = { kind: "popular" | "latest" | "draft"; article: Article };
export type TopicCount = ArticleCategory & { count: number };

const TOPIC_LIMIT = 6;

/**
 * Home's lead article: this week's most opened published article, else the
 * newest published one, else the viewer's own newest draft. `articles` is
 * newest first.
 */
export function pickFeatured(
  articles: Article[],
  weeklyOpens: ReadonlyMap<string, number>,
  userId: string,
): Featured | null {
  const published = articles.filter((article) => article.status === "published");
  let popular: Article | null = null;
  let best = 0;
  for (const article of published) {
    const opens = weeklyOpens.get(article.id) ?? 0;
    if (opens > best) [popular, best] = [article, opens];
  }
  if (popular) return { kind: "popular", article: popular };
  if (published[0]) return { kind: "latest", article: published[0] };
  const draft = articles.find((article) => article.status === "draft" && article.author.id === userId);
  return draft ? { kind: "draft", article: draft } : null;
}

/** Busiest categories first. Empty ones still show, so a new library has places to go. */
export function topicCounts(categories: ArticleCategory[], articles: Article[]): TopicCount[] {
  const counts = new Map<string, number>();
  for (const { category } of articles) {
    if (category) counts.set(category.slug, (counts.get(category.slug) ?? 0) + 1);
  }
  return categories
    .map((category) => ({ ...category, count: counts.get(category.slug) ?? 0 }))
    .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name))
    .slice(0, TOPIC_LIMIT);
}

/** `4:07` or `1:02:09`. */
export function formatDuration(seconds: number): string {
  const total = Math.max(0, Math.round(seconds));
  const pad = (value: number) => String(value).padStart(2, "0");
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  return hours > 0 ? `${hours}:${pad(minutes)}:${pad(total % 60)}` : `${minutes}:${pad(total % 60)}`;
}

/** Close enough to the end to count as watched; credits rarely get played. */
export const WATCHED_FRACTION = 0.95;

export function watchedPercent(
  watch: { positionSeconds: number; completed: boolean },
  durationSeconds: number | null,
): number {
  if (watch.completed) return 100;
  if (!durationSeconds) return 0;
  return Math.min(99, Math.round((watch.positionSeconds / durationSeconds) * 100));
}
