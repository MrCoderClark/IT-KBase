/**
 * One-shot: drain any lingering BullMQ `ingest:*` and `assistant-index:*`
 * keys from Redis before uninstalling `TechBase-IngestWorker` and
 * `TechBase-AssistantWorker` (spec 23 §6). Phase 2 of ADR 0005.
 *
 * Assumes both services are already stopped. Prints the job counts it
 * found in each queue and whether any `bull:ingest:*` / `bull:assistant-
 * index:*` keys remain afterwards.
 *
 *   cd frontend
 *   pnpm tsx scripts/drain-bullmq-queues.ts
 */

import { Queue } from "bullmq";
import { getRedis, redisConfigured } from "../lib/redis";
import { loadEnvFiles } from "./load-env";

loadEnvFiles();

const QUEUES = ["ingest", "assistant-index"] as const;

async function main() {
  if (!redisConfigured()) {
    console.info("REDIS_URL not set — nothing to drain.");
    return 0;
  }
  const redis = getRedis();
  if (!redis) {
    console.error("Could not connect Redis.");
    return 1;
  }

  let leftoverFound = 0;
  for (const name of QUEUES) {
    const queue = new Queue(name, { connection: redis.duplicate() });
    const counts = await queue.getJobCounts(
      "waiting",
      "delayed",
      "active",
      "paused",
      "failed",
    );
    console.info(JSON.stringify({ event: "drain.counts", queue: name, ...counts }));

    // obliterate with force removes active jobs too — safe because the
    // worker services should be stopped before this runs.
    await queue.obliterate({ force: true });
    await queue.close();

    const leftover = await redis.keys(`bull:${name}:*`);
    if (leftover.length > 0) {
      console.warn(
        JSON.stringify({ event: "drain.leftover", queue: name, keys: leftover }),
      );
      leftoverFound += leftover.length;
    } else {
      console.info(`Drain complete — no bull:${name}:* keys remain.`);
    }
  }

  await redis.quit();
  return leftoverFound > 0 ? 2 : 0;
}

main()
  .then((code) => {
    // Force exit: BullMQ's internal clients + ioredis singleton can leave
    // the event loop alive after quit() when maxRetriesPerRequest is null.
    // Known hang from Phase 1b's drain-video-queue — same fix here.
    process.exit(code);
  })
  .catch((err) => {
    console.error(err);
    process.exit(1);
  });
