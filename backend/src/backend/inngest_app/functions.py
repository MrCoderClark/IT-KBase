"""Inngest functions — Python / FastAPI side.

Phase 0: smoke-test (`ping`) to verify registration + step dispatch.
Phase 1: `video.process` owns the seven-step video pipeline (spec 21).
Phase 2: `ingest.process` owns the six-step ingest pipeline (spec 23).
"""

from __future__ import annotations

from typing import Any

import inngest

from backend.inngest_app.client import inngest_client
from backend.inngest_app.ingest import ingest_process
from backend.inngest_app.video import process_video
from backend.telemetry import get_logger

log = get_logger(__name__)


@inngest_client.create_function(
    fn_id="test-ping-py",
    name="Smoke test (Python)",
    trigger=inngest.TriggerEvent(event="test/ping"),
)
async def ping(ctx: inngest.Context) -> dict[str, Any]:
    """Return ``pong`` and log the trigger payload.

    One tiny step so the dev-server UI shows step-level progress even on the
    smoke test — makes the pattern legible for the real multi-step functions
    we'll add in Phase 2.
    """

    async def build_greeting() -> str:
        payload = ctx.event.data or {}
        sender = payload.get("from", "unknown") if isinstance(payload, dict) else "unknown"
        return f"pong from techbase-backend, ack={sender}"

    greeting = await ctx.step.run("build-greeting", build_greeting)
    log.info("inngest.ping.ok", greeting=greeting)
    return {"ok": True, "greeting": greeting}


# All functions this app exposes to the Inngest fast_api.serve() handler.
functions: list[inngest.Function] = [ping, process_video, ingest_process]
