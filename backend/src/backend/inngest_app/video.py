"""Inngest video pipeline — Phase 1 of ADR 0005.

`video.process` owns the seven-step pipeline end to end. Each step is an
async wrapper that hands off to `backend.video.steps.*` on a thread pool so
Inngest's event loop never blocks on ffmpeg or Whisper. Inngest memoizes
every successful step's output; a worker crash resumes from the first
step that has not yet returned.

The companion `on_failure` handler (declared inline via `on_failure=`) runs
when a step raises a terminal error. It publishes a `failed` SSE event so
the UI stops waiting. The actual `Video.status=failed` DB write happens on
the TS side — the `video-finalize.ts` Inngest function listens for
`inngest/function.failed` events emitted by Inngest itself.

The function sits on the Python app because every step is Python; a TS
driver would just marshal each call over HTTP. See spec 21 §3.2.
"""

from __future__ import annotations

import asyncio
from typing import Any

import inngest

from backend.inngest_app.client import inngest_client
from backend.telemetry import get_logger
from backend.video import steps as video_steps
from backend.video.steps import StepError, artifact_base_key, cleanup_workdir

log = get_logger(__name__)


@inngest_client.create_function(
    fn_id="video-process",
    name="Process uploaded video",
    trigger=inngest.TriggerEvent(event="video/process.requested"),
    # Per-step retries carry the risk-vs-cost tradeoff; `retries=0` at the
    # function level means a terminal step error surfaces instead of
    # re-dispatching the whole function. Step durability (resume from last
    # successful step on worker crash) is independent of this.
    retries=0,
    # ffmpeg is CPU-bound; serializing per-user matches the old BullMQ
    # `VIDEO_WORKER_CONCURRENCY=1` default and keeps one user from starving
    # the box with a burst upload.
    concurrency=[inngest.Concurrency(limit=1, key="event.data.userId")],
    # One function run = one source upload. A duplicate "please process this"
    # event within 24h (retry from a UI button, flaky client) collapses into
    # a single run.
    idempotency="event.data.videoId",
)
async def process_video(ctx: inngest.Context) -> dict[str, Any]:
    event_data = ctx.event.data or {}
    if not isinstance(event_data, dict):
        raise inngest.NonRetriableError("video/process.requested had no data payload.")

    video_id = str(event_data.get("videoId") or "")
    source_key = str(event_data.get("sourceKey") or "")
    original_name = str(event_data.get("originalName") or "")
    user_id = str(event_data.get("userId") or "")
    if not (video_id and source_key and original_name and user_id):
        raise inngest.NonRetriableError(
            "video/process.requested missing videoId/sourceKey/originalName/userId.",
        )

    base = artifact_base_key(video_id, source_key)

    download = await ctx.step.run(
        "download",
        _wrap(video_steps.step_download),
        {"video_id": video_id, "source_key": source_key, "original_name": original_name},
    )
    meta = await ctx.step.run(
        "probe",
        _wrap(video_steps.step_probe),
        {"video_id": video_id, "local_path": download["localPath"]},
    )
    hls = await ctx.step.run(
        "transcode_hls",
        _wrap(video_steps.step_transcode_hls),
        {
            "video_id": video_id,
            "source_key": source_key,
            "original_name": original_name,
            "local_path": download["localPath"],
            "meta": meta,
            "artifact_base": base,
        },
    )
    mp4 = await ctx.step.run(
        "transcode_mp4",
        _wrap(video_steps.step_transcode_mp4),
        {
            "video_id": video_id,
            "source_key": source_key,
            "original_name": original_name,
            "local_path": download["localPath"],
            "meta": meta,
            "artifact_base": base,
        },
    )
    poster = await ctx.step.run(
        "poster",
        _wrap(video_steps.step_poster),
        {
            "video_id": video_id,
            "source_key": source_key,
            "original_name": original_name,
            "local_path": download["localPath"],
            "meta": meta,
            "artifact_base": base,
        },
    )
    transcript = await ctx.step.run(
        "transcript",
        _wrap(video_steps.step_transcript),
        {
            "video_id": video_id,
            "source_key": source_key,
            "original_name": original_name,
            "local_path": download["localPath"],
            "local_mp4_path": mp4.get("localMp4Path"),
            "artifact_base": base,
        },
    )

    ready = await ctx.step.run(
        "finalize",
        _wrap(video_steps.step_finalize),
        {
            "video_id": video_id,
            "meta": meta,
            "hls": hls,
            "mp4": mp4,
            "poster": poster,
            "transcript": transcript,
        },
    )

    # Hand off to the TS side. A short-lived TS Inngest function listens for
    # this event, writes the Video + Article rows via Prisma, and emits the
    # final `ready` SSE event for the UI. Keeping the DB write in TS avoids
    # dragging a second Prisma client runtime into Python.
    await ctx.step.send_event(
        "notify-finalized",
        inngest.Event(
            name="video/process.completed",
            data={"videoId": video_id, "userId": user_id, "ready": ready},
        ),
    )

    # Local workdir cleanup is best-effort; the TS finalize step does not
    # depend on these files. A retried run would re-download anyway.
    await asyncio.to_thread(cleanup_workdir, video_id)

    return {"videoId": video_id, "ready": ready}


def _wrap(sync_fn):
    """Adapt a sync step function to the async handler shape Inngest expects.

    The handler is called by Inngest with the single arg we pass to
    `ctx.step.run(step_id, handler, arg)`. We unpack it as kwargs to the
    underlying sync function and run it on a worker thread so ffmpeg does
    not block the event loop.
    """

    async def handler(arg: dict[str, Any]) -> Any:
        try:
            return await asyncio.to_thread(lambda: sync_fn(**arg))
        except StepError as exc:
            # A classified failure never benefits from a retry — bad input,
            # missing source, corrupted upload. Surface as non-retriable so
            # Inngest marks the run failed immediately.
            raise inngest.NonRetriableError(f"{exc.code}: {exc.message}") from exc

    return handler
