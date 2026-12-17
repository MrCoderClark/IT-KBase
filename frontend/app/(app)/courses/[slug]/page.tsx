import Link from "next/link";
import { notFound } from "next/navigation";
import { ChevronLeft, FileText, Play } from "lucide-react";
import { can } from "@/lib/auth/policy";
import { getSession } from "@/lib/auth/session";
import { getCourseBySlug } from "@/lib/courses/queries";
import { CourseItemsEditor } from "../_components/course-items-editor";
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
                {item.article.kind === "video" ? (
                  <Play size={14} aria-hidden className="shrink-0 text-fg-subtle" />
                ) : (
                  <FileText size={14} aria-hidden className="shrink-0 text-fg-subtle" />
                )}
                <div className="min-w-0 flex-1">
                  <Link
                    href={`/kb/${item.article.slug}`}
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
                  <CourseItemsEditor.RowControls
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
            <CourseItemsEditor.AddButton courseId={course.id} />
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
