/**
 * TS half of the Inngest video pipeline (spec 21).
 *
 * The Python `video.process` function does the heavy lifting (ffmpeg,
 * Whisper, S3). When every step is durable-committed it sends
 * `video/process.completed` with the full `ready` payload. These TS
 * functions:
 *
 *   - `videoFinalize` consumes `video/process.completed`, writes the Video
 *     row via Prisma, and emits one `ready` event onto the Redis stream so
 *     the UI SSE route closes cleanly.
 *
 *   - `videoOnFailure` consumes Inngest's built-in `inngest/function.failed`
 *     event (filtered to the Python `techbase-backend-video-process` fn)
 *     and sets `Video.status=failed` plus the error message.
 *
 * Keeping the DB write in TS avoids dragging a second Prisma runtime into
 * Python just for one UPDATE.
 */

import { prisma } from "@/lib/db";
import { publishVideoEvent } from "@/lib/video/events";
import { inngest } from "./client";

type ReadyPayload = {
  videoId: string;
  duration: number;
  width: number;
  height: number;
  videoCodec: string;
  audioCodec: string | null;
  container: string;
  masterPlaylistKey: string;
  variantKeys: Record<string, string[]>;
  downloadMp4Key: string;
  posterKey: string;
  captionsKey: string | null;
  transcriptKey: string | null;
  chapters: { t: number; title: string }[];
};

export const videoFinalize = inngest.createFunction(
  {
    id: "video-finalize",
    name: "Finalize processed video",
    // The Python side emits this event as its last durable act. We write the
    // DB row, then publish a `ready` event so the UI SSE route terminates.
    retries: 3,
    triggers: [{ event: "video/process.completed" }],
  },
  async ({ event, step }) => {
    const data = event.data as { videoId?: string; ready?: ReadyPayload } | undefined;
    const ready = data?.ready;
    const videoId = data?.videoId ?? ready?.videoId;
    if (!videoId || !ready) {
      throw new Error("video/process.completed missing videoId or ready payload");
    }

    await step.run("persist-ready-row", async () => {
      await prisma.video.update({
        where: { id: videoId },
        data: {
          status: "ready",
          durationSeconds: Math.round(ready.duration),
          width: ready.width,
          height: ready.height,
          videoCodec: ready.videoCodec,
          audioCodec: ready.audioCodec,
          masterPlaylistKey: ready.masterPlaylistKey,
          downloadMp4Key: ready.downloadMp4Key,
          posterKey: ready.posterKey,
          captionsKey: ready.captionsKey ?? null,
          transcriptKey: ready.transcriptKey ?? null,
          chapters: ready.chapters ?? [],
          errorMessage: null,
          processingJobId: videoId,
        },
      });
    });

    await step.run("publish-ready-sse", async () => {
      await publishVideoEvent(videoId, { type: "ready", data: ready });
    });

    return { videoId };
  },
);

/**
 * Inngest emits `inngest/function.failed` when any function run terminates
 * in a failed state. Filter to the Python video-process function via a step
 * inside the handler — Inngest's TS SDK filters by `if` expression, which
 * isn't typed cleanly across SDK versions, so we read the event and bail
 * early if it isn't ours.
 */
export const videoOnFailure = inngest.createFunction(
  {
    id: "video-on-failure",
    name: "Mark failed video",
    retries: 3,
    triggers: [{ event: "inngest/function.failed" }],
  },
  async ({ event, step }) => {
    const payload = event.data as
      | {
          function_id?: string;
          event?: { data?: { videoId?: string } };
          error?: { message?: string };
        }
      | undefined;

    const functionId = payload?.function_id ?? "";
    const matches = functionId.endsWith("video-process") || functionId.endsWith("process_video");
    if (!matches) return { skipped: true, functionId };

    const videoId = payload?.event?.data?.videoId;
    if (!videoId) return { skipped: true, reason: "no videoId" };

    const message = payload?.error?.message ?? "The video pipeline failed.";

    await step.run("persist-failed-row", async () => {
      await prisma.video
        .update({
          where: { id: videoId },
          data: { status: "failed", errorMessage: message.slice(0, 8000) },
        })
        .catch(() => undefined);
    });

    await step.run("publish-failed-sse", async () => {
      await publishVideoEvent(videoId, {
        type: "failed",
        data: { videoId, code: "pipeline", message },
      });
    });

    return { videoId, status: "failed" };
  },
);
