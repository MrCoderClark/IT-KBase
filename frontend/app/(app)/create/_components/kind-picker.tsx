"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { FileText, Video as VideoIcon } from "lucide-react";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";

const STORAGE_KEY = "techbase.create.defaultKind";

/**
 * Opens on first visit to /create (and anytime /create is loaded without
 * ?kind=article). Lets the author pick Article or Video. The choice is stored
 * in localStorage so a repeat visit from the sidebar's "New Article" link
 * skips the modal for that kind; a small "Change kind" link in the header
 * brings it back.
 */
export function CreateKindPicker({ autoOpen }: { autoOpen: boolean }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);

  useEffect(() => {
    if (!autoOpen) return;
    const stored = typeof window !== "undefined" ? window.localStorage.getItem(STORAGE_KEY) : null;
    if (stored === "article") return; // user already chose; land on the article editor
    setOpen(true);
  }, [autoOpen]);

  const choose = (kind: "article" | "video") => {
    try {
      window.localStorage.setItem(STORAGE_KEY, kind);
    } catch {
      // storage disabled; fine
    }
    if (kind === "video") {
      router.push("/create/video");
      return;
    }
    setOpen(false);
  };

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogContent className="sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>What are you creating?</DialogTitle>
          <DialogDescription>
            Pick an article for written runbooks, or a video for how-to recordings.
          </DialogDescription>
        </DialogHeader>
        <div className="grid gap-3 sm:grid-cols-2">
          <KindCard
            onClick={() => choose("article")}
            icon={<FileText size={22} aria-hidden />}
            title="Article"
            description="Steps, callouts, code — the standard runbook format."
            tone="accent"
          />
          <KindCard
            onClick={() => choose("video")}
            icon={<VideoIcon size={22} aria-hidden />}
            title="Video"
            description="Upload a how-to recording; we transcode and caption it."
            tone="warning"
          />
        </div>
        <div className="mt-1 flex justify-end">
          <DialogClose render={<Button type="button" variant="ghost" size="sm" />}>Cancel</DialogClose>
        </div>
      </DialogContent>
    </Dialog>
  );
}

function KindCard({
  onClick,
  icon,
  title,
  description,
  tone,
}: {
  onClick: () => void;
  icon: React.ReactNode;
  title: string;
  description: string;
  tone: "accent" | "warning";
}) {
  const toneClass =
    tone === "accent"
      ? "bg-accent-soft text-accent"
      : "bg-warning-soft text-warning-fg";
  return (
    <button
      type="button"
      onClick={onClick}
      className="group flex flex-col gap-3 rounded-xl border border-border bg-surface p-4 text-left transition-all hover:border-accent/40 hover:shadow-[0_1px_2px_rgba(15,23,42,.06),0_8px_24px_rgba(15,23,42,.08)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-ring/50"
    >
      <span
        className={`inline-flex size-10 items-center justify-center rounded-lg ${toneClass}`}
        aria-hidden
      >
        {icon}
      </span>
      <div>
        <div className="text-[15px] font-semibold text-fg">{title}</div>
        <p className="mt-1 text-[13px] leading-5 text-fg-muted">{description}</p>
      </div>
      <span className="mt-auto text-[12px] font-medium text-accent group-hover:text-accent-hover">
        Create {title.toLowerCase()} →
      </span>
    </button>
  );
}

/** Small link rendered in the editor header to re-open the picker. */
export function ChangeKindLink() {
  return (
    <Link
      href="/create"
      onClick={() => {
        try {
          window.localStorage.removeItem(STORAGE_KEY);
        } catch {
          // storage disabled; fine
        }
      }}
      className="text-[12px] font-medium text-fg-muted underline-offset-2 hover:text-accent hover:underline"
    >
      Change kind
    </Link>
  );
}
