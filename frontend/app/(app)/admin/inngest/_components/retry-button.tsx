"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { retryIngestJob, retryVideoJob } from "@/lib/inngest/retry";

export function RetryJobButton({
  kind,
  jobId,
  disabled,
}: {
  kind: "ingest" | "video";
  jobId: string;
  disabled: boolean;
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [err, setErr] = useState<string | null>(null);

  const onClick = () => {
    if (disabled || pending) return;
    if (!window.confirm(`Retry this ${kind} job? It resets the row to queued and resends the Inngest event.`)) {
      return;
    }
    startTransition(async () => {
      const result =
        kind === "ingest" ? await retryIngestJob(jobId) : await retryVideoJob(jobId);
      if (!result.ok) {
        setErr(humanize(result.error));
        return;
      }
      setErr(null);
      router.refresh();
    });
  };

  return (
    <div className="inline-flex flex-col items-end gap-0.5">
      <button
        type="button"
        onClick={onClick}
        disabled={disabled || pending}
        className="rounded-md border border-border bg-surface px-2.5 py-1 text-[12px] font-semibold text-fg hover:bg-surface-muted disabled:cursor-not-allowed disabled:opacity-50"
      >
        {pending ? "Retrying…" : "Retry"}
      </button>
      {err ? <span className="text-[11px] text-red-600 dark:text-red-400">{err}</span> : null}
    </div>
  );
}

function humanize(code: string): string {
  switch (code) {
    case "forbidden":
      return "Admin only.";
    case "not-found":
      return "Row not found.";
    case "not-terminal":
      return "Not retry-eligible (still running).";
    case "send-failed":
      return "Inngest refused the send.";
    default:
      return code;
  }
}
