"""POST /v1/videos/process — run the ffmpeg + poster pipeline, stream SSE progress.

See Docs/specs/22-videos.md.
"""

from __future__ import annotations

import asyncio
import json
from collections.abc import Iterator

from fastapi import APIRouter, Depends, HTTPException, Query
from fastapi.responses import Response, StreamingResponse
from pydantic import BaseModel, Field

from auth_py import Principal
from backend.policy import require_capability
from backend.storage import StorageError, download_object, key_allowed
from backend.telemetry import get_logger
from backend.video.pipeline import run_video_job

log = get_logger(__name__)

# Serve-through content-type map for the artifact proxy. Keys are the suffix
# of the stored artifact; callers get a correct Content-Type for HLS playback.
_READ_CONTENT_TYPES: dict[str, str] = {
    ".m3u8": "application/vnd.apple.mpegurl",
    ".ts":   "video/mp2t",
    ".mp4":  "video/mp4",
    ".jpg":  "image/jpeg",
    ".jpeg": "image/jpeg",
    ".png":  "image/png",
    ".vtt":  "text/vtt",
    ".json": "application/json",
}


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

    @router.get("/v1/videos/object")
    async def read_object(
        key: str = Query(min_length=1, max_length=400),
        principal: Principal = get_principal,
    ) -> Response:
        """Stream a video artifact (HLS segment, poster, download.mp4) to Next.

        The Next route /api/videos/[id]/segment/* is the gate: it resolves the
        path against the Video row and rejects anyone who cannot read that
        article. This endpoint trusts the caller once the assertion is valid.
        """
        require_capability(principal, "article.read", detail="You cannot read video artifacts.")
        if not key_allowed(key):
            raise HTTPException(status_code=422, detail="That object is not addressable.")
        try:
            data = await asyncio.to_thread(download_object, key)
        except StorageError as exc:
            raise HTTPException(status_code=404, detail=str(exc)) from exc
        suffix = ""
        lower = key.lower()
        for ext in _READ_CONTENT_TYPES:
            if lower.endswith(ext):
                suffix = ext
                break
        return Response(
            content=data,
            media_type=_READ_CONTENT_TYPES.get(suffix, "application/octet-stream"),
            headers={"Cache-Control": "private, max-age=60"},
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
