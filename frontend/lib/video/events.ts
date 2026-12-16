/**
 * Redis-stream helpers for the video pipeline. Mirrors lib/ingestion/job-events
 * but on its own key namespace so streams don't collide.
 */

import type { Redis } from "ioredis";
import { getRedis } from "@/lib/redis";

export type VideoProgressEvent =
  | {
      type: "progress";
      data: { videoId: string; stage: string; status: string; percent: number; detail: string };
    }
  | {
      type: "ready";
      data: {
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
      };
    }
  | { type: "failed"; data: { videoId: string; code: string; message: string } };

export function videoEventsKey(videoId: string): string {
  return `videos:${videoId}:events`;
}

export async function publishVideoEvent(videoId: string, event: VideoProgressEvent): Promise<void> {
  const redis = getRedis();
  if (!redis) return;
  await redis.xadd(
    videoEventsKey(videoId),
    "*",
    "type",
    event.type,
    "data",
    JSON.stringify(event.data),
  );
}

export async function trimVideoEvents(videoId: string, redis?: Redis | null): Promise<void> {
  const client = redis ?? getRedis();
  if (!client) return;
  await client.expire(videoEventsKey(videoId), 60 * 60 * 24);
}
