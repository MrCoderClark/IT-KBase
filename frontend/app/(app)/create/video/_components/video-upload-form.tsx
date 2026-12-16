"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { CloudUpload, FileVideo, Loader2, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

type Category = { id: string; name: string };
type Tag = { id: string; name: string };

type State =
  | { phase: "idle" }
  | { phase: "presigning" }
  | { phase: "uploading"; percent: number }
  | { phase: "finalizing" }
  | { phase: "done"; slug: string }
  | { phase: "error"; message: string };

const fieldClass =
  "h-9 w-full rounded-lg border border-border bg-surface px-2.5 text-[13px] text-fg outline-none placeholder:text-fg-subtle focus-visible:border-accent focus-visible:ring-2 focus-visible:ring-accent-ring/40";

const ACCEPTED =
  ".mp4,.mov,.m4v,.mkv,.webm,.mpeg,.mpg,.avi,video/mp4,video/quicktime,video/x-matroska,video/webm,video/mpeg,video/x-msvideo";
const SOFT_CAP_BYTES = 5 * 1024 * 1024 * 1024;

export function VideoUploadForm({ categories, tags }: { categories: Category[]; tags: Tag[] }) {
  const router = useRouter();
  const [file, setFile] = useState<File | null>(null);
  const [title, setTitle] = useState("");
  const [summary, setSummary] = useState("");
  const [categoryId, setCategoryId] = useState("");
  const [selectedTags, setSelectedTags] = useState<Set<string>>(new Set());
  const [dragOver, setDragOver] = useState(false);
  const [state, setState] = useState<State>({ phase: "idle" });
  const inputRef = useRef<HTMLInputElement | null>(null);
  const xhrRef = useRef<XMLHttpRequest | null>(null);

  const busy = state.phase !== "idle" && state.phase !== "error" && state.phase !== "done";

  function onFilePicked(picked: File | undefined | null) {
    if (!picked) return;
    if (picked.size > SOFT_CAP_BYTES) {
      setState({ phase: "error", message: "That video is larger than 5 GB." });
      return;
    }
    setFile(picked);
    if (!title) setTitle(picked.name.replace(/\.[^.]+$/, ""));
    setState({ phase: "idle" });
  }

  function onDrop(e: React.DragEvent<HTMLLabelElement>) {
    e.preventDefault();
    setDragOver(false);
    onFilePicked(e.dataTransfer.files?.[0]);
  }

  function toggleTag(id: string) {
    setSelectedTags((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  function cancel() {
    xhrRef.current?.abort();
    xhrRef.current = null;
    setState({ phase: "idle" });
  }

  async function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!file || !title.trim() || busy) return;

    try {
      // 1. Presign
      setState({ phase: "presigning" });
      const presignRes = await fetch("/api/upload/presign?kind=video", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          fileName: file.name,
          contentType: file.type || "video/mp4",
          sizeBytes: file.size,
        }),
      });
      if (!presignRes.ok) {
        const err = await readError(presignRes);
        throw new Error(err);
      }
      const presign = (await presignRes.json()) as {
        key: string;
        headers: Record<string, string>;
      };

      // 2. Upload via XHR so we get progress events
      setState({ phase: "uploading", percent: 0 });
      await uploadWithProgress(file, presign.key, (percent) => {
        setState({ phase: "uploading", percent });
      });

      // 3. Create the Article + Video row
      setState({ phase: "finalizing" });
      const createRes = await fetch("/api/videos", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title: title.trim(),
          summary: summary.trim(),
          categoryId: categoryId || null,
          tagIds: Array.from(selectedTags),
          originalKey: presign.key,
          originalName: file.name,
          originalBytes: file.size,
          mimeType: file.type || "video/mp4",
        }),
      });
      if (!createRes.ok) {
        const err = await readError(createRes);
        throw new Error(err);
      }
      const created = (await createRes.json()) as { slug: string };
      setState({ phase: "done", slug: created.slug });
      router.push(`/kb/${created.slug}`);
    } catch (err) {
      const message = err instanceof Error ? err.message : "Upload failed.";
      setState({ phase: "error", message });
    }
  }

  async function uploadWithProgress(
    file: File,
    key: string,
    onProgress: (percent: number) => void,
  ): Promise<void> {
    return new Promise((resolve, reject) => {
      const xhr = new XMLHttpRequest();
      xhrRef.current = xhr;
      xhr.open("PUT", "/api/upload/object?kind=video", true);
      xhr.setRequestHeader("Content-Type", file.type || "video/mp4");
      xhr.setRequestHeader("x-tb-object-key", key);
      xhr.upload.onprogress = (e) => {
        if (e.lengthComputable) {
          const percent = Math.min(99, Math.round((e.loaded / e.total) * 100));
          onProgress(percent);
        }
      };
      xhr.onerror = () => reject(new Error("Network error while uploading."));
      xhr.onabort = () => reject(new Error("Upload cancelled."));
      xhr.onload = () => {
        if (xhr.status >= 200 && xhr.status < 300) {
          onProgress(100);
          resolve();
          return;
        }
        let message = "Upload failed.";
        try {
          const parsed = JSON.parse(xhr.responseText) as { error?: string };
          if (parsed?.error) message = parsed.error;
        } catch {
          // non-JSON body
        }
        reject(new Error(message));
      };
      xhr.send(file);
    });
  }

  return (
    <div className="mx-auto w-full max-w-[1000px] px-6 py-6">
      <header className="mb-5">
        <h1 className="text-[22px] font-bold tracking-tight text-fg">Upload a Video</h1>
        <p className="mt-1 text-[13px] text-fg-subtle">
          Drop a how-to recording here. We save the original and will transcode it to adaptive
          streaming in the next pass.
        </p>
      </header>

      <form onSubmit={onSubmit} className="grid gap-5 lg:grid-cols-[1fr_320px]">
        <section className="flex flex-col gap-4">
          <label
            onDragOver={(e) => {
              e.preventDefault();
              setDragOver(true);
            }}
            onDragLeave={() => setDragOver(false)}
            onDrop={onDrop}
            className={cn(
              "flex min-h-[200px] cursor-pointer flex-col items-center justify-center gap-2 rounded-xl border-2 border-dashed bg-surface p-6 text-center transition-colors",
              dragOver ? "border-accent bg-accent-soft/40" : "border-border hover:border-accent/50",
              file ? "border-success/40 bg-success-soft/30" : "",
            )}
          >
            {file ? (
              <>
                <FileVideo size={28} aria-hidden className="text-success-fg" />
                <div className="text-[14px] font-semibold text-fg">{file.name}</div>
                <div className="text-[12px] text-fg-muted">{formatBytes(file.size)}</div>
                <span className="mt-1 text-[12px] text-accent">Click or drop to replace</span>
              </>
            ) : (
              <>
                <CloudUpload size={28} aria-hidden className="text-fg-subtle" />
                <div className="text-[14px] font-semibold text-fg">Drop a video or click to pick</div>
                <div className="text-[12px] text-fg-muted">
                  MP4, MOV, M4V, MKV, WebM, MPEG/MPG, AVI — up to 5 GB
                </div>
              </>
            )}
            <input
              ref={inputRef}
              type="file"
              accept={ACCEPTED}
              className="sr-only"
              onChange={(e) => onFilePicked(e.target.files?.[0])}
            />
          </label>

          <div className="grid gap-3">
            <label className="grid gap-1 text-[12px] font-medium text-fg-muted">
              Title
              <input
                required
                maxLength={200}
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                className={fieldClass}
                placeholder="Onboarding: VPN Setup & Access Requests"
              />
            </label>
            <label className="grid gap-1 text-[12px] font-medium text-fg-muted">
              Summary
              <textarea
                rows={3}
                maxLength={500}
                value={summary}
                onChange={(e) => setSummary(e.target.value)}
                className="min-h-[72px] w-full rounded-lg border border-border bg-surface p-2.5 text-[13px] text-fg outline-none placeholder:text-fg-subtle focus-visible:border-accent focus-visible:ring-2 focus-visible:ring-accent-ring/40"
                placeholder="One or two sentences on what this video covers."
              />
            </label>
            <label className="grid gap-1 text-[12px] font-medium text-fg-muted">
              Category
              <select
                value={categoryId}
                onChange={(e) => setCategoryId(e.target.value)}
                className={fieldClass}
              >
                <option value="">— None —</option>
                {categories.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </label>
            <div className="grid gap-1 text-[12px] font-medium text-fg-muted">
              Tags
              <div className="flex flex-wrap gap-1.5 rounded-lg border border-border bg-surface p-2">
                {tags.length === 0 ? (
                  <span className="text-[12px] text-fg-subtle">No tags defined yet.</span>
                ) : (
                  tags.map((t) => {
                    const on = selectedTags.has(t.id);
                    return (
                      <button
                        type="button"
                        key={t.id}
                        onClick={() => toggleTag(t.id)}
                        className={cn(
                          "rounded-full border px-2.5 py-0.5 text-[11px] font-medium transition-colors",
                          on
                            ? "border-accent bg-accent-soft text-accent"
                            : "border-border bg-surface text-fg-muted hover:border-accent/40 hover:text-fg",
                        )}
                      >
                        {t.name}
                      </button>
                    );
                  })
                )}
              </div>
            </div>
          </div>
        </section>

        <aside className="flex flex-col gap-3">
          <div className="rounded-xl border border-border bg-surface p-4">
            <h2 className="text-[13px] font-semibold text-fg">Upload status</h2>
            <div className="mt-2 text-[12px] text-fg-muted">
              <StatusLine state={state} />
            </div>
            {state.phase === "uploading" ? (
              <>
                <div className="mt-3 h-1.5 w-full overflow-hidden rounded-full bg-surface-sunken">
                  <div
                    className="h-full bg-accent transition-[width] duration-200"
                    style={{ width: `${state.percent}%` }}
                  />
                </div>
                <div className="mt-1 text-right text-[11px] tabular-nums text-fg-muted">
                  {state.percent}%
                </div>
              </>
            ) : null}
            {state.phase === "error" ? (
              <p role="alert" className="mt-2 rounded-md border border-danger/30 bg-danger-soft/50 p-2 text-[12px] text-danger-fg">
                {state.message}
              </p>
            ) : null}
          </div>

          <div className="flex items-center gap-2">
            <Button
              type="submit"
              disabled={!file || title.trim().length < 2 || busy}
              className="bg-accent text-white hover:bg-accent-hover"
            >
              {busy ? (
                <>
                  <Loader2 size={14} aria-hidden className="animate-spin" />
                  Working…
                </>
              ) : (
                "Create video"
              )}
            </Button>
            {busy ? (
              <Button type="button" variant="ghost" onClick={cancel}>
                <X size={14} aria-hidden /> Cancel
              </Button>
            ) : null}
          </div>

          <p className="text-[11px] text-fg-subtle">
            Phase 1: the original file is served as-is. HLS transcode + captions land in phase 2.
          </p>
        </aside>
      </form>
    </div>
  );
}

function StatusLine({ state }: { state: State }) {
  switch (state.phase) {
    case "idle":
      return <span>Pick a video, fill in the title, then <b>Create video</b>.</span>;
    case "presigning":
      return <span>Reserving a spot in storage…</span>;
    case "uploading":
      return <span>Uploading {state.percent}%…</span>;
    case "finalizing":
      return <span>Writing the article…</span>;
    case "done":
      return <span>Done. Opening <b>{state.slug}</b>…</span>;
    case "error":
      return <span className="text-danger-fg">{state.message}</span>;
  }
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
  return `${(bytes / 1024 / 1024 / 1024).toFixed(2)} GB`;
}

async function readError(res: Response): Promise<string> {
  try {
    const body = (await res.json()) as { error?: string };
    return body?.error || `Request failed with ${res.status}.`;
  } catch {
    return `Request failed with ${res.status}.`;
  }
}
