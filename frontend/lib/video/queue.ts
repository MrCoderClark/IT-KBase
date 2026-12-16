import { Queue } from "bullmq";
import { injectTraceCarrier } from "@/lib/otel/ingest";
import { getRedis, redisConfigured } from "@/lib/redis";

export const VIDEO_QUEUE_NAME = "video";

export type VideoJobData = {
  videoId: string;
  userId: string;
  /** W3C trace context so the worker continues the enqueue span. */
  traceparent?: string;
  tracestate?: string;
};

let queue: Queue<VideoJobData> | null | undefined;

function videoQueue(): Queue<VideoJobData> | null {
  if (queue !== undefined) return queue;
  const redis = getRedis();
  if (!redis) {
    queue = null;
    return null;
  }
  queue = new Queue<VideoJobData>(VIDEO_QUEUE_NAME, {
    connection: redis.duplicate(),
    defaultJobOptions: {
      removeOnComplete: 100,
      removeOnFail: 200,
      attempts: 1, // one transcode attempt; failures surface fast
    },
  });
  return queue;
}

export function videoQueueEnabled(): boolean {
  return redisConfigured();
}

/** Enqueue a Video for the ffmpeg + poster pipeline. Returns false if Redis is off. */
export async function enqueueVideoJob(videoId: string, userId: string): Promise<boolean> {
  const q = videoQueue();
  if (!q) return false;
  const carrier = injectTraceCarrier();
  await q.add(
    "video",
    { videoId, userId, traceparent: carrier.traceparent, tracestate: carrier.tracestate },
    { jobId: videoId }, // dedupe one BullMQ job per Video row
  );
  return true;
}
