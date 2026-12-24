/**
 * One-shot: drain any lingering BullMQ `video:*` keys from Redis before
 * uninstalling TechBase-VideoWorker (spec 21 §6). Phase 1b of ADR 0005.
 *
 * Assumes TechBase-VideoWorker is already stopped. Prints the counts it
 * found and whether any `bull:video:*` keys remain afterwards.
 *
 *   cd frontend
 *   pnpm tsx scripts/drain-video-queue.ts
 */

import { Queue } from "bullmq";
import { getRedis, redisConfigured } from "../lib/redis";
import { loadEnvFiles } from "./load-env";

loadEnvFiles();

async function main() {
  if (!redisConfigured()) {
    console.info("REDIS_URL not set — nothing to drain.");
    return;
  }
  const redis = getRedis();
  if (!redis) {
    console.error("Could not connect Redis.");
    process.exit(1);
  }

  const queue = new Queue("video", { connection: redis.duplicate() });
  const counts = await queue.getJobCounts("waiting", "delayed", "active", "paused", "failed");
  console.info(JSON.stringify({ event: "drain.counts", ...counts }));

  // obliterate with force removes active jobs too — safe because the
  // TechBase-VideoWorker service should be stopped before this runs.
  await queue.obliterate({ force: true });
  await queue.close();

  const leftover = await redis.keys("bull:video:*");
  const code = leftover.length > 0 ? 2 : 0;
  if (leftover.length > 0) {
    console.warn(JSON.stringify({ event: "drain.leftover", keys: leftover }));
  } else {
    console.info("Drain complete — no bull:video:* keys remain.");
  }
  await redis.quit();
  // Force exit: BullMQ's internal clients + ioredis singleton can leave the
  // event loop alive after quit() when maxRetriesPerRequest is null.
  process.exit(code);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
