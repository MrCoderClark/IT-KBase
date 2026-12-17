"""End-to-end video job: download → probe → transcode → poster → upload.

Yields a stream of progress dicts for the caller to format as SSE.
Final yield is either `ready` (with artifact keys) or `failed`.
"""

from __future__ import annotations

import os
import shutil
from collections.abc import Iterator
from pathlib import Path
from tempfile import mkdtemp

from backend.storage import StorageError, download_object, key_allowed, put_object
from backend.video.probe import ProbeError, probe
from backend.video.transcode import (
    HlsOutput,
    TranscodeError,
    extract_audio_wav,
    extract_poster,
    transcode_download_mp4,
    transcode_hls,
)
from backend.video.whisper import TranscriptResult, transcribe


def run_video_job(
    *,
    video_id: str,
    source_key: str,
    original_name: str,
) -> Iterator[dict]:
    """Execute the video pipeline. Each yielded dict is one SSE event payload."""
    if not key_allowed(source_key):
        yield _failed(video_id, "storage", "The uploaded file is not reachable.")
        return

    work = Path(mkdtemp(prefix="tb-video-"))
    try:
        yield from _run(work, video_id, source_key, original_name)
    finally:
        shutil.rmtree(work, ignore_errors=True)


def _run(
    work: Path,
    video_id: str,
    source_key: str,
    original_name: str,
) -> Iterator[dict]:
    # Stage 1 — download
    yield _progress(video_id, "download", "running", 0, "fetching from object storage")
    src = work / _safe_name(original_name)
    try:
        src.write_bytes(download_object(source_key))
    except StorageError as exc:
        yield _failed(video_id, "storage", str(exc))
        return
    yield _progress(video_id, "download", "done", 100, f"{src.stat().st_size} bytes")

    # Stage 2 — probe
    yield _progress(video_id, "probe", "running", 0, "reading container + streams")
    try:
        meta = probe(str(src))
    except ProbeError as exc:
        yield _failed(video_id, "probe", str(exc))
        return
    yield _progress(
        video_id,
        "probe",
        "done",
        100,
        f"{meta.width}x{meta.height} {int(meta.duration_seconds)}s {meta.video_codec}",
    )

    # Stage 3 — HLS transcode (ladder)
    hls_dir = work / "hls"
    try:
        hls = transcode_hls(
            src,
            hls_dir,
            meta,
            lambda pct, detail, vid=video_id: _emit_progress(vid, "transcode", pct, detail),
        )
    except TranscodeError as exc:
        yield _failed(video_id, "transcode", str(exc))
        return
    yield _progress(video_id, "transcode", "done", 100, f"{len(hls.variant_dirs)} HLS variants")

    # Stage 4 — MP4 download fallback
    yield _progress(video_id, "download_mp4", "running", 0, "building 720p MP4 fallback")
    mp4_path = work / "download.mp4"
    try:
        transcode_download_mp4(
            src,
            mp4_path,
            meta,
            lambda pct, detail, vid=video_id: _emit_progress(vid, "download_mp4", pct, detail),
        )
    except TranscodeError as exc:
        yield _failed(video_id, "download_mp4", str(exc))
        return

    # Stage 5 — poster
    yield _progress(video_id, "poster", "running", 0, "capturing poster frame")
    poster_path = work / "poster.jpg"
    try:
        extract_poster(src, poster_path, meta)
    except TranscodeError as exc:
        yield _failed(video_id, "poster", str(exc))
        return
    yield _progress(video_id, "poster", "done", 100, "poster captured")

    # Stage 6 — Whisper transcript (non-fatal: a failure here leaves the video
    # watchable, just without captions). We decode audio to 16 kHz mono WAV
    # with ffmpeg first and hand that to Whisper, which sidesteps PyAV's
    # `metadata_errors` kwarg incompatibility.
    yield _progress(video_id, "transcript", "running", 0, "decoding audio for Whisper")
    transcript: TranscriptResult | None = None
    audio_path = work / "audio.wav"
    try:
        extract_audio_wav(mp4_path, audio_path)
    except TranscodeError as exc:
        yield _progress(video_id, "transcript", "skipped", 100, f"audio decode failed: {exc}")
    else:
        try:
            transcript = transcribe(
                audio_path,
                on_progress=lambda pct, detail: None,
            )
        except Exception as exc:  # non-fatal: any whisper/model error skips captions
            yield _progress(video_id, "transcript", "skipped", 100, f"skipped: {exc}")
        else:
            yield _progress(
                video_id,
                "transcript",
                "done",
                100,
                f"{len(transcript.segments)} cues, {transcript.language}",
            )

    # Stage 7 — upload artifacts
    yield _progress(video_id, "upload", "running", 0, "writing HLS + MP4 + poster to storage")
    base_key = _artifact_base_key(video_id, source_key)
    try:
        uploaded = _upload_artifacts(hls, mp4_path, poster_path, base_key, transcript)
    except StorageError as exc:
        yield _failed(video_id, "upload", str(exc))
        return
    yield _progress(video_id, "upload", "done", 100, "artifacts uploaded")

    yield {
        "event": "ready",
        "data": {
            "videoId": video_id,
            "duration": meta.duration_seconds,
            "width": meta.width,
            "height": meta.height,
            "videoCodec": meta.video_codec,
            "audioCodec": meta.audio_codec,
            "container": meta.container,
            **uploaded,
        },
    }


