import { Suspense } from "react";
import { connection } from "next/server";
import { SessionArticleTable } from "@/components/kb/session-article-table";
import { ArticleListShell } from "@/components/kb/article-list-shell";
import { listableStatuses } from "@/lib/auth/policy";
import { getSession } from "@/lib/auth/session";
import { parseArticleFacets } from "@/lib/kb/article-filters";
import { getAllArticles } from "@/lib/queries/articles";

/**
 * All articles: topic tiles, status tabs, and search over one list.
 * Spec: F4 / F7 (Docs/specs/04-features.md)
 *
 * Category, status, and updated-within live in the URL and are applied in the
 * list, so every tile and tab can show its count. The Prisma query lives
 * inside Suspense so Next.js Cache Components can stream the list.
 */
export default async function AllArticlesPage({
  searchParams,
}: {
  searchParams: Promise<{ category?: string; status?: string; updated?: string }>;
}) {
  // Opt the whole route out of prerender. The inner loader already calls
  // connection() through getSession(), but OpenTelemetry's auto-instrumentation
  // generates span IDs with Math.random() while rendering the outer shell, which
  // trips NEXT_STATIC_GEN_BAILOUT during prerender attempts. Marking the page
  // itself dynamic silences that log spam.
  await connection();
  return (
    <Suspense fallback={<TableFallback />}>
      <ArticleTableLoader searchParams={searchParams} />
    </Suspense>
  );
}

async function ArticleTableLoader({
  searchParams,
}: {
  searchParams: Promise<{ category?: string; status?: string; updated?: string }>;
}) {
  const [session, params] = await Promise.all([getSession(), searchParams]);
  const facets = session
    ? parseArticleFacets(params, listableStatuses(session.role))
    : parseArticleFacets(params);
  const articles = session ? await getAllArticles(session.role, session.userId) : [];
  return (
    <ArticleListShell
      title="All articles"
    >
      <SessionArticleTable
        articles={articles}
        facets={facets}
        syncFacetsToUrl
      />
    </ArticleListShell>
  );
}

function TableFallback() {
  return (
    <div className="rounded-xl border border-border bg-surface px-4 py-10 text-center text-[13px] text-fg-subtle">
      Loading articles…
    </div>
  );
}
