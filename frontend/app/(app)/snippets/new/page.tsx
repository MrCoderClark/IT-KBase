import { Suspense } from "react";
import { notFound } from "next/navigation";
import { SnippetEditor } from "@/components/snippets/snippet-editor";
import {
  canCreateSnippet,
  canMakeSnippetPublic,
} from "@/lib/auth/snippet-policy";
import { getSession } from "@/lib/auth/session";
import { prisma } from "@/lib/db";
import { listCollectionsForUser } from "@/lib/queries/snippets";

/** Create a new snippet. */
export default function NewSnippetPage({
  searchParams,
}: {
  searchParams: Promise<{ collection?: string }>;
}) {
  return (
    <Suspense
      fallback={
        <div className="mx-auto w-full max-w-[1024px] px-6 py-10 text-[13px] text-fg-subtle">
          Loading editor…
        </div>
      }
    >
      <Loader searchParams={searchParams} />
    </Suspense>
  );
}

async function Loader({
  searchParams,
}: {
  searchParams: Promise<{ collection?: string }>;
}) {
  const [session, params] = await Promise.all([getSession(), searchParams]);
  if (!session) notFound();
  if (!canCreateSnippet(session.role)) notFound();

  const [tags, collections] = await Promise.all([
    prisma.tag.findMany({
      orderBy: { name: "asc" },
      select: { name: true, slug: true },
    }),
    listCollectionsForUser(session.userId),
  ]);

  return (
    <SnippetEditor
      snippet={null}
      collections={collections.map((c) => ({ slug: c.slug, name: c.name }))}
      tags={tags}
      canPublishPublic={canMakeSnippetPublic(session.role)}
      defaultCollectionSlug={params.collection ?? null}
    />
  );
}
