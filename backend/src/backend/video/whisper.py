"""faster-whisper transcription for the video pipeline.

Runs the model against a local media file (we feed it the 720p MP4 that the
transcode stage produced — small, fast, same audio) and emits:

  - WebVTT caption text (one cue per segment)
  - plain-text transcript (just the joined text, no timing)

The model is loaded once and cached on the module so repeated jobs don't pay
the load cost. CPU + int8 by default; override via env.
"""

from __future__ import annotations

import os
from collections.abc import Callable
from dataclasses import dataclass
from pathlib import Path

_model = None


class TranscribeError(RuntimeError):
    pass


@dataclass(slots=True)
class TranscriptSegment:
    start: float
    end: float
    text: str


@dataclass(slots=True)
class TranscriptResult:
    language: str
    duration: float
    segments: list[TranscriptSegment]
    vtt: str
    plain: str


def transcribe(
    media_path: Path,
    on_progress: Callable[[int, str], None] | None = None,
) -> TranscriptResult:
    """Transcribe a media file. Returns VTT + plain text + segment list.

    `on_progress(percent, detail)` is called as segments stream in. `percent`
    is best-effort from the segment end time against the known duration.
    """
    try:
        from faster_whisper import WhisperModel  # heavy import, lazy
    except ImportError as exc:  # pragma: no cover
        raise TranscribeError(
            "faster-whisper is not installed. Run `uv sync` in backend/."
        ) from exc

    model = _get_model(WhisperModel)
    if on_progress:
        on_progress(0, "loading model")

    try:
        segments_iter, info = model.transcribe(
            str(media_path),
            beam_size=1,
            vad_filter=True,
            vad_parameters={"min_silence_duration_ms": 500},
        )
    except Exception as exc:  # faster-whisper raises bare RuntimeError on bad input
        raise TranscribeError(f"whisper failed to start: {exc}") from exc

    duration = float(info.duration or 0.0) or 1.0
    language = info.language or "en"
    segments: list[TranscriptSegment] = []
    last_pct = 0
    for segment in segments_iter:
        text = (segment.text or "").strip()
        if not text:
            continue
        segments.append(
            TranscriptSegment(start=float(segment.start), end=float(segment.end), text=text)
        )
        if on_progress:
            pct = min(99, int(segment.end / duration * 100))
            if pct > last_pct:
                last_pct = pct
                on_progress(pct, f"{len(segments)} cues")

    vtt = _render_vtt(segments)
    plain = _render_plain(segments)
    if on_progress:
        on_progress(100, f"{len(segments)} cues, {language}")
    return TranscriptResult(
        language=language,
        duration=duration,
        segments=segments,
        vtt=vtt,
        plain=plain,
    )


# --- internals -------------------------------------------------------------


def _get_model(cls):
    global _model
    if _model is not None:
        return _model
    size = os.environ.get("WHISPER_MODEL", "small")
    device = os.environ.get("WHISPER_DEVICE", "cpu")
    compute_type = os.environ.get("WHISPER_COMPUTE_TYPE", "int8")
    try:
        _model = cls(size, device=device, compute_type=compute_type)
    except Exception as exc:
        raise TranscribeError(
            f"could not load whisper model '{size}' on {device}/{compute_type}: {exc}"
        ) from exc
    return _model


def _render_vtt(segments: list[TranscriptSegment]) -> str:
    lines = ["WEBVTT", ""]
    for i, seg in enumerate(segments, start=1):
        lines.append(str(i))
        lines.append(f"{_vtt_timestamp(seg.start)} --> {_vtt_timestamp(seg.end)}")
        lines.append(seg.text)
        lines.append("")
    return "\n".join(lines)


def _vtt_timestamp(t: float) -> str:
    if t < 0:
        t = 0.0
    hours = int(t // 3600)
    minutes = int((t % 3600) // 60)
    seconds = t % 60
    return f"{hours:02d}:{minutes:02d}:{seconds:06.3f}"


def _render_plain(segments: list[TranscriptSegment]) -> str:
    return "\n".join(seg.text for seg in segments) + ("\n" if segments else "")
