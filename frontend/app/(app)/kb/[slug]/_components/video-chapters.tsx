"use client";

import { useCallback, useState, useTransition } from "react";
import { ListVideo, Pencil, Plus, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { saveVideoChapters, type Chapter } from "@/lib/videos/chapters";

/**
 * Click-to-seek chapters panel. Finds the player via the `data-tb-video`
 * attribute the VideoPlayer renders — same pattern as VideoTranscript.
 * Authors / admins get an "Edit chapters" dialog for manual tweaks.
 */
export function VideoChapters({
  videoId,
  chapters,
  canEdit,
}: {
  videoId: string;
  chapters: Chapter[];
  canEdit: boolean;
}) {
  const [editing, setEditing] = useState(false);

  const seek = useCallback(
    (seconds: number) => {
      if (typeof document === "undefined") return;
      const video = document.querySelector<HTMLVideoElement>(
        `video[data-tb-video="${videoId}"]`,
      );
      if (!video) return;
      video.currentTime = seconds;
      if (video.paused) void video.play().catch(() => {});
    },
    [videoId],
  );

  return (
    <section className="rounded-xl border border-border bg-surface p-5">
      <div className="flex items-center justify-between gap-2">
        <h2 className="flex items-center gap-2 text-[13px] font-semibold uppercase tracking-wide text-fg-muted">
          <ListVideo size={14} aria-hidden /> Chapters
          <span className="font-mono text-[11px] font-normal tabular-nums text-fg-subtle">
            {chapters.length}
          </span>
        </h2>
        {canEdit ? (
          <button
            type="button"
            onClick={() => setEditing(true)}
            className="inline-flex items-center gap-1 text-[12px] font-medium text-fg-muted hover:text-accent"
          >
            <Pencil size={12} aria-hidden /> Edit
          </button>
        ) : null}
      </div>

      {chapters.length === 0 ? (
        <p className="mt-3 text-[13px] text-fg-muted">
          No chapters yet.{canEdit ? " Add one with Edit." : ""}
        </p>
      ) : (
        <ol className="mt-3 divide-y divide-border/60 overflow-hidden rounded-lg border border-border/60">
          {chapters.map((c, i) => (
            <li key={i}>
              <button
                type="button"
                onClick={() => seek(c.t)}
                className="flex w-full gap-3 px-3 py-2 text-left transition-colors hover:bg-canvas"
              >
                <span className="shrink-0 font-mono text-[11px] text-fg-subtle tabular-nums">
                  {formatTimestamp(c.t)}
                </span>
                <span className="text-[13px] text-fg">{c.title}</span>
              </button>
            </li>
          ))}
        </ol>
      )}

      {editing ? (
        <ChaptersEditor
          videoId={videoId}
          initial={chapters}
          onClose={() => setEditing(false)}
        />
      ) : null}
    </section>
  );
}

function ChaptersEditor({
  videoId,
  initial,
  onClose,
}: {
  videoId: string;
  initial: Chapter[];
  onClose: () => void;
}) {
  const [rows, setRows] = useState<Chapter[]>(() =>
    initial.length > 0 ? initial.map((c) => ({ ...c })) : [{ t: 0, title: "" }],
  );
  const [error, setError] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  const addRow = () => {
    const lastT = rows.length > 0 ? rows[rows.length - 1]!.t : 0;
    setRows([...rows, { t: lastT + 30, title: "" }]);
  };

  const removeRow = (idx: number) => {
    setRows(rows.filter((_, i) => i !== idx));
  };

  const setTime = (idx: number, value: string) => {
    const seconds = parseTimestamp(value);
    setRows(rows.map((r, i) => (i === idx ? { ...r, t: seconds } : r)));
  };
  const setTitle = (idx: number, value: string) => {
    setRows(rows.map((r, i) => (i === idx ? { ...r, title: value } : r)));
  };

  const save = () => {
    setError(null);
    startTransition(async () => {
      const result = await saveVideoChapters(videoId, rows);
      if (!result.ok) {
        setError(result.error);
        return;
      }
      onClose();
    });
  };

  return (
    <Dialog open onOpenChange={(open) => (open ? null : onClose())}>
      <DialogContent className="max-w-xl">
        <DialogHeader>
          <DialogTitle>Edit chapters</DialogTitle>
        </DialogHeader>
        <div className="flex flex-col gap-2">
          <div className="grid grid-cols-[88px_1fr_28px] items-center gap-2 text-[11px] font-medium uppercase tracking-wide text-fg-subtle">
            <span>Time</span>
            <span>Title</span>
            <span />
          </div>
          <ol className="flex max-h-[320px] flex-col gap-2 overflow-y-auto">
            {rows.map((row, idx) => (
              <li key={idx} className="grid grid-cols-[88px_1fr_28px] items-center gap-2">
                <input
                  value={formatTimestamp(row.t)}
                  onChange={(e) => setTime(idx, e.target.value)}
                  placeholder="mm:ss"
                  className="h-8 w-full rounded-md border border-border bg-canvas px-2 text-center font-mono text-[12px] text-fg outline-none focus:border-accent"
                />
                <input
                  value={row.title}
                  onChange={(e) => setTitle(idx, e.target.value)}
                  placeholder="Chapter title"
                  maxLength={120}
                  className="h-8 w-full rounded-md border border-border bg-canvas px-2 text-[13px] text-fg outline-none focus:border-accent"
                />
                <button
                  type="button"
                  onClick={() => removeRow(idx)}
                  aria-label="Remove row"
                  className="inline-flex size-7 items-center justify-center rounded-md text-fg-muted hover:bg-canvas hover:text-danger"
                >
                  <Trash2 size={13} aria-hidden />
                </button>
              </li>
            ))}
          </ol>
          <button
            type="button"
            onClick={addRow}
            className="inline-flex items-center gap-1 self-start text-[12px] font-medium text-fg-muted hover:text-accent"
          >
            <Plus size={12} aria-hidden /> Add chapter
          </button>
          {error ? <p className="text-[12px] text-danger">{error}</p> : null}
        </div>
        <div className="mt-2 flex items-center justify-end gap-2">
          <Button variant="ghost" size="sm" onClick={onClose} disabled={isPending}>
            Cancel
          </Button>
          <Button size="sm" onClick={save} disabled={isPending}>
            {isPending ? "Saving…" : "Save chapters"}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

function formatTimestamp(seconds: number): string {
  const safe = Math.max(0, Math.floor(seconds));
  const h = Math.floor(safe / 3600);
  const m = Math.floor((safe % 3600) / 60);
  const s = safe % 60;
  if (h > 0) return `${h}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
  return `${m}:${String(s).padStart(2, "0")}`;
}

/** Parse "H:MM:SS" / "MM:SS" / "SS" / "90s" into seconds. */
function parseTimestamp(value: string): number {
  const raw = value.trim().replace(/s$/i, "");
  if (!raw) return 0;
  const parts = raw.split(":").map((p) => Number(p));
  if (parts.some((p) => Number.isNaN(p))) return 0;
  if (parts.length === 3) return parts[0]! * 3600 + parts[1]! * 60 + parts[2]!;
  if (parts.length === 2) return parts[0]! * 60 + parts[1]!;
  return parts[0] ?? 0;
}
