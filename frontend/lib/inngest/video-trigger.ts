/**
 * Dispatch a `video/process.requested` event to the Python Inngest function.
 * The function is defined in `backend/src/backend/inngest_app/video.py` and
 * owns the end-to-end download → probe → transcode → poster → transcript →
 * finalize pipeline (spec 21).
 */

import { inngest } from "./client";

export async function sendVideoProcessEvent(args: {
  videoId: string;
  userId: string;
  sourceKey: string;
  originalName: string;
}): Promise<void> {
  await inngest.send({
    name: "video/process.requested",
    // Idempotency: the Python function has `idempotency="event.data.videoId"`,
    // so a duplicate send within 24h collapses into a single run. We still
    // set an explicit id as a defense-in-depth belt.
    id: `video-process-${args.videoId}`,
    data: {
      videoId: args.videoId,
      userId: args.userId,
      sourceKey: args.sourceKey,
      originalName: args.originalName,
    },
  });
}
