"""POST /v1/videos/process — run the ffmpeg + poster pipeline, stream SSE progress.

See Docs/specs/22-videos.md.
"""

from __future__ import annotations

import json
from collections.abc import Iterator

from fastapi import APIRouter, Depends, HTTPException
from fastapi.responses import StreamingResponse
from pydantic import BaseModel, Field

from auth_py import Principal
from backend.policy import require_capability
from backend.telemetry import get_logger
from backend.video.pipeline import run_video_job

log = get_logger(__name__)


class VideoProcessBody(BaseModel):
    videoId: str = Field(min_length=1, max_length=120)
    sourceKey: str = Field(min_length=1, max_length=400)
    originalName: str = Field(min_length=1, max_length=200)


def build_video_router(dependency) -> APIRouter:
    router = APIRouter(tags=["video"])
    get_principal = Depends(dependency)

    @router.post("/v1/videos/process")
    async def process(
        body: VideoProcessBody,
        principal: Principal = get_principal,
    ):
        require_capability(principal, "article.create", detail="You cannot process videos.")
        if "video" not in body.sourceKey.split("/") and not body.sourceKey.startswith("uploads/"):
            raise HTTPException(status_code=422, detail="That video file is not in storage.")
        log.info("video.process.start", video_id=body.videoId, key=body.sourceKey)
        return StreamingResponse(
            _stream(body),
            media_type="text/event-stream",
            headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"},
        )

    return router


def _stream(body: VideoProcessBody) -> Iterator[str]:
    for payload in run_video_job(
        video_id=body.videoId,
        source_key=body.sourceKey,
        original_name=body.originalName,
    ):
        event_name = payload.get("event") or "progress"
        data = payload.get("data") or {}
        yield f"event: {event_name}\ndata: {json.dumps(data, default=str)}\n\n"
