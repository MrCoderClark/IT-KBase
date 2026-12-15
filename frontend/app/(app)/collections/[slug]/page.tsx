import { Suspense } from "react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Plus } from "lucide-react";
import { Breadcrumbs } from "@/components/kb/breadcrumbs";
import { SnippetTable } from "@/components/snippets/snippet-table";
import { canCreateSnippet } from "@/lib/auth/snippet-policy";
import { getSession } from "@/lib/auth/session";
import { prisma } from "@/lib/db";
import {
  getCollectionForUser,
  listLanguagesInUse,
  listSnippets,
} from "@/lib/queries/snippets";

export default function CollectionDetailPage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  return (
    <Suspense
      fallback={
        <div className="mx-auto w-full max-w-[1200px] px-6 py-10 text-[13px] text-fg-subtle">
          Loading collection…
        </div>
      }
    >
      <View params={params} />
    </Suspense>
  );
}

async function View({ params }: { params: Promise<{ slug: string }> }) {
  const [session, { slug }] = await Promise.all([getSession(), params]);
  if (!session) notFound();

  const collection = await getCollectionForUser(slug, session.userId);
  if (!collection) notFound();

  const [snippets, languages, tags] = await Promise.all([
    listSnippets(session.role, session.userId, { collection: slug }),
    listLanguagesInUse(),
    prisma.tag.findMany({
      orderBy: { name: "asc" },
      select: { name: true, slug: true },
    }),
  ]);

  const canCreate = canCreateSnippet(session.role);

  return (
    <div className="mx-auto w-full max-w-[1200px] px-6 py-5">
      <Breadcrumbs
        segments={[
          { label: "Snippets", href: "/snippets" },
          { label: "Collections", href: "/collections" },
          { label: collection.name },
        ]}
      />
      <div className="mt-3 mb-4 flex items-end justify-between gap-4">
        <div>
          <h1 className="text-[22px] leading-7 font-bold tracking-tight text-fg">
            {collection.name}
          </h1>
          {collection.description ? (
            <p className="mt-0.5 text-[13px] text-fg-subtle">
              {collection.description}
            </p>
          ) : (
            <p className="mt-0.5 text-[13px] text-fg-subtle">
              {collection.snippetCount}{" "}
              {collection.snippetCount === 1 ? "snippet" : "snippets"} in this collection.
            </p>
          )}
        </div>
        {canCreate ? (
          <Link
            href={`/snippets/new?collection=${collection.slug}`}
            className="inline-flex items-center gap-1.5 rounded-lg bg-accent px-3.5 py-2 text-[13px] font-semibold text-white shadow-sm hover:bg-accent-hover"
          >
            <Plus size={15} aria-hidden />
            New Snippet
          </Link>
        ) : null}
      </div>

      <SnippetTable
        snippets={snippets}
        languages={languages}
        tags={tags}
        collections={[]}
        facets={{ collection: slug }}
      />
    </div>
  );
}
