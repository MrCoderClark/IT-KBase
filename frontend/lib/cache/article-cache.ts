/**
 * Shared cache identity for anonymous article renders (spec 25).
 *
 * The `'use cache'` resolver in `app/p/[slug]/page.tsx` tags its entry
 * `article:${id}` with `ARTICLE_CACHE_LIFE`. Server actions that change
 * what a public article renders (publish, save, visibility flip, delete,
 * restore) call `revalidateTag(articleCacheTag(id), ARTICLE_CACHE_LIFE)`
 * to purge in-process cache.
 */
export const ARTICLE_CACHE_LIFE = {
  stale: 60,
  revalidate: 60,
  expire: 3600,
} as const;

export function articleCacheTag(articleId: string): string {
  return `article:${articleId}`;
}
