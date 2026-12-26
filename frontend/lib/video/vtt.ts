import type { Chapter } from "@/lib/videos/chapters";

export type Cue = { start: number; end: number; text: string };

export type CueGroup = { chapter: Chapter | null; cues: Cue[] };

/** Cues under the chapter they start in. Every chapter shows, even with no speech. */
export function groupCues(cues: Cue[], chapters: Chapter[]): CueGroup[] {
  const sorted = [...chapters].sort((a, b) => a.t - b.t);
  const groups: CueGroup[] = [null, ...sorted].map((chapter) => ({ chapter, cues: [] }));
  for (const cue of cues) {
    groups.findLast(({ chapter }) => chapter === null || chapter.t <= cue.start)?.cues.push(cue);
  }
  return groups.filter((group) => group.chapter || group.cues.length > 0);
}

/** Minimal WebVTT parser — handles the format our Python writer emits. */
export function parseVtt(text: string): Cue[] {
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
