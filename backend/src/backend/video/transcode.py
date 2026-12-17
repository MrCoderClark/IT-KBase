"""ffmpeg wrappers: HLS variants, MP4 download, poster frame.

All functions run ffmpeg synchronously and yield (pct, detail) tuples via the
caller's progress callback; the pipeline layer fans these out as SSE events.
"""

from __future__ import annotations

import os
import re
import shutil
import subprocess
from collections.abc import Callable
from dataclasses import dataclass
from pathlib import Path

from backend.video.probe import VideoProbe


class TranscodeError(Exception):
    """ffmpeg exited non-zero or produced unusable output."""


# (name, width, height, video kbps, audio kbps) — matches spec 22 §5.
_LADDER: tuple[tuple[str, int, int, int, int], ...] = (
    ("360p", 640, 360, 800, 96),
    ("720p", 1280, 720, 2500, 128),
    ("1080p", 1920, 1080, 5000, 160),
)
_SEGMENT_SECONDS = 4


@dataclass(frozen=True)
class HlsOutput:
    master_path: Path
    """Absolute path to master.m3u8."""
    variant_dirs: dict[str, Path]
    """Variant name -> directory holding its .m3u8 + .ts segments."""


ProgressFn = Callable[[int, str], None]


def ffmpeg_path() -> str:
    path = shutil.which("ffmpeg")
    if not path:
        raise TranscodeError("ffmpeg is not on PATH. Install ffmpeg (winget install Gyan.FFmpeg).")
    return path


def transcode_hls(
    src: Path,
    out_dir: Path,
    probe: VideoProbe,
    progress: ProgressFn,
) -> HlsOutput:
    """Produce HLS variants at or below the source resolution. Returns the output layout."""
    rungs = _applicable_rungs(probe)
    if not rungs:
        raise TranscodeError("Source frame size is below the lowest HLS rung.")

    out_dir.mkdir(parents=True, exist_ok=True)
    variant_dirs: dict[str, Path] = {}

    for index, (name, width, height, v_kbps, a_kbps) in enumerate(rungs):
        variant = out_dir / name
        variant.mkdir(parents=True, exist_ok=True)
        variant_dirs[name] = variant

        args = [
            ffmpeg_path(),
            "-hide_banner",
            "-loglevel", "warning",
            "-nostdin",
            "-y",
            "-i", str(src),
            # Scale to fit the rung, keep aspect, pad to even dims H.264 requires.
            "-vf", f"scale=w={width}:h={height}:force_original_aspect_ratio=decrease,"
                   f"pad=ceil(iw/2)*2:ceil(ih/2)*2",
            "-c:v", "libx264",
            "-profile:v", "main",
            "-preset", "veryfast",
            "-pix_fmt", "yuv420p",
            "-b:v", f"{v_kbps}k",
            "-maxrate", f"{int(v_kbps * 1.07)}k",
            "-bufsize", f"{v_kbps * 2}k",
            "-g", str(_keyframe_interval(probe)),
            "-sc_threshold", "0",
            "-c:a", "aac",
            "-b:a", f"{a_kbps}k",
            "-ac", "2",
            "-ar", "48000",
            "-hls_time", str(_SEGMENT_SECONDS),
            "-hls_playlist_type", "vod",
            "-hls_flags", "independent_segments",
            "-hls_segment_filename", str(variant / "seg_%04d.ts"),
            "-f", "hls",
            str(variant / "index.m3u8"),
        ]
        base_pct = int((index / len(rungs)) * 90)
        _run_ffmpeg_with_progress(
            args,
            probe.duration_seconds,
            lambda inner_pct, detail, base_pct=base_pct, name=name: progress(
                base_pct + int(inner_pct * (90 / len(rungs)) / 100),
                f"transcode {name}: {detail}",
            ),
        )

    master = out_dir / "master.m3u8"
    master.write_text(_build_master_manifest(rungs), encoding="utf-8")
    return HlsOutput(master_path=master, variant_dirs=variant_dirs)


def transcode_download_mp4(
    src: Path,
    out_path: Path,
    probe: VideoProbe,
    progress: ProgressFn,
) -> Path:
    """One progressive 720p MP4 download for offline use / fallback."""
    _, width, height, v_kbps, a_kbps = _pick_rung(probe, target_height=720) or _LADDER[0]
    out_path.parent.mkdir(parents=True, exist_ok=True)
    args = [
        ffmpeg_path(),
        "-hide_banner",
        "-loglevel", "warning",
        "-nostdin",
        "-y",
        "-i", str(src),
        "-vf", f"scale=w={width}:h={height}:force_original_aspect_ratio=decrease,"
               f"pad=ceil(iw/2)*2:ceil(ih/2)*2",
        "-c:v", "libx264",
        "-profile:v", "main",
        "-preset", "veryfast",
        "-pix_fmt", "yuv420p",
        "-b:v", f"{v_kbps}k",
        "-maxrate", f"{int(v_kbps * 1.07)}k",
        "-bufsize", f"{v_kbps * 2}k",
        "-c:a", "aac",
        "-b:a", f"{a_kbps}k",
        "-ac", "2",
        "-ar", "48000",
        "-movflags", "+faststart",
        str(out_path),
    ]
    _run_ffmpeg_with_progress(args, probe.duration_seconds, progress)
    return out_path


