/**
 * Dispatch a `video/process.requested` event to the Python Inngest function.
 *
 * Phase 1 migration (spec 21): callers pick between this and the legacy
 * BullMQ enqueue via `inngestVideoPipelineEnabled()`. Once the decommission
 * PR lands, `enqueueVideoJob` is removed and this is the only path.
 */

import { inngest } from "./client";

export function inngestVideoPipelineEnabled(): boolean {
  const flag = (process.env.INNGEST_VIDEO_PIPELINE ?? "").trim().toLowerCase();
  return flag === "1" || flag === "true" || flag === "on";
}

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
