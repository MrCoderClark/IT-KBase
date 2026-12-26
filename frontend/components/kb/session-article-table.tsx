import ArticleTable from "@/components/kb/article-table";
import { getSession } from "@/lib/auth/session";
import type { ArticleFacetFilters } from "@/lib/kb/article-filters";
import type { Article } from "@/lib/types/article";

export async function SessionArticleTable({
  articles,
  emptyTitle,
  emptyHint,
  facets,
  syncFacetsToUrl = false,
}: {
  articles: Article[];
  emptyTitle?: string;
  emptyHint?: string;
  facets?: ArticleFacetFilters;
  /** When true, facet changes rewrite the `/kb?…` query. */
  syncFacetsToUrl?: boolean;
}) {
  const session = await getSession();
  return (
    <ArticleTable
      articles={articles}
      emptyTitle={emptyTitle}
      emptyHint={emptyHint}
      actor={session ? { role: session.role, userId: session.userId } : null}
      facets={facets}
      syncFacetsToUrl={syncFacetsToUrl}
    />
  );
}
