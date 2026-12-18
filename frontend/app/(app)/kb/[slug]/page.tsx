import { Suspense } from "react";
import { prisma } from "@/lib/db";
import { ArticleView } from "./_components/article-view";
import { VideoArticleView } from "./_components/video-article-view";

/**
 * Signed-in article read. This page stays inside the app layout so a click
 * from the sidebar or the article list updates the content in place.
 * Anonymous public reads are rewritten to /p/[slug] by proxy.ts.
 */
export default function ArticlePage({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string }>;
  searchParams: Promise<{ notice?: string; e?: string; course?: string }>;
}) {
  return (
    <Suspense
      fallback={
        <div className="px-6 py-10 text-[13px] text-fg-subtle">Loading article…</div>
      }
    >
      <KindRouter params={params} searchParams={searchParams} />
    </Suspense>
  );
}

async function KindRouter({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string }>;
  searchParams: Promise<{ notice?: string; e?: string; course?: string }>;
}) {
  const [{ slug }, resolvedSearch] = await Promise.all([params, searchParams]);
  const kindRow = await prisma.article.findUnique({
    where: { slug },
    select: { kind: true },
  });
  if (kindRow?.kind === "video") {
    return <VideoArticleView slug={slug} courseSlug={resolvedSearch.course} />;
  }
  return <ArticleView params={params} searchParams={searchParams} />;
}
