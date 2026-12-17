import Link from "next/link";
import { GraduationCap, Plus } from "lucide-react";
import { buttonVariants } from "@/components/ui/button";
import { can } from "@/lib/auth/policy";
import { getSession } from "@/lib/auth/session";
import { listCourses } from "@/lib/courses/queries";
import { cn } from "@/lib/utils";

export default async function CoursesPage() {
  const session = await getSession();
  const canCreate = Boolean(session && can(session.role, "article.create"));
  const courses = await listCourses();

  return (
    <div className="mx-auto w-full max-w-[1200px] px-6 py-6">
      <header className="mb-5 flex items-end justify-between gap-4">
        <div>
          <h1 className="text-[22px] font-bold tracking-tight text-fg">Courses</h1>
          <p className="mt-1 text-[13px] text-fg-muted">
            Ordered sequences of articles and videos. Add a course to group related
            runbooks, a training series, or an onboarding path.
          </p>
        </div>
        {canCreate ? (
          <Link href="/courses/new" className={cn(buttonVariants({ size: "sm" }))}>
            <Plus size={14} aria-hidden /> New course
          </Link>
        ) : null}
      </header>

      {courses.length === 0 ? (
        <div className="rounded-xl border border-dashed border-border bg-surface px-6 py-16 text-center">
          <GraduationCap size={28} aria-hidden className="mx-auto text-fg-subtle" />
          <p className="mt-3 text-[14px] text-fg">No courses yet.</p>
          {canCreate ? (
            <p className="mt-1 text-[12px] text-fg-muted">
              Create one to organize related articles into a sequence.
            </p>
          ) : null}
        </div>
      ) : (
        <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {courses.map((course) => (
            <li key={course.id}>
              <Link
                href={`/courses/${course.slug}`}
                className="group flex h-full flex-col rounded-xl border border-border bg-surface p-4 transition-colors hover:border-accent/40"
              >
                <div className="flex items-center gap-2 text-[11px] font-medium uppercase tracking-wide text-fg-subtle">
                  <GraduationCap size={12} aria-hidden /> Course · {course.itemCount}{" "}
                  {course.itemCount === 1 ? "item" : "items"}
                </div>
                <h2 className="mt-2 text-[15px] font-semibold text-fg group-hover:text-accent">
                  {course.title}
                </h2>
                {course.description ? (
                  <p className="mt-1 line-clamp-2 text-[12px] text-fg-muted">{course.description}</p>
                ) : null}
                <div className="mt-auto pt-3 text-[11px] text-fg-subtle">
                  Updated {course.updatedAt.toLocaleDateString()}
                </div>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
