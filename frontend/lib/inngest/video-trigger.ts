/**
 * Dispatch a `video/process.requested` event to the Python Inngest function.
 * The function is defined in `backend/src/backend/inngest_app/video.py` and
 * owns the end-to-end download → probe → transcode → poster → transcript →
 * finalize pipeline (spec 21).
 */

import { inngest } from "./client";

export type VideoRequestedData = {
  videoId: string;
  userId: string;
  sourceKey: string;
  originalName: string;
};

export type VideoRequestedOptions = {
  /** Suffix appended to the event id. Required on retry — without it the 24h
   *  idempotency dedup would collapse into the original run. */
  retrySuffix?: string;
};

/**
 * Returns the event id Inngest stored for this send. Equals
 * `video-process-${videoId}` on first dispatch, suffixed on retry. The caller
 * persists it to `Video.lastInngestEventId` so the admin UI can deep-link the
 * run (spec 24).
 */
export async function sendVideoProcessEvent(
  args: VideoRequestedData,
  options: VideoRequestedOptions = {},
): Promise<{ eventId: string }> {
  const base = `video-process-${args.videoId}`;
  const eventId = options.retrySuffix ? `${base}-${options.retrySuffix}` : base;
  const result = await inngest.send({
    name: "video/process.requested",
    id: eventId,
    data: args,
  });
  return { eventId: result.ids?.[0] ?? eventId };
}
