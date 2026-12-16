import { Suspense } from "react";
import { AccessDenied } from "@/components/auth/access-denied";
import { can } from "@/lib/auth/policy";
import { getSession } from "@/lib/auth/session";
import { prisma } from "@/lib/db";
import { VideoUploadForm } from "./_components/video-upload-form";

export default function CreateVideoPage() {
  return (
    <Suspense
      fallback={<div className="px-6 py-10 text-[13px] text-fg-subtle">Loading upload…</div>}
    >
      <CreateVideoShell />
    </Suspense>
  );
}

async function CreateVideoShell() {
  const session = await getSession();
  if (!session || !can(session.role, "article.create")) {
    return (
      <AccessDenied
        title="You cannot upload videos"
        detail="Your role can read the knowledge base. An author, reviewer, or admin can create a video."
      />
    );
  }
  const [categories, tags] = await Promise.all([
    prisma.category.findMany({ orderBy: { name: "asc" }, select: { id: true, name: true } }),
    prisma.tag.findMany({ orderBy: { name: "asc" }, select: { id: true, name: true } }),
  ]);
  return <VideoUploadForm categories={categories} tags={tags} />;
}
