"""Publish video pipeline progress to the Redis stream `videos:{id}:events`.

The TS SSE route at /api/videos/{id}/progress/stream tails this same stream
(see frontend/lib/video/events.ts), so the event shape here must stay in
lockstep with the `VideoProgressEvent` union on that side.

The Inngest `video.process` function calls `publish_stage(...)` at each step
boundary (started / completed / failed) and the ffmpeg + Whisper callbacks
call `publish_detail(...)` once a second. Together they drive the same UI
progress bar that the old BullMQ worker drove.

Fail-soft on purpose: if Redis is unreachable we log + skip. The pipeline
still completes; only the live UI bar loses motion. A later refresh picks
up the terminal DB state the same way it does for a finished job.
"""

from __future__ import annotations

import json
from functools import lru_cache
from typing import Any

from backend.config import get_settings
from backend.telemetry import get_logger

log = get_logger(__name__)

EVENT_STREAM_MAX_LEN = 500
EVENT_STREAM_TTL_SECONDS = 24 * 60 * 60


def events_key(video_id: str) -> str:
    """Match frontend/lib/video/events.ts `videoEventsKey`."""
    return f"videos:{video_id}:events"


def publish_detail(video_id: str, stage: str, pct: int, detail: str) -> None:
    """Emit a per-second ffmpeg / Whisper update. Non-fatal if Redis is down."""
    _publish(
        video_id,
        "progress",
        {
            "videoId": video_id,
            "stage": stage,
            "status": "running",
            "percent": max(0, min(100, int(pct))),
            "detail": detail[:500],
        },
    )


def publish_stage(video_id: str, stage: str, status: str, detail: str = "") -> None:
    """Emit a step-boundary event. `status` is one of running/done/skipped/failed."""
    percent = 100 if status in {"done", "skipped", "failed"} else 0
    _publish(
        video_id,
        "progress",
        {
            "videoId": video_id,
            "stage": stage,
            "status": status,
            "percent": percent,
            "detail": detail[:500],
        },
    )


def publish_failed(video_id: str, code: str, message: str) -> None:
    _publish(
        video_id,
        "failed",
        {"videoId": video_id, "code": code, "message": message[:2000]},
    )


def publish_ready(video_id: str, data: dict[str, Any]) -> None:
    """Fired by the TS finalize function after the DB row flips to `ready`.

    The Python side normally does not call this — the Inngest `video-process`
    function returns artifact keys and a TS Inngest function picks them up,
    writes the Video row, and then calls here. Exposed in this module so that
    the one-process fallback path (ingest CLI, tests) can emit it too.
    """
    _publish(video_id, "ready", data)


def _publish(video_id: str, event_type: str, data: dict[str, Any]) -> None:
    client = _client()
    if client is None:
        return
    try:
        key = events_key(video_id)
        payload = json.dumps(data, default=str)
        pipe = client.pipeline(transaction=False)
        pipe.xadd(key, {"type": event_type, "data": payload}, maxlen=EVENT_STREAM_MAX_LEN, approximate=True)
        pipe.expire(key, EVENT_STREAM_TTL_SECONDS)
        pipe.execute()
    except Exception as exc:  # log and continue — progress is best-effort
        log.warning("video.progress.publish_failed", video_id=video_id, error=str(exc))


@lru_cache(maxsize=1)
def _client() -> Any | None:
    """Lazy import + construct — keeps the module importable without `redis`.

    Tests that never touch the publisher can run without the extra dep; the
    production path imports it on the first call.
    """
    url = get_settings().redis_url.strip()
    if not url:
        return None
    try:
        import redis

        return redis.Redis.from_url(url, decode_responses=True)
    except Exception as exc:
        log.warning("video.progress.redis_init_failed", error=str(exc))
        return None


def reset_client_cache() -> None:
    """Used by tests to force a reconnect after swapping env."""
    _client.cache_clear()
