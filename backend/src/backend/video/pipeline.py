"""End-to-end video job: download → probe → transcode → poster → transcript → finalize.

This file is kept as a thin compose over `backend.video.steps` so the legacy
BullMQ worker path (one Python process, SSE back to the TS worker) still
works byte-identically to before. The Inngest pipeline calls the same step
functions directly through `ctx.step.run(...)` — see
`backend.inngest_app.video`.

Yields a stream of progress dicts. Final yield is either `ready` (with
artifact keys) or `failed`.
"""

from __future__ import annotations

from collections.abc import Iterator
from typing import Any

from backend.storage import key_allowed
from backend.video import steps
from backend.video.steps import StepError, artifact_base_key, cleanup_workdir


def run_video_job(
    *,
    video_id: str,
    source_key: str,
    original_name: str,
) -> Iterator[dict]:
    """Execute the video pipeline end-to-end. One SSE event per yield."""
    if not key_allowed(source_key):
        yield _failed(video_id, "storage", "The uploaded file is not reachable.")
        return

    try:
        yield from _run(video_id, source_key, original_name)
    finally:
        cleanup_workdir(video_id)


def _run(
    video_id: str,
    source_key: str,
    original_name: str,
) -> Iterator[dict]:
    base = artifact_base_key(video_id, source_key)

    try:
        downloaded = steps.step_download(
            video_id=video_id, source_key=source_key, original_name=original_name
        )
        meta = steps.step_probe(video_id=video_id, local_path=downloaded["localPath"])
        hls = steps.step_transcode_hls(
            video_id=video_id,
            source_key=source_key,
            original_name=original_name,
            local_path=downloaded["localPath"],
            meta=meta,
            artifact_base=base,
        )
        mp4 = steps.step_transcode_mp4(
            video_id=video_id,
            source_key=source_key,
            original_name=original_name,
            local_path=downloaded["localPath"],
            meta=meta,
            artifact_base=base,
        )
        poster = steps.step_poster(
            video_id=video_id,
            source_key=source_key,
            original_name=original_name,
            local_path=downloaded["localPath"],
            meta=meta,
            artifact_base=base,
        )
        transcript = steps.step_transcript(
            video_id=video_id,
            source_key=source_key,
            original_name=original_name,
            local_path=downloaded["localPath"],
            local_mp4_path=mp4.get("localMp4Path"),
            artifact_base=base,
        )
        ready = steps.step_finalize(
            video_id=video_id,
            meta=meta,
            hls=hls,
            mp4=mp4,
            poster=poster,
            transcript=transcript,
        )
    except StepError as exc:
        yield _failed(video_id, exc.code, exc.message)
        return

    yield {"event": "ready", "data": ready}


def _failed(video_id: str, code: str, message: str) -> dict[str, Any]:
    return {
        "event": "failed",
        "data": {"videoId": video_id, "code": code, "message": message[:2000]},
    }
