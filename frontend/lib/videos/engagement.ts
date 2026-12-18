"use server";

import { revalidatePath } from "next/cache";
import { can } from "@/lib/auth/policy";
import { getSession } from "@/lib/auth/session";
import { prisma } from "@/lib/db";

export type ActionResult<T = null> = { ok: true; data: T } | { ok: false; error: string };

export async function toggleVideoLike(
  videoId: string,
): Promise<ActionResult<{ liked: boolean; count: number }>> {
  const session = await getSession();
  if (!session) return { ok: false, error: "Sign in to like videos." };
  const userId = session.userId;

  const video = await prisma.video.findUnique({
    where: { id: videoId },
    select: { id: true, article: { select: { slug: true } } },
  });
  if (!video) return { ok: false, error: "Video not found." };

  const existing = await prisma.videoLike.findUnique({
    where: { videoId_userId: { videoId, userId } },
    select: { videoId: true },
  });

  let liked: boolean;
  let count: number;
  if (existing) {
    const [, updated] = await prisma.$transaction([
      prisma.videoLike.delete({ where: { videoId_userId: { videoId, userId } } }),
      prisma.video.update({
        where: { id: videoId },
        data: { likes: { decrement: 1 } },
        select: { likes: true },
      }),
    ]);
    liked = false;
    count = updated.likes;
  } else {
    const [, updated] = await prisma.$transaction([
      prisma.videoLike.create({ data: { videoId, userId } }),
      prisma.video.update({
        where: { id: videoId },
        data: { likes: { increment: 1 } },
        select: { likes: true },
      }),
    ]);
    liked = true;
    count = updated.likes;
  }

  revalidatePath(`/kb/${video.article.slug}`);
  return { ok: true, data: { liked, count } };
}

export async function postVideoComment(input: {
  videoId: string;
  body: string;
  parentId?: string;
}): Promise<ActionResult<{ commentId: string }>> {
  const session = await getSession();
  if (!session) return { ok: false, error: "Sign in to comment." };

  const body = input.body.trim();
  if (!body) return { ok: false, error: "Comment cannot be empty." };
  if (body.length > 4000) return { ok: false, error: "Comment is too long (4000 chars max)." };

  const video = await prisma.video.findUnique({
    where: { id: input.videoId },
    select: { id: true, article: { select: { slug: true, authorId: true } } },
  });
  if (!video) return { ok: false, error: "Video not found." };

  let parentAuthorId: string | null = null;
  if (input.parentId) {
    const parent = await prisma.videoComment.findFirst({
      where: { id: input.parentId, videoId: input.videoId, deletedAt: null },
      select: { authorId: true },
    });
    if (!parent) return { ok: false, error: "Parent comment not found." };
    parentAuthorId = parent.authorId;
  }

  const created = await prisma.videoComment.create({
    data: {
      videoId: input.videoId,
      authorId: session.userId,
      parentId: input.parentId ?? null,
      body,
    },
    select: { id: true },
  });

  // Fire-and-forget notifications. A reply notifies the parent comment's
  // author; a top-level comment notifies the article's author. Never notify
  // the commenter themselves.
  const recipients = new Set<string>();
  if (parentAuthorId && parentAuthorId !== session.userId) recipients.add(parentAuthorId);
  if (!input.parentId && video.article.authorId !== session.userId) recipients.add(video.article.authorId);
  if (recipients.size > 0) {
    const href = `/kb/${video.article.slug}#comment-${created.id}`;
    const title = input.parentId
      ? `${session.name} replied to your comment`
      : `${session.name} commented on your video`;
    await prisma.notification.createMany({
      data: Array.from(recipients).map((userId) => ({
        userId,
        kind: "comment_reply" as const,
        title,
        body: body.length > 160 ? `${body.slice(0, 157)}…` : body,
        href,
      })),
      skipDuplicates: true,
    });
  }

  revalidatePath(`/kb/${video.article.slug}`);
  return { ok: true, data: { commentId: created.id } };
}

export async function deleteVideoComment(commentId: string): Promise<ActionResult> {
  const session = await getSession();
  if (!session) return { ok: false, error: "Sign in to continue." };

  const comment = await prisma.videoComment.findUnique({
    where: { id: commentId },
    select: {
      id: true,
      authorId: true,
      deletedAt: true,
      video: { select: { article: { select: { slug: true } } } },
    },
  });
  if (!comment) return { ok: false, error: "Comment not found." };
  if (comment.deletedAt) return { ok: true, data: null };

  const isAuthor = comment.authorId === session.userId;
  const isAdmin = can(session.role, "admin.manage");
  if (!isAuthor && !isAdmin) return { ok: false, error: "You can only delete your own comments." };

  await prisma.videoComment.update({
    where: { id: commentId },
    data: { deletedAt: new Date() },
  });

  revalidatePath(`/kb/${comment.video.article.slug}`);
  return { ok: true, data: null };
}
