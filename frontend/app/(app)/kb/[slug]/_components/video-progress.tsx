"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";

/**
 * Subscribes to /api/videos/{id}/progress/stream and refreshes the current
 * route when the pipeline reaches a terminal event (`ready` or `failed`).
 *
 * Mounted on the video article view ONLY when status is queued/processing —
 * terminal statuses render normally with no stream connection.
 */
export function VideoProgress({ videoId }: { videoId: string }) {
  const router = useRouter();

  useEffect(() => {
    const source = new EventSource(`/api/videos/${videoId}/progress/stream`);

    const refresh = () => {
      router.refresh();
      source.close();
    };

    source.addEventListener("ready", refresh);
    source.addEventListener("failed", refresh);
    source.onerror = () => {
      // Browser auto-reconnects by default; let it try a few times. If the
      // stream stays down, the page is still usable and a manual refresh
      // picks up the final state.
    };

    return () => source.close();
  }, [videoId, router]);

  return null;
}
