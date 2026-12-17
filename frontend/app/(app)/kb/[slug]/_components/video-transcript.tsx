"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { FileText, Loader2 } from "lucide-react";

type Cue = { start: number; end: number; text: string };

/**
 * Transcript panel. Fetches the VTT served through the segment proxy, parses it
 * into cues, and renders a timestamped, click-to-seek list. Highlights the cue
 * that matches the player's current time.
 *
 * Finds the player via `[data-tb-video="{videoId}"]` — avoids ref prop-drilling
 * through the server-rendered article view.
 */
export function VideoTranscript({ videoId }: { videoId: string }) {
  const [state, setState] = useState<"loading" | "ready" | "empty" | "error">("loading");
  const [cues, setCues] = useState<Cue[]>([]);
  const [activeIndex, setActiveIndex] = useState<number>(-1);
  const scrollRef = useRef<HTMLDivElement | null>(null);

  const url = `/api/videos/${videoId}/segment/transcript/en.vtt`;

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const response = await fetch(url, { cache: "no-store" });
        if (!response.ok) {
          setState(response.status === 404 ? "empty" : "error");
          return;
        }
        const text = await response.text();
        if (cancelled) return;
        const parsed = parseVtt(text);
        setCues(parsed);
        setState(parsed.length === 0 ? "empty" : "ready");
      } catch {
        if (!cancelled) setState("error");
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [url]);

  const findVideo = useCallback((): HTMLVideoElement | null => {
    if (typeof document === "undefined") return null;
    return document.querySelector<HTMLVideoElement>(`video[data-tb-video="${videoId}"]`);
  }, [videoId]);

  useEffect(() => {
    if (state !== "ready") return;
    const video = findVideo();
    if (!video) return;
    const onTime = () => {
      const t = video.currentTime;
      const idx = cues.findIndex((cue) => t >= cue.start && t < cue.end);
      setActiveIndex(idx);
    };
    video.addEventListener("timeupdate", onTime);
    onTime();
    return () => video.removeEventListener("timeupdate", onTime);
  }, [cues, state, findVideo]);

  // Keep the active cue in view (centered-ish).
  useEffect(() => {
    if (activeIndex < 0) return;
    const container = scrollRef.current;
    if (!container) return;
    const el = container.querySelector<HTMLButtonElement>(`[data-cue="${activeIndex}"]`);
    if (!el) return;
    const top = el.offsetTop - container.clientHeight / 2 + el.clientHeight / 2;
    container.scrollTo({ top, behavior: "smooth" });
  }, [activeIndex]);

  const seek = useCallback(
    (seconds: number) => {
      const video = findVideo();
      if (!video) return;
      video.currentTime = seconds;
      if (video.paused) void video.play().catch(() => {});
    },
    [findVideo],
  );

  const header = useMemo(
    () => (
      <div className="flex items-center justify-between">
        <h2 className="flex items-center gap-2 text-[13px] font-semibold uppercase tracking-wide text-fg-muted">
          <FileText size={14} aria-hidden /> Transcript
        </h2>
        {state === "ready" ? (
          <span className="text-[11px] text-fg-subtle">{cues.length} cues</span>
        ) : null}
      </div>
    ),
    [cues.length, state],
  );

  return (
    <section className="rounded-xl border border-border bg-surface p-5">
      {header}
      {state === "loading" ? (
        <div className="mt-4 flex items-center gap-2 text-[12px] text-fg-muted">
          <Loader2 size={14} aria-hidden className="animate-spin" /> Loading transcript…
        </div>
      ) : null}
      {state === "empty" ? (
        <p className="mt-2 text-[13px] text-fg-muted">
          No transcript is available for this video yet.
        </p>
      ) : null}
      {state === "error" ? (
        <p className="mt-2 text-[13px] text-fg-muted">The transcript could not be loaded.</p>
      ) : null}
      {state === "ready" ? (
        <div
          ref={scrollRef}
          className="mt-3 max-h-[360px] overflow-y-auto rounded-lg border border-border/60"
        >
          <ul className="divide-y divide-border/60 text-[13px]">
            {cues.map((cue, i) => (
              <li key={i}>
                <button
                  type="button"
                  data-cue={i}
                  onClick={() => seek(cue.start)}
                  className={`flex w-full gap-3 px-3 py-2 text-left transition-colors hover:bg-canvas ${
                    i === activeIndex ? "bg-accent/5" : ""
                  }`}
                >
                  <span className="shrink-0 font-mono text-[11px] text-fg-subtle tabular-nums">
                    {formatTimestamp(cue.start)}
                  </span>
                  <span
                    className={`text-fg ${
                      i === activeIndex ? "font-medium" : ""
                    }`}
                  >
                    {cue.text}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </section>
  );
}

function formatTimestamp(seconds: number): string {
  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  const s = Math.floor(seconds % 60);
  if (h > 0) return `${h}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
  return `${m}:${String(s).padStart(2, "0")}`;
}

/** Minimal WebVTT parser — handles the format our Python writer emits. */
function parseVtt(text: string): Cue[] {
  const lines = text.replace(/\r\n?/g, "\n").split("\n");
  const cues: Cue[] = [];
  let i = 0;
  // Skip the WEBVTT header.
  if (lines[i]?.startsWith("WEBVTT")) {
    i++;
    while (i < lines.length && lines[i]?.trim() !== "") i++;
  }
  while (i < lines.length) {
    while (i < lines.length && lines[i]?.trim() === "") i++;
    if (i >= lines.length) break;
    // optional cue id line (digits or label without an arrow)
    if (lines[i] && !lines[i]!.includes("-->")) i++;
    const timing = lines[i];
    if (!timing || !timing.includes("-->")) {
      i++;
      continue;
    }
    i++;
    const [startStr, endStr] = timing.split("-->").map((s) => s.trim());
    const start = parseTimestamp(startStr ?? "");
    const end = parseTimestamp(endStr ?? "");
    const textLines: string[] = [];
    while (i < lines.length && lines[i]?.trim() !== "") {
      textLines.push(lines[i]!);
      i++;
    }
    const cueText = textLines.join(" ").trim();
    if (cueText) cues.push({ start, end, text: cueText });
  }
  return cues;
}

function parseTimestamp(value: string): number {
  // "HH:MM:SS.mmm" or "MM:SS.mmm"
  const parts = value.split(":");
  if (parts.length === 3) {
    const [h, m, s] = parts;
    return Number(h) * 3600 + Number(m) * 60 + Number(s);
  }
  if (parts.length === 2) {
    const [m, s] = parts;
    return Number(m) * 60 + Number(s);
  }
  return Number(value) || 0;
}
