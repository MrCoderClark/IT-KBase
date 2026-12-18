"use client";

import { useOptimistic, useTransition } from "react";
import { Heart } from "lucide-react";
import { toggleVideoLike } from "@/lib/videos/engagement";

/**
 * Optimistic heart toggle for a video. The server returns the authoritative
 * count on success; if the call fails, the useOptimistic flip rolls back on
 * the next render and we surface an inline error line.
 */
export function VideoLikeButton({
  videoId,
  initialLiked,
  initialCount,
  canLike,
}: {
  videoId: string;
  initialLiked: boolean;
  initialCount: number;
  canLike: boolean;
}) {
  const [state, apply] = useOptimistic(
    { liked: initialLiked, count: initialCount, error: null as string | null },
    (prev, next: { liked: boolean; count: number; error: string | null }) => next,
  );
  const [isPending, startTransition] = useTransition();

  const onClick = () => {
    if (!canLike) return;
    startTransition(async () => {
      const next = state.liked
        ? { liked: false, count: Math.max(0, state.count - 1), error: null }
        : { liked: true, count: state.count + 1, error: null };
      apply(next);
      const result = await toggleVideoLike(videoId);
      if (!result.ok) {
        apply({ liked: state.liked, count: state.count, error: result.error });
      } else {
        apply({ liked: result.data.liked, count: result.data.count, error: null });
      }
    });
  };

  return (
    <div className="flex items-center gap-2">
      <button
        type="button"
        onClick={onClick}
        disabled={!canLike || isPending}
        aria-pressed={state.liked}
        aria-label={state.liked ? "Unlike" : "Like"}
        title={canLike ? (state.liked ? "Unlike" : "Like") : "Sign in to like videos"}
        className={`group inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-[13px] font-medium transition-colors ${
          state.liked
            ? "border-accent/40 bg-accent/10 text-accent"
            : "border-border bg-surface text-fg-muted hover:border-accent/40 hover:text-accent"
        } ${!canLike ? "cursor-not-allowed opacity-70" : ""}`}
      >
        <Heart
          size={14}
          aria-hidden
          className={state.liked ? "fill-current" : ""}
        />
        <span className="tabular-nums">{state.count}</span>
      </button>
      {state.error ? <span className="text-[12px] text-danger">{state.error}</span> : null}
    </div>
  );
}
