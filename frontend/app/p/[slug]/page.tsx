import { Suspense, type ReactElement } from "react";
import { notFound, redirect } from "next/navigation";
import {
  unstable_cacheLife as cacheLife,
  unstable_cacheTag as cacheTag,
} from "next/cache";
import { PublicArticle } from "@/components/kb/public-article";
import { canOpenPublicArticle } from "@/lib/auth/policy";
import {
  ARTICLE_CACHE_LIFE,
  articleCacheTag,
} from "@/lib/cache/article-cache";
import { getArticleBySlug } from "@/lib/queries/articles";
import { effectiveArticleAccess } from "@/lib/queries/page-access";

/**
 * Anonymous read. proxy.ts rewrites /kb/[slug] here when there is no session.
 * The browser URL stays /kb/[slug]. Spec 25.
 */
export default function PublicArticlePage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  return (
    <Suspense fallback={<div className="min-h-screen bg-canvas" />}>
      <PublicEntry params={params} />
    </Suspense>
  );
}

async function PublicEntry({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const result = await publicArticleRender(slug);
  if (result.kind === "missing") notFound();
  if (result.kind === "redirect") redirect(result.to);
  return result.node;
}

type PublicRender =
  | { kind: "ok"; node: ReactElement }
  | { kind: "missing" }
  | { kind: "redirect"; to: string };

/**
 * Cached by slug; tagged `article:${id}`. Returns the rendered RSC tree
 * (not raw data) so a cache hit skips React render entirely — the
 * throughput win we need. Not-found and permission-denied cases return
 * sentinels that the outer Server Component translates to `notFound()`
 * / `redirect()` (those cannot be thrown from inside `'use cache'`).
 */
async function publicArticleRender(slug: string): Promise<PublicRender> {
  "use cache";
  cacheLife(ARTICLE_CACHE_LIFE);

  const article = await getArticleBySlug(slug);
  if (!article) return { kind: "missing" };
  cacheTag(articleCacheTag(article.id));

  const effective = await effectiveArticleAccess(article.id);
  if (!canOpenPublicArticle(article, effective.mode)) {
    return {
      kind: "redirect",
      to: `/login?next=${encodeURIComponent(`/kb/${slug}`)}`,
    };
  }
  return { kind: "ok", node: <PublicArticle article={article} /> };
}
