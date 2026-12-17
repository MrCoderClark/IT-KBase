"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState, useTransition } from "react";
import { ArrowDown, ArrowUp, Plus, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  addCourseItem,
  moveCourseItem,
  removeCourseItem,
} from "@/lib/courses/actions";

export const CourseItemsEditor = {
  RowControls,
  AddButton,
};

function RowControls({
  itemId,
  canMoveUp,
  canMoveDown,
}: {
  itemId: string;
  canMoveUp: boolean;
  canMoveDown: boolean;
}) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();

  const call = (fn: () => Promise<{ ok: boolean; error?: string } | { ok: true }>) => {
    startTransition(async () => {
      const result = await fn();
      if ("error" in result && result.error) alert(result.error);
      router.refresh();
    });
  };

  return (
    <div className="flex shrink-0 items-center gap-1">
      <IconButton
        label="Move up"
        onClick={() => call(() => moveCourseItem(itemId, "up"))}
        disabled={!canMoveUp || isPending}
      >
        <ArrowUp size={14} aria-hidden />
      </IconButton>
      <IconButton
        label="Move down"
        onClick={() => call(() => moveCourseItem(itemId, "down"))}
        disabled={!canMoveDown || isPending}
      >
        <ArrowDown size={14} aria-hidden />
      </IconButton>
      <IconButton
        label="Remove"
        destructive
        onClick={() => {
          if (!confirm("Remove this item from the course?")) return;
          call(() => removeCourseItem(itemId));
        }}
        disabled={isPending}
      >
        <Trash2 size={14} aria-hidden />
      </IconButton>
    </div>
  );
}

function IconButton({
  label,
  children,
  destructive = false,
  ...rest
}: {
  label: string;
  children: React.ReactNode;
  destructive?: boolean;
} & React.ButtonHTMLAttributes<HTMLButtonElement>) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      className={`inline-flex size-7 items-center justify-center rounded-md text-fg-muted transition-colors enabled:hover:bg-canvas enabled:hover:text-fg disabled:opacity-40 ${
        destructive ? "enabled:hover:text-danger" : ""
      }`}
      {...rest}
    >
      {children}
    </button>
  );
}

type AddableArticle = { id: string; slug: string; title: string; kind: "article" | "video" };

function AddButton({ courseId }: { courseId: string }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<AddableArticle[]>([]);
  const [loading, setLoading] = useState(false);
  const [isPending, startTransition] = useTransition();

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    setLoading(true);
    const t = setTimeout(async () => {
      try {
        const response = await fetch(
          `/api/courses/addable?courseId=${encodeURIComponent(courseId)}&q=${encodeURIComponent(query)}`,
        );
        if (!response.ok) throw new Error("fetch failed");
        const data = (await response.json()) as AddableArticle[];
        if (!cancelled) setResults(data);
      } catch {
        if (!cancelled) setResults([]);
      } finally {
        if (!cancelled) setLoading(false);
      }
    }, 150);
    return () => {
      cancelled = true;
      clearTimeout(t);
    };
  }, [query, courseId, open]);

  const add = (articleId: string) => {
    startTransition(async () => {
      const result = await addCourseItem(courseId, articleId);
      if (!result.ok) {
        alert(result.error);
        return;
      }
      setResults((prev) => prev.filter((r) => r.id !== articleId));
      router.refresh();
    });
  };

  return (
    <>
      <Button size="sm" variant="outline" onClick={() => setOpen(true)}>
        <Plus size={14} aria-hidden /> Add item
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-w-xl">
          <DialogHeader>
            <DialogTitle>Add item</DialogTitle>
          </DialogHeader>
          <div className="flex flex-col gap-3">
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search articles by title…"
              autoFocus
              className="h-9 w-full rounded-md border border-border bg-canvas px-3 text-[14px] text-fg outline-none focus:border-accent"
            />
            <div className="max-h-[320px] overflow-y-auto rounded-lg border border-border/60">
              {loading ? (
                <p className="px-3 py-6 text-center text-[12px] text-fg-muted">Searching…</p>
              ) : results.length === 0 ? (
                <p className="px-3 py-6 text-center text-[12px] text-fg-muted">
                  No articles match.
                </p>
              ) : (
                <ul className="divide-y divide-border/60 text-[13px]">
                  {results.map((article) => (
                    <li key={article.id}>
                      <button
                        type="button"
                        disabled={isPending}
                        onClick={() => add(article.id)}
                        className="flex w-full items-center gap-2 px-3 py-2 text-left transition-colors hover:bg-canvas disabled:opacity-50"
                      >
                        <span className="shrink-0 rounded px-1.5 py-0.5 text-[10px] font-medium uppercase tracking-wide text-fg-subtle ring-1 ring-border">
                          {article.kind}
                        </span>
                        <span className="min-w-0 flex-1 truncate text-fg">{article.title}</span>
                        <Plus size={14} aria-hidden className="shrink-0 text-fg-subtle" />
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}
