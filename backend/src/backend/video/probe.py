"""ffprobe wrapper. Returns duration + primary video/audio stream metadata."""

from __future__ import annotations

import json
import shutil
import subprocess
from dataclasses import dataclass


class ProbeError(Exception):
    """ffprobe failed or returned data that the pipeline cannot use."""


@dataclass(frozen=True)
class VideoProbe:
    duration_seconds: float
    width: int
    height: int
    video_codec: str
    audio_codec: str | None
    container: str
    bitrate: int | None


def ffprobe_path() -> str:
    path = shutil.which("ffprobe")
    if not path:
        raise ProbeError("ffprobe is not on PATH. Install ffmpeg (winget install Gyan.FFmpeg).")
    return path


def probe(src: str) -> VideoProbe:
    try:
        completed = subprocess.run(
            [
                ffprobe_path(),
                "-hide_banner",
                "-loglevel", "error",
                "-print_format", "json",
                "-show_format",
                "-show_streams",
                src,
            ],
            capture_output=True,
            text=True,
            check=True,
            timeout=90,
        )
    except subprocess.TimeoutExpired as exc:
        raise ProbeError("ffprobe timed out after 90 seconds.") from exc
    except subprocess.CalledProcessError as exc:
        tail = (exc.stderr or "").strip().splitlines()[-3:]
        raise ProbeError("ffprobe failed: " + " / ".join(tail)) from exc

    try:
        payload = json.loads(completed.stdout or "{}")
    except json.JSONDecodeError as exc:
        raise ProbeError("ffprobe returned unreadable JSON.") from exc

    fmt = payload.get("format") or {}
    streams = payload.get("streams") or []
    video = next((s for s in streams if s.get("codec_type") == "video"), None)
    audio = next((s for s in streams if s.get("codec_type") == "audio"), None)
    if video is None:
        raise ProbeError("This file has no video stream the pipeline can read.")

    try:
        duration = float(fmt.get("duration") or video.get("duration") or 0)
    except (TypeError, ValueError):
        duration = 0.0
    width = int(video.get("width") or 0)
    height = int(video.get("height") or 0)
    if width <= 0 or height <= 0:
        raise ProbeError("The video stream has no measurable frame size.")
    if duration <= 0:
        raise ProbeError("The video has no measurable duration.")

    bitrate = _int(fmt.get("bit_rate"))

    return VideoProbe(
        duration_seconds=duration,
        width=width,
        height=height,
        video_codec=str(video.get("codec_name") or "unknown"),
        audio_codec=str(audio.get("codec_name")) if audio else None,
        container=str(fmt.get("format_name") or "").split(",")[0] or "unknown",
        bitrate=bitrate,
    )


def _int(value: object) -> int | None:
    try:
        return int(value) if value is not None else None
    except (TypeError, ValueError):
        return None
