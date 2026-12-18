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
        captionsKey: string | null;
        transcriptKey: string | null;
        chapters: { t: number; title: string }[];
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

/**
 * Yield events from the Redis stream until `ready` / `failed`, or idle timeout
 * while nothing new arrives. Mirrors readJobEvents from lib/ingestion.
 */
export async function* readVideoEvents(
  videoId: string,
  opts: { signal?: AbortSignal; idleMs?: number } = {},
): AsyncGenerator<VideoProgressEvent> {
  const redis = getRedis();
  if (!redis) throw new Error("REDIS_URL is not configured.");
  const key = videoEventsKey(videoId);
  const idleMs = opts.idleMs ?? 180_000;
  let lastId = "0-0";
  let lastActivity = Date.now();
  while (!opts.signal?.aborted) {
    const result = (await redis.xread(
      "BLOCK",
      2_000,
      "STREAMS",
      key,
      lastId,
    )) as [string, [string, string[]][]][] | null;
    if (!result) {
      if (Date.now() - lastActivity > idleMs) {
        yield {
          type: "failed",
          data: { videoId, code: "idle", message: "No pipeline activity. The worker may not be running." },
        };
        return;
      }
      continue;
    }
    lastActivity = Date.now();
    for (const [, messages] of result) {
      for (const [id, fields] of messages) {
        lastId = id;
        const map = fieldsToMap(fields);
        const type = map.type as VideoProgressEvent["type"] | undefined;
        if (!type || !map.data) continue;
        let data: VideoProgressEvent["data"];
        try {
          data = JSON.parse(map.data) as VideoProgressEvent["data"];
        } catch {
          continue;
        }
        const event = { type, data } as VideoProgressEvent;
        yield event;
        if (type === "ready" || type === "failed") return;
      }
    }
  }
}

function fieldsToMap(fields: string[]): Record<string, string> {
  const out: Record<string, string> = {};
  for (let i = 0; i + 1 < fields.length; i += 2) {
    out[fields[i]!] = fields[i + 1]!;
  }
  return out;
}
