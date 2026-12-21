"""Resumable step functions for the video pipeline.

These are the units Inngest calls through `ctx.step.run(...)`. Each step:

- takes JSON-serializable args (strings + dicts, no Path objects),
- returns a JSON-serializable dict or `None`,
- ensures the source file is on local disk before it starts
  (re-downloading from S3 if the per-video workdir has been pruned),
- uploads its artifacts to S3 before returning so a later crash never
  loses finished bytes.

The old `backend.video.pipeline.run_video_job` generator still composes
these same functions for the BullMQ worker path, so nothing user-visible
changes when the pipeline runs end-to-end in one process.
"""

from __future__ import annotations

import shutil
from dataclasses import asdict
from pathlib import Path
from typing import Any

from backend.config import get_settings
from backend.storage import StorageError, download_object, put_object
from backend.video.chapters import detect_chapters
from backend.video.probe import ProbeError, VideoProbe
from backend.video.probe import probe as ffprobe
from backend.video.progress import (
    publish_detail,
    publish_failed,
    publish_stage,
)
from backend.video.transcode import (
    HlsOutput,
    TranscodeError,
    extract_audio_wav,
    extract_poster,
    transcode_download_mp4,
    transcode_hls,
)
from backend.video.whisper import TranscriptResult, transcribe_stream


class StepError(Exception):
    """A step failed in a way that should not be retried (bad input, missing file)."""

    def __init__(self, code: str, message: str) -> None:
        super().__init__(message)
        self.code = code
        self.message = message


# ─── Workdir helpers ────────────────────────────────────────────────────────


def work_root() -> Path:
    root = Path(get_settings().video_work_dir).resolve()
    root.mkdir(parents=True, exist_ok=True)
    return root


def video_workdir(video_id: str) -> Path:
    """Per-video folder that survives across Inngest steps.

    A resumed step that finds its input missing re-downloads from S3; the
    directory itself is lazily created so the first step owns creation.
    """
    path = work_root() / _safe_id(video_id)
    path.mkdir(parents=True, exist_ok=True)
    return path


def cleanup_workdir(video_id: str) -> None:
    shutil.rmtree(video_workdir(video_id), ignore_errors=True)


# ─── Steps ──────────────────────────────────────────────────────────────────


def step_download(*, video_id: str, source_key: str, original_name: str) -> dict[str, Any]:
    """Download the uploaded source to the per-video workdir.

    Idempotent: a file already on disk with size > 0 is accepted as-is.
    """
    publish_stage(video_id, "download", "running", "fetching from object storage")
    dest = video_workdir(video_id) / _safe_name(original_name)
    if dest.exists() and dest.stat().st_size > 0:
        publish_stage(video_id, "download", "done", f"{dest.stat().st_size} bytes (cached)")
        return {"localPath": str(dest), "bytes": dest.stat().st_size}
    try:
        dest.write_bytes(download_object(source_key))
    except StorageError as exc:
        publish_failed(video_id, "storage", str(exc))
        raise StepError("storage", str(exc)) from exc
    publish_stage(video_id, "download", "done", f"{dest.stat().st_size} bytes")
    return {"localPath": str(dest), "bytes": dest.stat().st_size}


def step_probe(*, video_id: str, local_path: str) -> dict[str, Any]:
    """ffprobe the local source. Returns the serialized `VideoProbe`."""
    publish_stage(video_id, "probe", "running", "reading container + streams")
    try:
        meta = ffprobe(local_path)
    except ProbeError as exc:
        publish_failed(video_id, "probe", str(exc))
        raise StepError("probe", str(exc)) from exc
    publish_stage(
        video_id,
        "probe",
        "done",
        f"{meta.width}x{meta.height} {int(meta.duration_seconds)}s {meta.video_codec}",
    )
    return asdict(meta)


def step_transcode_hls(
    *,
    video_id: str,
    source_key: str,
    original_name: str,
    local_path: str,
    meta: dict[str, Any],
    artifact_base: str,
) -> dict[str, Any]:
    """Transcode HLS variants and upload master + segments to S3."""
    src = _ensure_local(video_id, source_key, original_name, local_path)
    hls_dir = video_workdir(video_id) / "hls"
    probe_meta = _probe_from_dict(meta)
    publish_stage(video_id, "transcode", "running", "starting ffmpeg")
    try:
        hls = transcode_hls(
            src,
            hls_dir,
            probe_meta,
            lambda pct, detail: publish_detail(video_id, "transcode", pct, detail),
        )
    except TranscodeError as exc:
        publish_failed(video_id, "transcode", str(exc))
        raise StepError("transcode", str(exc)) from exc
    uploaded = _upload_hls(hls, artifact_base)
    publish_stage(video_id, "transcode", "done", f"{len(hls.variant_dirs)} HLS variants")
    return uploaded


