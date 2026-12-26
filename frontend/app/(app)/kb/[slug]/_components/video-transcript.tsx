"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Check, Copy, Pencil } from "lucide-react";
import { formatDuration } from "@/lib/kb/home";
import { groupCues, parseVtt, type Cue } from "@/lib/video/vtt";
import type { Chapter } from "@/lib/videos/chapters";
import { cn } from "@/lib/utils";
import { ChaptersEditor } from "./video-chapters";

type State = "loading" | "ready" | "empty" | "error";

const MESSAGE: Record<Exclude<State, "ready">, string> = {
  loading: "Loading transcript…",
  empty: "No transcript was generated. The audio may be silent, or the transcriber was unavailable.",
  error: "The transcript could not be loaded. Reload the page to try again.",
};

/**
 * Transcript beside the player, split by chapter. Highlights the line being
 * spoken, and a click on a line or chapter jumps to it.
 *
 * Finds the player via `[data-tb-video="{videoId}"]`, which avoids passing a
 * ref through the server-rendered article view.
 */
export function VideoTranscript({
  videoId,
  hasCaptions,
  chapters,
  canEditChapters,
}: {
  videoId: string;
  hasCaptions: boolean;
  chapters: Chapter[];
  canEditChapters: boolean;
}) {
  const [state, setState] = useState<State>(hasCaptions ? "loading" : "empty");
  const [cues, setCues] = useState<Cue[]>([]);
  const [activeStart, setActiveStart] = useState<number | null>(null);
  const [query, setQuery] = useState("");
  const [copied, setCopied] = useState(false);
  const [editing, setEditing] = useState(false);
  const scrollRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!hasCaptions) return;
    const controller = new AbortController();
    fetch(`/api/videos/${videoId}/segment/transcript/en.vtt`, { cache: "no-store", signal: controller.signal })
      .then(async (response) => {
        if (!response.ok) {
          setState(response.status === 404 ? "empty" : "error");
          return;
        }
        const parsed = parseVtt(await response.text());
        setCues(parsed);
        setState(parsed.length === 0 ? "empty" : "ready");
      })
      .catch(() => {
        if (!controller.signal.aborted) setState("error");
      });
    return () => controller.abort();
  }, [hasCaptions, videoId]);

  const findVideo = useCallback(
    () => document.querySelector<HTMLVideoElement>(`video[data-tb-video="${videoId}"]`),
    [videoId],
  );

  useEffect(() => {
    const video = findVideo();
    if (state !== "ready" || !video) return;
    const onTime = () => {
      const time = video.currentTime;
      setActiveStart(cues.find((cue) => time >= cue.start && time < cue.end)?.start ?? null);
    };
    video.addEventListener("timeupdate", onTime);
    return () => video.removeEventListener("timeupdate", onTime);
  }, [cues, state, findVideo]);

  // Follow along, but scroll only this panel and never while someone is searching.
  useEffect(() => {
    const container = scrollRef.current;
    if (activeStart === null || query || !container) return;
    const line = container.querySelector<HTMLElement>('[aria-current="true"]');
    if (!line) return;
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    container.scrollTo({
      top: line.offsetTop - container.clientHeight / 2 + line.clientHeight / 2,
      behavior: reduced ? "auto" : "smooth",
    });
  }, [activeStart, query]);

  function seek(seconds: number) {
    const video = findVideo();
    if (!video) return;
    video.currentTime = seconds;
    if (video.paused) void video.play().catch(() => {});
  }

  async function copy() {
    try {
      await navigator.clipboard.writeText(cues.map((cue) => cue.text).join("\n"));
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      /* clipboard unavailable */
    }
  }

  const groups = useMemo(() => {
    const needle = query.trim().toLowerCase();
    const grouped = groupCues(cues, chapters);
    if (!needle) return grouped;
    return grouped
      .map((group) => ({ ...group, cues: group.cues.filter((cue) => cue.text.toLowerCase().includes(needle)) }))
      .filter((group) => group.cues.length > 0);
  }, [chapters, cues, query]);

  return (
    <section
      aria-label="Transcript"
      className="relative flex h-80 min-h-0 flex-col border-t border-border min-[1360px]:h-auto min-[1360px]:border-t-0 min-[1360px]:border-l"
    >
      <div className="flex flex-col min-[1360px]:absolute min-[1360px]:inset-0 max-[1359px]:h-full">
        <header className="flex min-h-14 items-center gap-4 px-5">
          <h2 className="flex-1 text-[16px] leading-6 font-semibold text-fg">Transcript</h2>
          {canEditChapters ? (
            <PanelButton onClick={() => setEditing(true)}>
              <Pencil size={14} aria-hidden /> Chapters
            </PanelButton>
          ) : null}
          {state === "ready" ? (
            <PanelButton onClick={() => void copy()}>
              {copied ? <Check size={14} aria-hidden /> : <Copy size={14} aria-hidden />}
              {copied ? "Copied" : "Copy"}
            </PanelButton>
          ) : null}
        </header>
        {state === "ready" ? (
          <div className="px-5 pb-2">
            <input
              type="search"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              aria-label="Find in transcript"
              placeholder="Find in transcript"
              className="h-9 w-full rounded-sm border border-border-strong bg-surface px-3 text-[14px] text-fg placeholder:text-fg-subtle"
            />
          </div>
        ) : null}

        <div ref={scrollRef} className="relative min-h-0 flex-1 overflow-y-auto px-2 pb-4">
          {state !== "ready" ? (
            <p className="px-3 py-2 text-[14px] leading-5 text-fg-muted">{MESSAGE[state]}</p>
          ) : groups.length === 0 ? (
            <p className="px-3 py-2 text-[14px] leading-5 text-fg-muted">Nothing in the transcript matches.</p>
          ) : null}
          {groups.map((group) => (
            <div key={group.chapter?.t ?? "start"}>
              {group.chapter ? (
                <h3>
                  <button
                    type="button"
                    onClick={() => seek(group.chapter?.t ?? 0)}
                    className="w-full rounded-sm px-3 pt-4 pb-1 text-left text-[14px] leading-5 font-semibold text-fg hover:underline"
                  >
                    {group.chapter.title}
                  </button>
                </h3>
              ) : null}
              <ul>
                {group.cues.map((cue) => {
                  const active = cue.start === activeStart;
                  return (
                    <li key={cue.start}>
                      <button
                        type="button"
                        aria-current={active || undefined}
                        onClick={() => seek(cue.start)}
                        className={cn(
                          "grid w-full grid-cols-[44px_minmax(0,1fr)] gap-2 rounded-sm px-3 py-2 text-left text-[14px] leading-5 transition-colors",
                          active ? "bg-accent-soft text-fg" : "text-fg-muted hover:bg-surface-muted hover:text-fg",
                        )}
                      >
                        <span className="text-[13px] text-fg-subtle tabular-nums">{formatDuration(Math.floor(cue.start))}</span>
                        <span>{cue.text}</span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            </div>
          ))}
        </div>
      </div>
      {editing ? <ChaptersEditor videoId={videoId} initial={chapters} onClose={() => setEditing(false)} /> : null}
    </section>
  );
}

function PanelButton({ onClick, children }: { onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="inline-flex min-h-6 items-center gap-1.5 text-[14px] font-medium text-accent hover:underline"
    >
      {children}
    </button>
  );
}