def extract_poster(src: Path, out_path: Path, probe: VideoProbe) -> Path:
    """One JPEG frame at ~10% of the video's duration (spec 22 §3.3)."""
    out_path.parent.mkdir(parents=True, exist_ok=True)
    seek = max(1.0, probe.duration_seconds * 0.1)
    args = [
        ffmpeg_path(),
        "-hide_banner",
        "-loglevel", "warning",
        "-nostdin",
        "-y",
        "-ss", f"{seek:.2f}",
        "-i", str(src),
        "-frames:v", "1",
        "-q:v", "4",
        str(out_path),
    ]
    _run_ffmpeg(args)
    return out_path


def extract_audio_wav(src: Path, out_path: Path) -> Path:
    """Decode audio to 16 kHz mono PCM WAV — Whisper's native input format.

    We route audio through ffmpeg (which we already depend on) instead of
    faster-whisper's PyAV path: the PyAV bundled with some transitive deps
    is older than 12.0 and rejects the `metadata_errors` kwarg that
    faster-whisper passes. A WAV path removes that whole dependency surface.
    """
    out_path.parent.mkdir(parents=True, exist_ok=True)
    args = [
        ffmpeg_path(),
        "-hide_banner",
        "-loglevel", "warning",
        "-nostdin",
        "-y",
        "-i", str(src),
        "-vn",                 # no video
        "-ac", "1",            # mono
        "-ar", "16000",        # 16 kHz
        "-f", "wav",
        "-acodec", "pcm_s16le",
        str(out_path),
    ]
    _run_ffmpeg(args)
    return out_path


def _applicable_rungs(probe: VideoProbe) -> list[tuple[str, int, int, int, int]]:
    rungs = [rung for rung in _LADDER if rung[2] <= probe.height + 16]
    return rungs or [_LADDER[0]]


def _pick_rung(
    probe: VideoProbe,
    target_height: int,
) -> tuple[str, int, int, int, int] | None:
    rungs = _applicable_rungs(probe)
    best = min(rungs, key=lambda r: abs(r[2] - target_height))
    return best


def _keyframe_interval(probe: VideoProbe) -> int:
    # 2-second GOP at 30 fps = 60 frames; segment aligns on IDR frames.
    return 2 * 30


def _build_master_manifest(rungs: list[tuple[str, int, int, int, int]]) -> str:
    lines = ["#EXTM3U", "#EXT-X-VERSION:3"]
    for name, width, height, v_kbps, a_kbps in rungs:
        total = (v_kbps + a_kbps) * 1000
        lines.append(
            f'#EXT-X-STREAM-INF:BANDWIDTH={total},RESOLUTION={width}x{height},CODECS="avc1.4D401F,mp4a.40.2"'
        )
        lines.append(f"{name}/index.m3u8")
    lines.append("")
    return "\n".join(lines)


_TIME_RE = re.compile(rb"time=(\d+):(\d+):(\d+\.\d+)")


def _run_ffmpeg_with_progress(
    args: list[str],
    total_seconds: float,
    progress: ProgressFn,
) -> None:
    proc = subprocess.Popen(
        args,
        stderr=subprocess.PIPE,
        stdout=subprocess.DEVNULL,
        env={**os.environ, "AV_LOG_FORCE_NOCOLOR": "1"},
    )
    assert proc.stderr is not None
    tail: list[str] = []
    last_pct = -1
    while True:
        chunk = proc.stderr.readline()
        if not chunk:
            if proc.poll() is not None:
                break
            continue
        text = chunk.decode("utf-8", errors="replace").rstrip()
        tail.append(text)
        if len(tail) > 40:
            tail = tail[-40:]
        match = _TIME_RE.search(chunk)
        if match and total_seconds > 0:
            h = int(match.group(1))
            m = int(match.group(2))
            s = float(match.group(3))
            elapsed = h * 3600 + m * 60 + s
            pct = min(99, int((elapsed / total_seconds) * 100))
            if pct > last_pct:
                last_pct = pct
                progress(pct, f"{int(elapsed)}s / {int(total_seconds)}s")
    proc.wait()
    if proc.returncode != 0:
        detail = " / ".join(tail[-5:]) if tail else "ffmpeg exited non-zero"
        raise TranscodeError(detail[:2000])
    progress(100, "done")


def _run_ffmpeg(args: list[str]) -> None:
    try:
        subprocess.run(args, capture_output=True, check=True, timeout=120)
    except subprocess.TimeoutExpired as exc:
        raise TranscodeError("ffmpeg timed out.") from exc
    except subprocess.CalledProcessError as exc:
        tail = (exc.stderr or b"").decode("utf-8", errors="replace").strip().splitlines()[-3:]
        raise TranscodeError(" / ".join(tail) or "ffmpeg exited non-zero") from exc
