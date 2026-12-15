import { Suspense } from "react";
import { notFound } from "next/navigation";
import { SnippetEditor } from "@/components/snippets/snippet-editor";
import {
  canEditSnippet,
  canMakeSnippetPublic,
} from "@/lib/auth/snippet-policy";
import { getSession } from "@/lib/auth/session";
import { prisma } from "@/lib/db";
import { getSnippet, listCollectionsForUser } from "@/lib/queries/snippets";

export default function EditSnippetPage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  return (
    <Suspense
      fallback={
        <div className="mx-auto w-full max-w-[1024px] px-6 py-10 text-[13px] text-fg-subtle">
          Loading editor…
        </div>
      }
    >
      <Loader params={params} />
    </Suspense>
  );
}

async function Loader({ params }: { params: Promise<{ slug: string }> }) {
  const [session, { slug }] = await Promise.all([getSession(), params]);
  if (!session) notFound();

  const snippet = await getSnippet(slug, session.role, session.userId);
  if (!snippet) notFound();
  if (!canEditSnippet(session.role, session.userId, { authorId: snippet.author.id })) {
    notFound();
  }

  const [tags, collections] = await Promise.all([
    prisma.tag.findMany({
      orderBy: { name: "asc" },
      select: { name: true, slug: true },
    }),
    listCollectionsForUser(session.userId),
  ]);

  return (
    <SnippetEditor
      snippet={snippet}
      collections={collections.map((c) => ({ slug: c.slug, name: c.name }))}
      tags={tags}
      canPublishPublic={canMakeSnippetPublic(session.role)}
    />
  );
}
