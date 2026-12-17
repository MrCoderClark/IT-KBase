"use server";

import { getSession } from "@/lib/auth/session";
import { canReadArticle } from "@/lib/auth/policy";
import { prisma } from "@/lib/db";
import { enqueueVideoJob, videoQueueEnabled } from "@/lib/video/queue";

/**
 * Re-enqueue a failed video for the ffmpeg pipeline. Resets status to queued,
 * clears the previous error tail, and pushes a fresh BullMQ job.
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
  if (!videoQueueEnabled()) {
    return { ok: false, error: "Video queue is not configured (REDIS_URL missing)." };
  }

  await prisma.video.update({
    where: { id: videoId },
    data: { status: "queued", errorMessage: null, processingJobId: null },
  });

  await enqueueVideoJob(videoId, video.article.authorId);
  return { ok: true };
}
