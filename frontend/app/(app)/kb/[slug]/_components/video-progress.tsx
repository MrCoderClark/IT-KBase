"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";

type ProgressState = {
  stage: string;
  status: string;
  percent: number;
  detail: string;
};

const STAGE_LABEL: Record<string, string> = {
  download: "Downloading source",
  probe: "Reading video metadata",
  transcode: "Transcoding to HLS",
  download_mp4: "Building 720p MP4",
  poster: "Capturing poster frame",
  transcript: "Transcribing audio (Whisper)",
  upload: "Uploading artifacts",
};

/**
 * Subscribes to /api/videos/{id}/progress/stream, renders a live progress bar
 * (stage label + percent + detail), and refreshes the route on terminal events.
 *
 * Mounted on the video article view ONLY when status is queued/processing/
 * uploading. Rendered inside a `relative` container; positions itself at the
 * bottom of that container.
 */
export function VideoProgress({ videoId }: { videoId: string }) {
  const router = useRouter();
  const [state, setState] = useState<ProgressState | null>(null);

  useEffect(() => {
    const source = new EventSource(`/api/videos/${videoId}/progress/stream`);

    source.addEventListener("progress", (e) => {
      try {
        const data = JSON.parse((e as MessageEvent).data) as ProgressState;
        setState(data);
      } catch {
        /* keep last known state */
      }
    });

    const refresh = () => {
      router.refresh();
      source.close();
    };

    source.addEventListener("ready", refresh);
    source.addEventListener("failed", refresh);
    source.onerror = () => {
      // Browser auto-reconnects; nothing to do here.
    };

    return () => source.close();
  }, [videoId, router]);

  const label = state ? (STAGE_LABEL[state.stage] ?? state.stage) : "Waiting for the worker…";
  const percent = state ? Math.max(0, Math.min(100, Math.round(state.percent))) : 0;
  const detail = state?.detail ?? "";

  return (
    <div className="absolute inset-x-0 bottom-0 z-20 border-t border-white/10 bg-black/40 px-4 py-3 backdrop-blur-sm">
      <div className="flex items-center justify-between gap-3 text-[12px] text-white">
        <span className="truncate font-medium">{label}</span>
        <span className="shrink-0 font-mono tabular-nums text-white/80">{percent}%</span>
      </div>
      <div
        role="progressbar"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={percent}
        aria-label={label}
        className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-white/10"
      >
        <div
          className="h-full rounded-full bg-[#1E6BFF] transition-[width] duration-300 ease-out"
          style={{ width: `${percent}%` }}
        />
      </div>
      {detail ? (
        <p className="mt-1 truncate text-[11px] text-white/60">{detail}</p>
      ) : null}
    </div>
  );
}
