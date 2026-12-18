import Link from "next/link";
import { notFound } from "next/navigation";
import { Check, ChevronLeft, Circle, FileText, Play } from "lucide-react";
import { buttonVariants } from "@/components/ui/button";
import { can } from "@/lib/auth/policy";
import { getSession } from "@/lib/auth/session";
import { getCourseBySlug } from "@/lib/courses/queries";
import { prisma } from "@/lib/db";
import { cn } from "@/lib/utils";
import { CourseAddItemButton, CourseItemRowControls } from "../_components/course-items-editor";
import { DeleteCourseButton } from "../_components/delete-course-button";

export default async function CourseDetailPage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const [session, { slug }] = await Promise.all([getSession(), params]);
  const course = await getCourseBySlug(slug);
  if (!course) notFound();
  const canEdit = Boolean(session && can(session.role, "article.create"));

  const progress = session
    ? await prisma.courseProgress.findUnique({
        where: { courseId_userId: { courseId: course.id, userId: session.userId } },
        select: { completedIds: true, lastItemId: true },
      })
    : null;
  const completedIds = new Set(progress?.completedIds ?? []);
  const completedCount = course.items.filter((i) => completedIds.has(i.id)).length;
  const pct = course.items.length === 0 ? 0 : Math.round((completedCount / course.items.length) * 100);
  const resumeItem =
    (progress?.lastItemId ? course.items.find((i) => i.id === progress.lastItemId) : null) ??
    course.items[0] ?? null;

  return (
    <div className="mx-auto w-full max-w-[1000px] px-6 py-6">
      <nav aria-label="Breadcrumb" className="mb-3 text-[12px] text-fg-subtle">
        <Link href="/courses" className="inline-flex items-center gap-1 hover:text-fg">
          <ChevronLeft size={12} aria-hidden /> Courses
        </Link>
      </nav>

      <header className="mb-5 flex items-start justify-between gap-4">
        <div className="min-w-0">
          <h1 className="text-[24px] font-bold tracking-tight text-fg">{course.title}</h1>
          {course.description ? (
            <p className="mt-2 max-w-prose text-[14px] leading-6 text-fg-muted">{course.description}</p>
          ) : null}
          <p className="mt-2 text-[12px] text-fg-subtle">
            {course.items.length} {course.items.length === 1 ? "item" : "items"} · Updated{" "}
            {course.updatedAt.toLocaleDateString()}
          </p>
        </div>
        {canEdit ? (
          <DeleteCourseButton courseId={course.id} courseTitle={course.title} />
        ) : null}
      </header>

      {session && course.items.length > 0 && resumeItem ? (
        <section className="mb-5 flex flex-col gap-3 rounded-xl border border-border bg-surface p-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="min-w-0 flex-1">
            <div className="flex items-center justify-between gap-3 text-[12px] text-fg-muted">
              <span>Your progress</span>
              <span className="tabular-nums">
                {completedCount}/{course.items.length} · {pct}%
              </span>
            </div>
            <div
              role="progressbar"
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={pct}
              className="mt-2 h-1.5 overflow-hidden rounded-full bg-canvas"
            >
              <div
                className="h-full rounded-full bg-accent transition-[width] duration-300"
                style={{ width: `${pct}%` }}
              />
            </div>
          </div>
          <Link
            href={`/kb/${resumeItem.article.slug}?course=${course.slug}`}
            className={cn(buttonVariants({ size: "sm" }), "shrink-0")}
          >
            <Play size={13} aria-hidden /> {progress?.lastItemId ? "Resume" : "Start course"}
          </Link>
        </section>
      ) : null}

      <section>
        <div className="mb-3 flex items-center justify-between">
          <h2 className="text-[13px] font-semibold uppercase tracking-wide text-fg-muted">
            Playlist
          </h2>
        </div>

        {course.items.length === 0 ? (
          <div className="rounded-xl border border-dashed border-border bg-surface px-6 py-10 text-center text-[13px] text-fg-muted">
            No items yet.{canEdit ? " Add articles or videos below." : ""}
          </div>
        ) : (
          <ol className="divide-y divide-border rounded-xl border border-border bg-surface">
            {course.items.map((item, idx) => (
              <li key={item.id} className="flex items-center gap-3 px-4 py-3">
                <span className="inline-flex size-6 shrink-0 items-center justify-center rounded-full bg-accent/10 text-[11px] font-semibold text-accent tabular-nums">
                  {idx + 1}
                </span>
                <span className="shrink-0" aria-label={completedIds.has(item.id) ? "Completed" : "Not completed"}>
                  {completedIds.has(item.id) ? (
                    <Check size={14} className="text-success" aria-hidden />
                  ) : (
                    <Circle size={14} className="text-fg-subtle" aria-hidden />
                  )}
                </span>
                {item.article.kind === "video" ? (
                  <Play size={14} aria-hidden className="shrink-0 text-fg-subtle" />
                ) : (
                  <FileText size={14} aria-hidden className="shrink-0 text-fg-subtle" />
                )}
                <div className="min-w-0 flex-1">
                  <Link
                    href={`/kb/${item.article.slug}?course=${course.slug}`}
                    className="line-clamp-1 text-[14px] font-medium text-fg hover:text-accent"
                  >
                    {item.article.title}
                  </Link>
                  {item.article.summary ? (
                    <p className="line-clamp-1 text-[12px] text-fg-muted">{item.article.summary}</p>
                  ) : null}
                </div>
                {item.article.video?.durationSeconds ? (
                  <span className="shrink-0 text-[12px] font-mono tabular-nums text-fg-subtle">
                    {formatDuration(item.article.video.durationSeconds)}
                  </span>
                ) : null}
                {canEdit ? (
                  <CourseItemRowControls
                    itemId={item.id}
                    canMoveUp={idx > 0}
                    canMoveDown={idx < course.items.length - 1}
                  />
                ) : null}
              </li>
            ))}
          </ol>
        )}

        {canEdit ? (
          <div className="mt-4">
            <CourseAddItemButton courseId={course.id} />
          </div>
        ) : null}
      </section>
    </div>
  );
}

function formatDuration(seconds: number): string {
  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  const s = seconds % 60;
  if (h) return `${h}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
  return `${m}:${String(s).padStart(2, "0")}`;
}