def step_transcode_mp4(
    *,
    video_id: str,
    source_key: str,
    original_name: str,
    local_path: str,
    meta: dict[str, Any],
    artifact_base: str,
) -> dict[str, Any]:
    src = _ensure_local(video_id, source_key, original_name, local_path)
    probe_meta = _probe_from_dict(meta)
    mp4_path = video_workdir(video_id) / "download.mp4"
    publish_stage(video_id, "download_mp4", "running", "building 720p MP4 fallback")
    try:
        transcode_download_mp4(
            src,
            mp4_path,
            probe_meta,
            lambda pct, detail: publish_detail(video_id, "download_mp4", pct, detail),
        )
    except TranscodeError as exc:
        publish_failed(video_id, "download_mp4", str(exc))
        raise StepError("download_mp4", str(exc)) from exc
    mp4_key = f"{artifact_base}/download.mp4"
    put_object(mp4_key, mp4_path.read_bytes(), "video/mp4")
    publish_stage(video_id, "download_mp4", "done", "MP4 uploaded")
    return {"downloadMp4Key": mp4_key, "localMp4Path": str(mp4_path)}


def step_poster(
    *,
    video_id: str,
    source_key: str,
    original_name: str,
    local_path: str,
    meta: dict[str, Any],
    artifact_base: str,
) -> dict[str, Any]:
    src = _ensure_local(video_id, source_key, original_name, local_path)
    probe_meta = _probe_from_dict(meta)
    poster_path = video_workdir(video_id) / "poster.jpg"
    publish_stage(video_id, "poster", "running", "capturing poster frame")
    try:
        extract_poster(src, poster_path, probe_meta)
    except TranscodeError as exc:
        publish_failed(video_id, "poster", str(exc))
        raise StepError("poster", str(exc)) from exc
    poster_key = f"{artifact_base}/poster.jpg"
    put_object(poster_key, poster_path.read_bytes(), "image/jpeg")
    publish_stage(video_id, "poster", "done", "poster uploaded")
    return {"posterKey": poster_key}


def step_transcript(
    *,
    video_id: str,
    source_key: str,
    original_name: str,
    local_path: str,
    local_mp4_path: str | None,
    artifact_base: str,
) -> dict[str, Any]:
    """Transcribe to VTT + plain text. Non-fatal: any failure returns `skipped`.

    Prefers the already-transcoded 720p MP4 as the audio source (smaller,
    predictable codec). Falls back to the original when the MP4 is absent
    (e.g. a resumed run where the mp4 step's workdir was pruned).
    """
    publish_stage(video_id, "transcript", "running", "decoding audio for Whisper")
    mp4_candidate = Path(local_mp4_path) if local_mp4_path else None
    audio_src: Path
    if mp4_candidate is not None and mp4_candidate.exists():
        audio_src = mp4_candidate
    else:
        audio_src = _ensure_local(video_id, source_key, original_name, local_path)
    audio_path = video_workdir(video_id) / "audio.wav"
    try:
        extract_audio_wav(audio_src, audio_path)
    except TranscodeError as exc:
        publish_stage(video_id, "transcript", "skipped", f"audio decode failed: {exc}")
        return {"skipped": True, "reason": f"audio decode failed: {exc}"}

    publish_stage(video_id, "transcript", "running", "loading Whisper model")
    transcript: TranscriptResult | None = None
    language = "en"
    try:
        import time

        duration = 0.0
        cue_count = 0
        last_pct = 1
        last_emit = time.monotonic()
        for event_type, payload in transcribe_stream(audio_path):
            if event_type == "start":
                info = payload  # type: ignore[assignment]
                duration = float(info["duration"])  # type: ignore[index]
                language = str(info["language"])  # type: ignore[index]
            elif event_type == "segment":
                cue_count += 1
                pct = 2
                if duration > 0:
                    pct = max(2, min(99, int(payload.end / duration * 100)))  # type: ignore[attr-defined]
                now = time.monotonic()
                if pct > last_pct and (pct >= last_pct + 2 or now - last_emit >= 1.0):
                    last_pct = pct
                    last_emit = now
                    publish_detail(video_id, "transcript", pct, f"{cue_count} cues · {language}")
            elif event_type == "done":
                transcript = payload  # type: ignore[assignment]
    except Exception as exc:  # non-fatal on purpose — a bad model run never kills the job
        publish_stage(video_id, "transcript", "skipped", f"skipped: {exc}")
        return {"skipped": True, "reason": str(exc)}

    if transcript is None or not transcript.segments:
        publish_stage(video_id, "transcript", "skipped", "no cues produced")
        return {"skipped": True, "reason": "no cues produced"}

    captions_key = f"{artifact_base}/transcript/en.vtt"
    transcript_key = f"{artifact_base}/transcript/en.txt"
    put_object(captions_key, transcript.vtt.encode("utf-8"), "text/vtt")
    put_object(transcript_key, transcript.plain.encode("utf-8"), "text/plain; charset=utf-8")
    chapters = detect_chapters(transcript.segments)
    publish_stage(video_id, "transcript", "done", f"{len(transcript.segments)} cues, {language}")
    return {
        "captionsKey": captions_key,
        "transcriptKey": transcript_key,
        "chapters": chapters,
    }


