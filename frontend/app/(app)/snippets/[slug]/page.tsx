import { Suspense } from "react";
import { notFound } from "next/navigation";
import { SnippetView } from "@/components/snippets/snippet-view";
import {
  canDeleteSnippet,
  canEditSnippet,
} from "@/lib/auth/snippet-policy";
import { getSession } from "@/lib/auth/session";
import { getSnippet } from "@/lib/queries/snippets";

export default function SnippetPage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  return (
    <Suspense
      fallback={
        <div className="mx-auto w-full max-w-[1024px] px-6 py-10 text-[13px] text-fg-subtle">
          Loading snippet…
        </div>
      }
    >
      <View params={params} />
    </Suspense>
  );
}

async function View({ params }: { params: Promise<{ slug: string }> }) {
  const [session, { slug }] = await Promise.all([getSession(), params]);
  const snippet = await getSnippet(
    slug,
    session?.role ?? null,
    session?.userId ?? null,
  );
  if (!snippet) notFound();

  const canEdit = Boolean(
    session && canEditSnippet(session.role, session.userId, { authorId: snippet.author.id }),
  );
  const canDelete = Boolean(
    session &&
      canDeleteSnippet(session.role, session.userId, {
        authorId: snippet.author.id,
      }),
  );

  return <SnippetView snippet={snippet} canEdit={canEdit} canDelete={canDelete} />;
}
