"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { retryVideoTranscode } from "@/lib/video/actions";

export function VideoRetryButton({ videoId }: { videoId: string }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);

  return (
    <div className="flex flex-col items-start gap-1">
      <button
        type="button"
        disabled={pending}
        onClick={() => {
          setError(null);
          startTransition(async () => {
            const result = await retryVideoTranscode(videoId);
            if (result.ok) router.refresh();
            else setError(result.error);
          });
        }}
        className="inline-flex items-center gap-1 rounded-md border border-border bg-surface px-3 py-1.5 text-[12px] font-medium text-fg hover:bg-surface-muted disabled:opacity-60"
      >
        {pending ? "Re-queueing…" : "Retry transcode"}
      </button>
      {error ? <p className="text-[11px] text-destructive">{error}</p> : null}
    </div>
  );
}
