"use server";

import { revalidatePath } from "next/cache";
import { can } from "@/lib/auth/policy";
import { getSession } from "@/lib/auth/session";
import { prisma } from "@/lib/db";

export type Chapter = { t: number; title: string };
export type ActionResult<T = null> = { ok: true; data: T } | { ok: false; error: string };

export async function saveVideoChapters(
  videoId: string,
  chapters: Chapter[],
): Promise<ActionResult> {
  const session = await getSession();
  if (!session) return { ok: false, error: "Sign in to continue." };

  const video = await prisma.video.findUnique({
    where: { id: videoId },
    select: {
      id: true,
      durationSeconds: true,
      article: { select: { slug: true, authorId: true } },
    },
  });
  if (!video) return { ok: false, error: "Video not found." };

  const isAuthor = video.article.authorId === session.userId;
  const isAdmin = can(session.role, "admin.manage");
  if (!isAuthor && !isAdmin) {
    return { ok: false, error: "Only the article author or an admin can edit chapters." };
  }

  const cleaned: Chapter[] = [];
  const maxT = video.durationSeconds ?? Number.MAX_SAFE_INTEGER;
  for (const raw of chapters) {
    const t = Math.max(0, Math.min(maxT, Math.floor(Number(raw.t) || 0)));
    const title = String(raw.title ?? "").trim().slice(0, 120);
    if (!title) continue;
    cleaned.push({ t, title });
  }
  cleaned.sort((a, b) => a.t - b.t);
  if (cleaned.length > 0 && cleaned[0]!.t !== 0) cleaned[0] = { ...cleaned[0]!, t: 0 };

  await prisma.video.update({
    where: { id: videoId },
    data: { chapters: cleaned },
  });

  revalidatePath(`/kb/${video.article.slug}`);
  return { ok: true, data: null };
}
