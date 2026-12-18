"use client";

import { useEffect, useRef } from "react";
import { useRouter } from "next/navigation";
import { markCourseItemComplete, setCurrentCourseItem } from "@/lib/courses/actions";

/**
 * Side-effect-only client child of CoursePlaylist. Two things:
 *   - On mount: record this item as the user's last-visited in the course.
 *   - Listen for the player's `ended` event (via the `data-tb-video` hook
 *     the VideoPlayer renders) and mark the item complete, then refresh the
 *     route so the playlist reflects the new completion state.
 */
export function CoursePlaylistTracker({
  courseId,
  itemId,
}: {
  courseId: string;
  itemId: string;
}) {
  const router = useRouter();
  const markedRef = useRef(false);

  // Record the visit once per mount (fire-and-forget).
  useEffect(() => {
    void setCurrentCourseItem(courseId, itemId);
  }, [courseId, itemId]);

  // Listen for `ended` on the player and mark complete once.
  useEffect(() => {
    const findVideo = () =>
      document.querySelector<HTMLVideoElement>("video[data-tb-video]");

    const onEnded = () => {
      if (markedRef.current) return;
      markedRef.current = true;
      void markCourseItemComplete(courseId, itemId).then(() => router.refresh());
    };

    // The video element may mount after this component. Poll briefly, then
    // settle for whatever is present.
    let attached: HTMLVideoElement | null = null;
    let tries = 0;
    const attach = () => {
      const video = findVideo();
      if (video) {
        attached = video;
        video.addEventListener("ended", onEnded);
        return true;
      }
      return false;
    };
    if (!attach()) {
      const t = setInterval(() => {
        tries += 1;
        if (attach() || tries > 20) clearInterval(t);
      }, 250);
      return () => {
        clearInterval(t);
        attached?.removeEventListener("ended", onEnded);
      };
    }
    return () => {
      attached?.removeEventListener("ended", onEnded);
    };
  }, [courseId, itemId, router]);

  return null;
}
