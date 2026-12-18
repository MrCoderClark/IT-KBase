"""Chapter detection from a Whisper transcript — no model, pure heuristic.

Approach:
  - Walk the segments in order.
  - Start a new chapter when the gap between segments exceeds `gap_seconds`
    (default 2.5 s: longer than a sentence pause, shorter than a natural
    topic break) AND the current chapter has run for at least
    `min_chapter_seconds` (default 20 s).
  - Cap the output at `max_chapters` (default 10); if we'd exceed that, we
    merge the shortest gaps back into their neighbors.
  - The first chapter always starts at t=0.
  - Title = first ~6 words of the opening cue of that chapter.

Returns a list of `{"t": int_seconds, "title": str}` ready to persist as
`Video.chapters` (schema: `Json @default("[]")`).
"""

from __future__ import annotations

from dataclasses import dataclass


@dataclass(slots=True)
class _Segment:
    start: float
    end: float
    text: str


def detect_chapters(
    segments: list,  # list[TranscriptSegment] duck-typed by {start, end, text}
    *,
    gap_seconds: float = 2.5,
    min_chapter_seconds: float = 20.0,
    max_chapters: int = 10,
    title_word_count: int = 6,
) -> list[dict]:
    pts = [_Segment(start=float(s.start), end=float(s.end), text=(s.text or "").strip()) for s in segments if (s.text or "").strip()]
    if not pts:
        return []

    # 1. Find candidate cut points — indexes into `pts` where a new chapter starts.
    cuts: list[int] = [0]
    for i in range(1, len(pts)):
        gap = pts[i].start - pts[i - 1].end
        last_cut_start = pts[cuts[-1]].start
        if gap >= gap_seconds and pts[i].start - last_cut_start >= min_chapter_seconds:
            cuts.append(i)

    # 2. If we have too many, keep collapsing the smallest run until we fit.
    #    Run = pts[cuts[k] : cuts[k+1]] (or to end). We drop the cut whose gap
    #    to its preceding cue was the smallest — that's the weakest boundary.
    while len(cuts) > max_chapters:
        best_idx = 1
        best_gap = float("inf")
        for k in range(1, len(cuts)):
            i = cuts[k]
            gap = pts[i].start - pts[i - 1].end
            if gap < best_gap:
                best_gap = gap
                best_idx = k
        cuts.pop(best_idx)

    # 3. Emit {t, title}. First chapter normalized to t=0.
    out: list[dict] = []
    for k, start_i in enumerate(cuts):
        t = 0 if k == 0 else round(pts[start_i].start)
        title = _title_from(pts[start_i].text, title_word_count)
        out.append({"t": t, "title": title})
    return out


def _title_from(text: str, words: int) -> str:
    # Strip surrounding punctuation including em-dash (U+2014) and en-dash
    # (U+2013) that Whisper tends to place at segment boundaries.
    cleaned = text.strip().strip(".,:;!?\"'()[]{}\u2014\u2013-")
    tokens = cleaned.split()
    if not tokens:
        return "Chapter"
    head = " ".join(tokens[:words])
    # Capitalize first letter without touching the rest (keeps acronyms).
    if head and head[0].islower():
        head = head[0].upper() + head[1:]
    # Drop a trailing comma/period sometimes left by tokenizing.
    return head.rstrip(".,")
