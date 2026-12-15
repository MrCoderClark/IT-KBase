"use client";

import { useState } from "react";
import { Check, Copy, Loader2 } from "lucide-react";
import { getSnippetCopyText } from "@/lib/actions/copy-snippet";
import { cn } from "@/lib/utils";

type State = "idle" | "loading" | "copied" | "error";

/**
 * Copy the full snippet payload to the clipboard. Fetches on click so the list
 * query stays light — 200 rows × full file contents would bloat the response.
 */
export function CopySnippetButton({
  slug,
  title,
  variant = "icon",
  className,
}: {
  slug: string;
  title: string;
  variant?: "icon" | "button";
  className?: string;
}) {
  const [state, setState] = useState<State>("idle");

  async function onClick(e: React.MouseEvent) {
    // Guard against triggering the parent <tr>'s navigation / link behavior.
    e.preventDefault();
    e.stopPropagation();
    if (state === "loading") return;

    setState("loading");
    try {
      const text = await getSnippetCopyText(slug);
      if (text === null) {
        setState("error");
      } else {
        await navigator.clipboard.writeText(text);
        setState("copied");
      }
    } catch {
      setState("error");
    }
    window.setTimeout(() => setState("idle"), 1500);
  }

  const label =
    state === "copied"
      ? `Copied ${title}`
      : state === "error"
        ? "Copy failed"
        : state === "loading"
          ? `Copying ${title}…`
          : `Copy ${title}`;

  if (variant === "button") {
    return (
      <button
        type="button"
        onClick={onClick}
        aria-label={label}
        title={label}
        className={cn(
          "inline-flex items-center gap-1.5 rounded-lg border border-border bg-surface px-3 py-1.5 text-[12.5px] font-semibold text-fg hover:bg-surface-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-ring/40",
          state === "copied" && "border-emerald-500/40 text-emerald-700",
          state === "error" && "border-danger/60 text-danger",
          className,
        )}
      >
        {state === "copied" ? (
          <Check size={14} aria-hidden />
        ) : state === "loading" ? (
          <Loader2 size={14} className="animate-spin" aria-hidden />
        ) : (
          <Copy size={14} aria-hidden />
        )}
        {state === "copied" ? "Copied" : "Copy"}
      </button>
    );
  }

  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={label}
      title={label}
      className={cn(
        "inline-flex h-7 w-7 items-center justify-center rounded-md text-fg-subtle transition-colors hover:bg-surface-muted hover:text-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-ring/40",
        state === "copied" && "text-emerald-600",
        state === "error" && "text-danger",
        className,
      )}
    >
      {state === "copied" ? (
        <Check size={14} aria-hidden />
      ) : state === "loading" ? (
        <Loader2 size={14} className="animate-spin" aria-hidden />
      ) : (
        <Copy size={14} aria-hidden />
      )}
    </button>
  );
}