def step_finalize(
    *,
    video_id: str,
    meta: dict[str, Any],
    hls: dict[str, Any],
    mp4: dict[str, Any],
    poster: dict[str, Any],
    transcript: dict[str, Any],
) -> dict[str, Any]:
    """Return the full `ready` payload the TS side writes to the Video row.

    Pure assembly: no I/O, no publishing. The TS `video-finalize` Inngest
    function picks this up as the Python function's return value, writes the
    DB row, then emits the one `ready` SSE event the UI is waiting on.
    """
    probe_meta = _probe_from_dict(meta)
    chapters = transcript.get("chapters") if not transcript.get("skipped") else []
    payload: dict[str, Any] = {
        "videoId": video_id,
        "duration": probe_meta.duration_seconds,
        "width": probe_meta.width,
        "height": probe_meta.height,
        "videoCodec": probe_meta.video_codec,
        "audioCodec": probe_meta.audio_codec,
        "container": probe_meta.container,
        "masterPlaylistKey": hls["masterPlaylistKey"],
        "variantKeys": hls["variantKeys"],
        "downloadMp4Key": mp4["downloadMp4Key"],
        "posterKey": poster["posterKey"],
        "captionsKey": None if transcript.get("skipped") else transcript.get("captionsKey"),
        "transcriptKey": None if transcript.get("skipped") else transcript.get("transcriptKey"),
        "chapters": chapters or [],
    }
    return payload


# ─── Internal helpers ───────────────────────────────────────────────────────


def _ensure_local(
    video_id: str,
    source_key: str,
    original_name: str,
    local_path: str,
) -> Path:
    """Return `local_path` if it exists, otherwise re-download from S3.

    Lets steps run on a worker that didn't execute the download step (because
    the previous process died and its tmp got pruned) without burning a retry.
    """
    candidate = Path(local_path)
    if candidate.exists() and candidate.stat().st_size > 0:
        return candidate
    refreshed = step_download(
        video_id=video_id, source_key=source_key, original_name=original_name
    )
    return Path(refreshed["localPath"])


def _upload_hls(hls: HlsOutput, base_key: str) -> dict[str, Any]:
    import os

    variant_keys: dict[str, list[str]] = {}
    for name, variant_dir in hls.variant_dirs.items():
        keys: list[str] = []
        for entry in sorted(os.listdir(variant_dir)):
            path = variant_dir / entry
            if not path.is_file():
                continue
            key = f"{base_key}/hls/{name}/{entry}"
            content_type = (
                "application/vnd.apple.mpegurl" if entry.endswith(".m3u8") else "video/mp2t"
            )
            put_object(key, path.read_bytes(), content_type)
            keys.append(key)
        variant_keys[name] = keys
    master_key = f"{base_key}/hls/master.m3u8"
    put_object(master_key, hls.master_path.read_bytes(), "application/vnd.apple.mpegurl")
    return {"masterPlaylistKey": master_key, "variantKeys": variant_keys}


def artifact_base_key(video_id: str, source_key: str) -> str:
    """Keep artifacts beside the source so they share the user prefix."""
    parts = source_key.split("/")
    owner = parts[1] if len(parts) >= 2 else "user"
    return f"uploads/{owner}/videos/{video_id}"


def _probe_from_dict(meta: dict[str, Any]) -> VideoProbe:
    return VideoProbe(
        duration_seconds=float(meta["duration_seconds"]),
        width=int(meta["width"]),
        height=int(meta["height"]),
        video_codec=str(meta["video_codec"]),
        audio_codec=meta.get("audio_codec"),
        container=str(meta["container"]),
        bitrate=meta.get("bitrate"),
    )


def _safe_name(name: str) -> str:
    cleaned = "".join(ch for ch in name if ch.isalnum() or ch in "._-") or "source"
    return cleaned[:120] or "source"


def _safe_id(video_id: str) -> str:
    cleaned = "".join(ch for ch in video_id if ch.isalnum() or ch in "._-") or "video"
    return cleaned[:120]
