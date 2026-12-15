import { Suspense } from "react";
import { notFound } from "next/navigation";
import { CollectionList } from "@/components/snippets/collection-list";
import { SnippetListShell } from "@/components/snippets/snippet-list-shell";
import { canCreateSnippet } from "@/lib/auth/snippet-policy";
import { getSession } from "@/lib/auth/session";
import { listCollectionsForUser } from "@/lib/queries/snippets";

export default function CollectionsPage() {
  return (
    <Suspense
      fallback={
        <div className="mx-auto w-full max-w-[1200px] px-6 py-10 text-[13px] text-fg-subtle">
          Loading collections…
        </div>
      }
    >
      <Loader />
    </Suspense>
  );
}

async function Loader() {
  const session = await getSession();
  if (!session) notFound();
  const collections = await listCollectionsForUser(session.userId);

  return (
    <SnippetListShell
      title="Collections"
      description="Folders for organizing your snippets. Only you can see your collections."
      showCreate={false}
    >
      <CollectionList
        collections={collections}
        canManage={canCreateSnippet(session.role)}
      />
    </SnippetListShell>
  );
}