# --- helpers ---------------------------------------------------------------


def _upload_artifacts(
    hls: HlsOutput,
    mp4_path: Path,
    poster_path: Path,
    base_key: str,
    transcript: TranscriptResult | None,
) -> dict[str, str | list[str] | None]:
    variant_keys: dict[str, list[str]] = {}

    for name, variant_dir in hls.variant_dirs.items():
        keys: list[str] = []
        for entry in sorted(os.listdir(variant_dir)):
            path = variant_dir / entry
            if not path.is_file():
                continue
            key = f"{base_key}/hls/{name}/{entry}"
            content_type = "application/vnd.apple.mpegurl" if entry.endswith(".m3u8") else "video/mp2t"
            put_object(key, path.read_bytes(), content_type)
            keys.append(key)
        variant_keys[name] = keys

    master_key = f"{base_key}/hls/master.m3u8"
    put_object(master_key, hls.master_path.read_bytes(), "application/vnd.apple.mpegurl")

    mp4_key = f"{base_key}/download.mp4"
    put_object(mp4_key, mp4_path.read_bytes(), "video/mp4")

    poster_key = f"{base_key}/poster.jpg"
    put_object(poster_key, poster_path.read_bytes(), "image/jpeg")

    captions_key: str | None = None
    transcript_key: str | None = None
    if transcript is not None and transcript.segments:
        captions_key = f"{base_key}/transcript/en.vtt"
        put_object(captions_key, transcript.vtt.encode("utf-8"), "text/vtt")
        transcript_key = f"{base_key}/transcript/en.txt"
        put_object(transcript_key, transcript.plain.encode("utf-8"), "text/plain; charset=utf-8")

    return {
        "masterPlaylistKey": master_key,
        "variantKeys": variant_keys,
        "downloadMp4Key": mp4_key,
        "posterKey": poster_key,
        "captionsKey": captions_key,
        "transcriptKey": transcript_key,
    }


def _artifact_base_key(video_id: str, source_key: str) -> str:
    # source_key is uploads/<user>/<uuid>/<name> — keep artifacts in the same user prefix.
    parts = source_key.split("/")
    owner = parts[1] if len(parts) >= 2 else "user"
    return f"uploads/{owner}/videos/{video_id}"


def _safe_name(name: str) -> str:
    cleaned = "".join(ch for ch in name if ch.isalnum() or ch in "._-") or "source"
    return cleaned[:120] or "source"


def _emit_progress(video_id: str, stage: str, pct: int, detail: str) -> None:
    # In-process callback that the ffmpeg layer calls as it streams; the SSE
    # generator picks up the same information from its own yields. Kept as a
    # no-op hook so transcode.py doesn't need to know about SSE.
    pass


def _progress(video_id: str, stage: str, status: str, pct: int, detail: str) -> dict:
    return {
        "event": "progress",
        "data": {
            "videoId": video_id,
            "stage": stage,
            "status": status,
            "percent": pct,
            "detail": detail,
        },
    }


def _failed(video_id: str, code: str, message: str) -> dict:
    return {
        "event": "failed",
        "data": {"videoId": video_id, "code": code, "message": message[:2000]},
    }
