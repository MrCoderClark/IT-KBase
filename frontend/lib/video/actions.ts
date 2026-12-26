"use server";

import { getSession } from "@/lib/auth/session";
import { canReadArticle } from "@/lib/auth/policy";
import { prisma } from "@/lib/db";
import { sendVideoProcessEvent } from "@/lib/inngest/video-trigger";

/**
 * Re-queue a failed video for the ffmpeg pipeline by re-sending the Python
 * Inngest event (idempotent by videoId — Inngest dedupes within 24h).
 */
export async function retryVideoTranscode(
  videoId: string,
): Promise<{ ok: true } | { ok: false; error: string }> {
  const session = await getSession();
  if (!session) return { ok: false, error: "Sign in to continue." };

  const video = await prisma.video.findUnique({
    where: { id: videoId },
    select: {
      id: true,
      status: true,
      originalKey: true,
      originalName: true,
      article: { select: { authorId: true, status: true } },
    },
  });
  if (!video) return { ok: false, error: "That video was not found." };
  if (!canReadArticle(session.role, session.userId, video.article)) {
    return { ok: false, error: "You cannot retry this video." };
  }
  if (video.status !== "failed") {
    return { ok: false, error: "This video is not in a failed state." };
  }

  await prisma.video.update({
    where: { id: videoId },
    data: { status: "queued", errorMessage: null, processingJobId: null },
  });

  const { eventId } = await sendVideoProcessEvent(
    {
      videoId,
      userId: video.article.authorId,
      sourceKey: video.originalKey,
      originalName: video.originalName,
    },
    { retrySuffix: `retry-${Date.now()}` },
  );
  await prisma.video.update({
    where: { id: videoId },
    data: { lastInngestEventId: eventId },
  });
  return { ok: true };
}
