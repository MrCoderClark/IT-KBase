import { Suspense } from "react";
import Link from "next/link";
import { SnippetListShell } from "@/components/snippets/snippet-list-shell";
import { SnippetTable } from "@/components/snippets/snippet-table";
import { canCreateSnippet } from "@/lib/auth/snippet-policy";
import { getSession } from "@/lib/auth/session";
import { prisma } from "@/lib/db";
import {
  listCollectionsForUser,
  listLanguagesInUse,
  listSnippets,
  type SnippetFacets,
} from "@/lib/queries/snippets";
import type { SnippetVisibility } from "@/lib/types/snippet";

/**
 * All Snippets — compact sortable table with search and facet dropdowns.
 * Visibility filtering is handled inside listSnippets.
 */
export default function SnippetsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | undefined>>;
}) {
  return (
    <Suspense fallback={<Fallback />}>
      <Loader searchParams={searchParams} />
    </Suspense>
  );
}

async function Loader({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | undefined>>;
}) {
  const [session, params] = await Promise.all([getSession(), searchParams]);
  const facets: SnippetFacets = {
    q: params.q || undefined,
    language: params.language || undefined,
    tag: params.tag || undefined,
    collection: params.collection || undefined,
    visibility: isVisibility(params.visibility) ? (params.visibility as SnippetVisibility) : undefined,
    mine: params.mine === "1",
  };

  if (!session) {
    return (
      <SnippetListShell
        title="Snippets"
        description="Code snippets and notes."
        showCreate={false}
      >
        <p className="text-[13px] text-fg-subtle">Sign in to view snippets.</p>
      </SnippetListShell>
    );
  }

  const [snippets, languages, tags, collections] = await Promise.all([
    listSnippets(session.role, session.userId, facets),
    listLanguagesInUse(),
    prisma.tag.findMany({
      orderBy: { name: "asc" },
      select: { name: true, slug: true },
    }),
    listCollectionsForUser(session.userId),
  ]);

  const canCreate = canCreateSnippet(session.role);

  return (
    <SnippetListShell
      title="Snippets"
      description="Code snippets and running notes. Private by default, share by setting visibility."
      showCreate={canCreate}
      createHref="/snippets/new"
      createLabel="New Snippet"
      action={
        canCreate ? (
          <Link
            href="/collections"
            className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-surface px-3 py-2 text-[12.5px] font-semibold text-fg hover:bg-surface-muted"
          >
            Collections
          </Link>
        ) : null
      }
    >
      <SnippetTable
        snippets={snippets}
        languages={languages}
        tags={tags}
        collections={collections.map((c) => ({ name: c.name, slug: c.slug }))}
        facets={{
          q: facets.q,
          language: facets.language,
          tag: facets.tag,
          collection: facets.collection,
          visibility: facets.visibility,
          mine: facets.mine,
        }}
      />
    </SnippetListShell>
  );
}

function isVisibility(v?: string): v is SnippetVisibility {
  return v === "private" || v === "library" || v === "public";
}

function Fallback() {
  return (
    <div className="mx-auto w-full max-w-[1200px] px-6 py-10 text-[13px] text-fg-subtle">
      Loading snippets…
    </div>
  );
}

