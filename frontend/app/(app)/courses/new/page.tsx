import { notFound } from "next/navigation";
import { can } from "@/lib/auth/policy";
import { getSession } from "@/lib/auth/session";
import { NewCourseForm } from "../_components/new-course-form";

export default async function NewCoursePage() {
  const session = await getSession();
  if (!session || !can(session.role, "article.create")) notFound();

  return (
    <div className="mx-auto w-full max-w-[640px] px-6 py-6">
      <header className="mb-5">
        <h1 className="text-[22px] font-bold tracking-tight text-fg">New course</h1>
        <p className="mt-1 text-[13px] text-fg-muted">
          Give the course a title and a short description. You can add articles after it is created.
        </p>
      </header>
      <NewCourseForm />
    </div>
  );
}
