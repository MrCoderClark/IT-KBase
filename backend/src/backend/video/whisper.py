"""faster-whisper transcription for the video pipeline.

Input is a pre-decoded 16 kHz mono PCM WAV (the pipeline calls
`extract_audio_wav` first). We load it into a numpy float32 array and feed
that straight to `model.transcribe(array, ...)`, which skips faster-whisper's
PyAV decoding path entirely — that path currently fails on this environment
with `open() got an unexpected keyword argument 'metadata_errors'`.

Public surface:
  transcribe_stream(path) -> Iterator yielding ("start", info_dict)
                                            ("segment", TranscriptSegment)
                                            ("done", TranscriptResult)
  The caller uses the "start" event to learn `duration` for a progress bar,
  the "segment" events to update progress (segment.end / duration), and the
  "done" event to get the final VTT / plain / segment list.

  transcribe(path) remains as a convenience that drains the stream.

The model is loaded once and cached on the module so repeated jobs don't pay
the load cost. CPU + int8 by default; override via env.
"""

from __future__ import annotations

import os
import wave
from collections.abc import Iterator
from dataclasses import dataclass
from pathlib import Path

import numpy as np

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


def transcribe_stream(media_path: Path) -> Iterator[tuple[str, object]]:
    """Stream Whisper segments so the caller can emit granular progress.

    Yields, in order:
      ("start",   {"duration": float, "language": str})   — once
      ("segment", TranscriptSegment)                       — zero or more
      ("done",    TranscriptResult)                        — once, at the end

    Any exception from faster-whisper is wrapped as TranscribeError.
    """
    try:
        from faster_whisper import WhisperModel  # heavy import, lazy
    except ImportError as exc:  # pragma: no cover
        raise TranscribeError(
            "faster-whisper is not installed. Run `uv sync` in backend/."
        ) from exc

    model = _get_model(WhisperModel)

    try:
        audio = _load_wav_mono_16k(media_path)
    except Exception as exc:
        raise TranscribeError(f"could not read WAV {media_path.name}: {exc}") from exc

    try:
        segments_iter, info = model.transcribe(
            audio,
            beam_size=1,
            vad_filter=True,
            vad_parameters={"min_silence_duration_ms": 500},
        )
    except Exception as exc:  # faster-whisper raises bare RuntimeError on bad input
        raise TranscribeError(f"whisper failed to start: {exc}") from exc

    duration = float(info.duration or 0.0) or 1.0
    language = info.language or "en"
    yield ("start", {"duration": duration, "language": language})

    segments: list[TranscriptSegment] = []
    for segment in segments_iter:
        text = (segment.text or "").strip()
        if not text:
            continue
        seg = TranscriptSegment(start=float(segment.start), end=float(segment.end), text=text)
        segments.append(seg)
        yield ("segment", seg)

    yield (
        "done",
        TranscriptResult(
            language=language,
            duration=duration,
            segments=segments,
            vtt=_render_vtt(segments),
            plain=_render_plain(segments),
        ),
    )


def transcribe(media_path: Path) -> TranscriptResult:
    """Convenience wrapper that drains the stream and returns the final result.

    Kept for callers that don't care about streaming progress (tests, CLI).
    The video pipeline uses `transcribe_stream` directly.
    """
    result: TranscriptResult | None = None
    for event_type, payload in transcribe_stream(media_path):
        if event_type == "done":
            result = payload  # type: ignore[assignment]
    if result is None:
        raise TranscribeError("transcribe_stream ended without a 'done' event")
    return result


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


def _load_wav_mono_16k(path: Path) -> np.ndarray:
    """Load a 16-bit PCM mono 16 kHz WAV into a float32 numpy array in [-1, 1].

    ffmpeg (via `extract_audio_wav`) guarantees that format; this check exists
    so a surprise file format turns into a clear error instead of a crash.
    """
    with wave.open(str(path), "rb") as w:
        channels = w.getnchannels()
        rate = w.getframerate()
        width = w.getsampwidth()
        frames = w.readframes(w.getnframes())
    if channels != 1 or rate != 16000 or width != 2:
        raise ValueError(
            f"expected mono 16 kHz 16-bit PCM, got {channels}ch / {rate} Hz / {width * 8}-bit",
        )
    return np.frombuffer(frames, dtype=np.int16).astype(np.float32) / 32768.0
