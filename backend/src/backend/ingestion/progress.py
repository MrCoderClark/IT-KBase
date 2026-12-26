"""Publish ingest pipeline progress to the Redis stream `jobs:{id}:events`.

The TS SSE route at /api/jobs/{jobId}/stream tails this same stream (see
frontend/lib/ingestion/job-events.ts), so the event shape here must stay in
lockstep with the `JobStreamEvent` union on that side.

The Inngest `ingest.process` function calls `publish_stage(...)` at each
step boundary (started / succeeded / failed). Together with the final SSE
events the TS `ingestFinalize` function emits after save-article, this
drives the same ImportStepper UI the old BullMQ worker drove, byte-for-byte.

Fail-soft on purpose: if Redis is unreachable we log + skip. The pipeline
still completes; only the live stepper loses motion. A later refresh picks
up the terminal DB state the same way it does for a finished job.
"""

from __future__ import annotations

import json
from datetime import UTC, datetime
from functools import lru_cache
from typing import Any

from backend.config import get_settings
from backend.telemetry import get_logger

log = get_logger(__name__)

EVENT_STREAM_MAX_LEN = 500
EVENT_STREAM_TTL_SECONDS = 24 * 60 * 60


def events_key(job_id: str) -> str:
    """Match frontend/lib/ingestion/job-events.ts `jobEventsKey`."""
    return f"jobs:{job_id}:events"


def publish_stage(
    job_id: str,
    stage: str,
    status: str,
    *,
    detail: str = "",
    progress: float = 0,
    duration_ms: int | None = None,
) -> None:
    """Emit a step-boundary progress event.

    ``stage`` matches the ImportStepper slot (``parsing`` / ``segmenting`` /
    ``extracting`` / ``validating`` / ``done``). ``status`` is one of
    ``started`` / ``succeeded`` / ``failed``. The payload shape is the one
    `ProgressEvent` already defines on the FastAPI side.
    """
    _publish(
        job_id,
        "progress",
        {
            "jobId": job_id,
            "ts": datetime.now(UTC).isoformat().replace("+00:00", "Z"),
            "stage": stage,
            "status": status,
            "detail": detail[:500],
            "progress": max(0.0, min(1.0, float(progress))),
            "durationMs": duration_ms,
        },
    )


def publish_failed(job_id: str, code: str, message: str) -> None:
    _publish(
        job_id,
        "failed",
        {"jobId": job_id, "code": code, "message": message[:2000]},
    )


def _publish(job_id: str, event_type: str, data: dict[str, Any]) -> None:
    client = _client()
    if client is None:
        return
    try:
        key = events_key(job_id)
        payload = json.dumps(data, default=str)
        pipe = client.pipeline(transaction=False)
        pipe.xadd(
            key,
            {"type": event_type, "data": payload},
            maxlen=EVENT_STREAM_MAX_LEN,
            approximate=True,
        )
        pipe.expire(key, EVENT_STREAM_TTL_SECONDS)
        pipe.execute()
    except Exception as exc:  # log and continue — progress is best-effort
        log.warning("ingest.progress.publish_failed", job_id=job_id, error=str(exc))


@lru_cache(maxsize=1)
def _client() -> Any | None:
    """Lazy import + construct — keeps the module importable without `redis`."""
    url = get_settings().redis_url.strip()
    if not url:
        return None
    try:
        import redis

        return redis.Redis.from_url(url, decode_responses=True)
    except Exception as exc:
        log.warning("ingest.progress.redis_init_failed", error=str(exc))
        return None


def reset_client_cache() -> None:
    """Used by tests to force a reconnect after swapping env."""
    _client.cache_clear()
