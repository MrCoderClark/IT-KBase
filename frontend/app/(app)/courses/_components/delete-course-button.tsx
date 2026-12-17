"use client";

import { useRouter } from "next/navigation";
import { useTransition } from "react";
import { Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { deleteCourse } from "@/lib/courses/actions";

export function DeleteCourseButton({
  courseId,
  courseTitle,
}: {
  courseId: string;
  courseTitle: string;
}) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();

  const onClick = () => {
    if (!confirm(`Delete course “${courseTitle}”? Items are removed from the course only; the underlying articles stay.`)) return;
    startTransition(async () => {
      const result = await deleteCourse(courseId);
      if (!result.ok) {
        alert(result.error);
        return;
      }
      router.push("/courses");
      router.refresh();
    });
  };

  return (
    <Button
      variant="outline"
      size="sm"
      onClick={onClick}
      disabled={isPending}
      className="text-danger hover:text-danger"
    >
      <Trash2 size={14} aria-hidden /> {isPending ? "Deleting…" : "Delete"}
    </Button>
  );
}
