"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { Button } from "@/components/ui/button";
import { deleteVideoComment, postVideoComment } from "@/lib/videos/engagement";

/** Top-level compose box for a video. */
export function VideoCommentCompose({ videoId }: { videoId: string }) {
  const router = useRouter();
  const [body, setBody] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  const submit = (event: React.FormEvent) => {
    event.preventDefault();
    const trimmed = body.trim();
    if (!trimmed) return;
    setError(null);
    startTransition(async () => {
      const result = await postVideoComment({ videoId, body: trimmed });
      if (!result.ok) {
        setError(result.error);
        return;
      }
      setBody("");
      router.refresh();
    });
  };

  return (
    <form onSubmit={submit} className="flex flex-col gap-2">
      <textarea
        value={body}
        onChange={(e) => setBody(e.target.value)}
        placeholder="Write a comment…"
        rows={3}
        maxLength={4000}
        className="w-full resize-y rounded-md border border-border bg-canvas px-3 py-2 text-[14px] text-fg outline-none focus:border-accent"
      />
      {error ? <p className="text-[12px] text-danger">{error}</p> : null}
      <div className="flex items-center justify-end">
        <Button type="submit" size="sm" disabled={isPending || !body.trim()}>
          {isPending ? "Posting…" : "Post comment"}
        </Button>
      </div>
    </form>
  );
}

/** Reply affordance: inline "Reply" link that reveals a compose box. */
export function VideoCommentReply({
  videoId,
  parentId,
}: {
  videoId: string;
  parentId: string;
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [body, setBody] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  if (!open) {
    return (
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="text-[12px] font-medium text-fg-muted hover:text-accent"
      >
        Reply
      </button>
    );
  }

  const submit = (event: React.FormEvent) => {
    event.preventDefault();
    const trimmed = body.trim();
    if (!trimmed) return;
    setError(null);
    startTransition(async () => {
      const result = await postVideoComment({ videoId, body: trimmed, parentId });
      if (!result.ok) {
        setError(result.error);
        return;
      }
      setBody("");
      setOpen(false);
      router.refresh();
    });
  };

  return (
    <form onSubmit={submit} className="mt-2 flex w-full flex-col gap-2">
      <textarea
        value={body}
        onChange={(e) => setBody(e.target.value)}
        autoFocus
        placeholder="Write a reply…"
        rows={2}
        maxLength={4000}
        className="w-full resize-y rounded-md border border-border bg-canvas px-3 py-2 text-[13px] text-fg outline-none focus:border-accent"
      />
      {error ? <p className="text-[12px] text-danger">{error}</p> : null}
      <div className="flex items-center justify-end gap-2">
        <Button
          type="button"
          size="sm"
          variant="ghost"
          disabled={isPending}
          onClick={() => {
            setOpen(false);
            setBody("");
            setError(null);
          }}
        >
          Cancel
        </Button>
        <Button type="submit" size="sm" disabled={isPending || !body.trim()}>
          {isPending ? "Posting…" : "Reply"}
        </Button>
      </div>
    </form>
  );
}

/** Soft-delete affordance (author or admin). */
export function VideoCommentDelete({ commentId }: { commentId: string }) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();

  const onClick = () => {
    if (!confirm("Delete this comment? It will show as [deleted] to other readers.")) return;
    startTransition(async () => {
      const result = await deleteVideoComment(commentId);
      if (!result.ok) {
        alert(result.error);
        return;
      }
      router.refresh();
    });
  };

  return (
    <button
      type="button"
      onClick={onClick}
      disabled={isPending}
      className="text-[12px] font-medium text-fg-muted hover:text-danger disabled:opacity-50"
    >
      {isPending ? "Deleting…" : "Delete"}
    </button>
  );
}
