/**
 * BullMQ video worker. Picks jobs enqueued by POST /api/videos, drives the
 * FastAPI /v1/videos/process pipeline, and publishes SSE events to Redis
 * stream videos:{id}:events.
 *
 *   cd frontend
 *   pnpm worker:video
 */

import { context } from "@opentelemetry/api";
import { Worker } from "bullmq";
import { appSessionForUserId } from "../lib/ingestion/worker-session";
import { contextFromCarrier, ensureIngestOtel } from "../lib/otel/ingest";
import { getRedis, redisConfigured } from "../lib/redis";
import { publishVideoEvent, trimVideoEvents } from "../lib/video/events";
import { VIDEO_QUEUE_NAME, type VideoJobData } from "../lib/video/queue";
import { runVideoJob } from "../lib/video/run-job";
import { loadEnvFiles } from "./load-env";

loadEnvFiles();
ensureIngestOtel();

async function main() {
  if (!redisConfigured()) {
    console.error("REDIS_URL is required for the video worker.");
    process.exit(1);
  }
  const redis = getRedis();
  if (!redis) {
    console.error("Could not connect Redis.");
    process.exit(1);
  }

  const worker = new Worker<VideoJobData>(
    VIDEO_QUEUE_NAME,
    async (job) => {
      const { videoId, userId, traceparent, tracestate } = job.data;
      console.info(JSON.stringify({ event: "video.worker.start", videoId, userId }));
      const session = await appSessionForUserId(userId);
      if (!session) {
        await publishVideoEvent(videoId, {
          type: "failed",
          data: { videoId, code: "session", message: "Video uploader was not found." },
        });
        return;
      }
      const parent = contextFromCarrier({ traceparent, tracestate });
      await context.with(parent, async () => {
        for await (const item of runVideoJob(session, videoId)) {
          await publishVideoEvent(videoId, item);
        }
      });
      await trimVideoEvents(videoId, redis);
      console.info(JSON.stringify({ event: "video.worker.done", videoId }));
    },
    {
      connection: redis.duplicate(),
      // Transcoding is CPU-bound; default to 1, override with VIDEO_WORKER_CONCURRENCY.
      concurrency: Number(process.env.VIDEO_WORKER_CONCURRENCY ?? 1),
    },
  );

  const shutdown = async (signal: string) => {
    console.info(JSON.stringify({ event: "video.worker.shutdown", signal }));
    await worker.close();
    process.exit(0);
  };
  process.on("SIGTERM", () => void shutdown("SIGTERM"));
  process.on("SIGINT", () => void shutdown("SIGINT"));

  console.info(JSON.stringify({ event: "video.worker.ready", queue: VIDEO_QUEUE_NAME }));
}

main().catch((err) => {
  console.error(JSON.stringify({ event: "video.worker.fatal", error: String(err) }));
  process.exit(1);
});
