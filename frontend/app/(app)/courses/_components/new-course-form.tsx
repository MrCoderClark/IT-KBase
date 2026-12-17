"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { Button } from "@/components/ui/button";
import { createCourse } from "@/lib/courses/actions";

export function NewCourseForm() {
  const router = useRouter();
  const [title, setTitle] = useState("");
  const [slug, setSlug] = useState("");
  const [description, setDescription] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  const submit = (event: React.FormEvent) => {
    event.preventDefault();
    setError(null);
    startTransition(async () => {
      const result = await createCourse({ title, slug: slug || undefined, description: description || undefined });
      if (!result.ok) {
        setError(result.error);
        return;
      }
      router.push(`/courses/${result.data.slug}`);
      router.refresh();
    });
  };

  return (
    <form onSubmit={submit} className="flex flex-col gap-4 rounded-xl border border-border bg-surface p-5">
      <Field label="Title" htmlFor="course-title">
        <input
          id="course-title"
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          required
          autoFocus
          maxLength={120}
          className="h-9 w-full rounded-md border border-border bg-canvas px-3 text-[14px] text-fg outline-none focus:border-accent"
        />
      </Field>
      <Field
        label="Slug (optional)"
        htmlFor="course-slug"
        hint="Lowercase letters, numbers, and dashes only. Defaults to a slug of the title."
      >
        <input
          id="course-slug"
          value={slug}
          onChange={(e) => setSlug(e.target.value)}
          maxLength={80}
          placeholder="windows-11-onboarding"
          className="h-9 w-full rounded-md border border-border bg-canvas px-3 font-mono text-[13px] text-fg outline-none focus:border-accent"
        />
      </Field>
      <Field label="Description (optional)" htmlFor="course-desc">
        <textarea
          id="course-desc"
          value={description}
          onChange={(e) => setDescription(e.target.value)}
          rows={3}
          maxLength={500}
          className="w-full rounded-md border border-border bg-canvas px-3 py-2 text-[14px] text-fg outline-none focus:border-accent"
        />
      </Field>
      {error ? <p className="text-[12px] text-danger">{error}</p> : null}
      <div className="flex items-center justify-end gap-2">
        <Button type="button" variant="outline" onClick={() => router.back()} disabled={isPending}>
          Cancel
        </Button>
        <Button type="submit" disabled={isPending || !title.trim()}>
          {isPending ? "Creating…" : "Create course"}
        </Button>
      </div>
    </form>
  );
}

function Field({
  label,
  htmlFor,
  hint,
  children,
}: {
  label: string;
  htmlFor: string;
  hint?: string;
  children: React.ReactNode;
}) {
  return (
    <div className="flex flex-col gap-1">
      <label htmlFor={htmlFor} className="text-[12px] font-medium text-fg-muted">
        {label}
      </label>
      {children}
      {hint ? <p className="text-[11px] text-fg-subtle">{hint}</p> : null}
    </div>
  );
}
