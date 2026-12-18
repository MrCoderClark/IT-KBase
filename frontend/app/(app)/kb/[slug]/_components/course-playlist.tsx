import Link from "next/link";
import { ArrowLeft, ArrowRight, Check, Circle, FileText, GraduationCap, Play } from "lucide-react";
import type { CourseContext } from "@/lib/courses/context";
import { CoursePlaylistTracker } from "./course-playlist-tracker";

/**
 * Right-rail playlist for an article that lives inside a course. Shows the
 * ordered items with the current one highlighted, prev/next links, a progress
 * bar, and mounts a small client tracker that:
 *   - records this visit as the user's last-visited item
 *   - listens for the player's `ended` event and marks this item complete
 */
export function CoursePlaylist({ context }: { context: CourseContext }) {
  const completed = new Set(context.completedItemIds);
  const totalCompleted = context.items.filter((i) => completed.has(i.itemId)).length;
  const pct = context.items.length === 0 ? 0 : Math.round((totalCompleted / context.items.length) * 100);
  const currentItem = context.items[context.currentIndex] ?? null;

  const withCourseParam = (slug: string) => `/kb/${slug}?course=${context.courseSlug}`;

  return (
    <aside className="flex flex-col gap-3 rounded-xl border border-border bg-surface p-4">
      <header className="flex items-center justify-between gap-2">
        <Link
          href={`/courses/${context.courseSlug}`}
          className="inline-flex min-w-0 items-center gap-2 text-[13px] font-semibold text-fg hover:text-accent"
        >
          <GraduationCap size={14} aria-hidden className="shrink-0 text-fg-subtle" />
          <span className="truncate">{context.courseTitle}</span>
        </Link>
        <span className="shrink-0 text-[11px] text-fg-subtle tabular-nums">
          {totalCompleted}/{context.items.length}
        </span>
      </header>

      <div
        role="progressbar"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={pct}
        aria-label={`Course progress: ${pct}%`}
        className="h-1 overflow-hidden rounded-full bg-canvas"
      >
        <div
          className="h-full rounded-full bg-accent transition-[width] duration-300"
          style={{ width: `${pct}%` }}
        />
      </div>

      <ol className="max-h-[360px] overflow-y-auto">
        {context.items.map((item, idx) => {
          const isCurrent = idx === context.currentIndex;
          const isDone = completed.has(item.itemId);
          return (
            <li key={item.itemId}>
              <Link
                href={isCurrent ? "#" : withCourseParam(item.slug)}
                aria-current={isCurrent ? "page" : undefined}
                className={`flex items-start gap-2 rounded-md px-2 py-2 transition-colors ${
                  isCurrent ? "bg-accent/10" : "hover:bg-canvas"
                }`}
              >
                <span className="mt-0.5 shrink-0" aria-hidden>
                  {isDone ? (
                    <Check size={13} className="text-success" />
                  ) : (
                    <Circle size={13} className="text-fg-subtle" />
                  )}
                </span>
                {item.kind === "video" ? (
                  <Play size={12} aria-hidden className="mt-1 shrink-0 text-fg-subtle" />
                ) : (
                  <FileText size={12} aria-hidden className="mt-1 shrink-0 text-fg-subtle" />
                )}
                <span className="min-w-0 flex-1 text-[13px]">
                  <span
                    className={`line-clamp-2 ${
                      isCurrent ? "font-semibold text-fg" : "text-fg"
                    }`}
                  >
                    {item.title}
                  </span>
                  {item.durationSeconds ? (
                    <span className="mt-0.5 block font-mono text-[11px] tabular-nums text-fg-subtle">
                      {formatDuration(item.durationSeconds)}
                    </span>
                  ) : null}
                </span>
              </Link>
            </li>
          );
        })}
      </ol>

      <div className="flex items-center justify-between gap-2 border-t border-border pt-3">
        {context.prev ? (
          <Link
            href={withCourseParam(context.prev.slug)}
            className="inline-flex items-center gap-1 text-[12px] text-fg-muted hover:text-fg"
          >
            <ArrowLeft size={12} aria-hidden /> Prev
          </Link>
        ) : (
          <span className="text-[12px] text-fg-subtle">—</span>
        )}
        {context.next ? (
          <Link
            href={withCourseParam(context.next.slug)}
            className="inline-flex items-center gap-1 text-[12px] font-medium text-accent hover:underline"
          >
            Next <ArrowRight size={12} aria-hidden />
          </Link>
        ) : (
          <span className="text-[12px] text-fg-subtle">End</span>
        )}
      </div>

      {currentItem ? (
        <CoursePlaylistTracker courseId={context.courseId} itemId={currentItem.itemId} />
      ) : null}
    </aside>
  );
}

function formatDuration(seconds: number): string {
  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  const s = seconds % 60;
  if (h) return `${h}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
  return `${m}:${String(s).padStart(2, "0")}`;
}
