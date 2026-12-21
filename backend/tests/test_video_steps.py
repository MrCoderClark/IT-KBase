"""Unit tests for the resumable video pipeline steps (spec 21).

These never shell out to ffmpeg or Whisper. S3 download/upload is stubbed,
`progress.publish_*` is swallowed (no Redis), and the ffmpeg/Whisper
wrappers are monkeypatched with no-ops. The focus is on orchestration:

  - step_download is idempotent on cached file + re-downloads when missing
  - _ensure_local re-fetches from S3 when the local path was pruned
  - step_finalize assembles the ready payload correctly (incl. skipped
    transcript)
  - StepError on storage failure propagates with the right code
"""

from __future__ import annotations

from dataclasses import asdict
from pathlib import Path

import pytest

from backend.storage import StorageError
from backend.video import steps as video_steps
from backend.video.probe import VideoProbe
from backend.video.steps import StepError


@pytest.fixture(autouse=True)
def _redirect_workdir(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    """Every test gets its own workdir — don't pollute the project tree."""
    monkeypatch.setattr(video_steps, "work_root", lambda: tmp_path)


@pytest.fixture(autouse=True)
def _silence_publishers(monkeypatch: pytest.MonkeyPatch) -> None:
    """The Redis publisher is a side-effect; tests don't need it."""
    monkeypatch.setattr(video_steps, "publish_stage", lambda *a, **k: None)
    monkeypatch.setattr(video_steps, "publish_detail", lambda *a, **k: None)
    monkeypatch.setattr(video_steps, "publish_failed", lambda *a, **k: None)


def _sample_meta() -> dict:
    return asdict(
        VideoProbe(
            duration_seconds=12.5,
            width=1280,
            height=720,
            video_codec="h264",
            audio_codec="aac",
            container="mp4",
            bitrate=1_500_000,
        )
    )


# ─── step_download ─────────────────────────────────────────────────────────


def test_step_download_writes_source_to_workdir(monkeypatch: pytest.MonkeyPatch) -> None:
    payload = b"source-bytes" * 100
    monkeypatch.setattr(video_steps, "download_object", lambda _key: payload)

    out = video_steps.step_download(
        video_id="vid1", source_key="uploads/u/orig.mp4", original_name="orig.mp4"
    )

    local = Path(out["localPath"])
    assert local.exists()
    assert local.read_bytes() == payload
    assert out["bytes"] == len(payload)


def test_step_download_is_idempotent_on_cached_file(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    calls: list[str] = []

    def fake_download(key: str) -> bytes:
        calls.append(key)
        return b"first-copy"

    monkeypatch.setattr(video_steps, "download_object", fake_download)

    first = video_steps.step_download(
        video_id="vid2", source_key="uploads/u/x.mp4", original_name="x.mp4"
    )
    second = video_steps.step_download(
        video_id="vid2", source_key="uploads/u/x.mp4", original_name="x.mp4"
    )

    assert first == second
    assert calls == ["uploads/u/x.mp4"], "cached file must not re-download"


def test_step_download_raises_step_error_on_storage_failure(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    def fail(_key: str) -> bytes:
        raise StorageError("gone")

    monkeypatch.setattr(video_steps, "download_object", fail)

    with pytest.raises(StepError) as exc:
        video_steps.step_download(
            video_id="vid3", source_key="uploads/u/gone.mp4", original_name="gone.mp4"
        )
    assert exc.value.code == "storage"


# ─── _ensure_local ─────────────────────────────────────────────────────────


def test_ensure_local_refetches_when_file_missing(
    monkeypatch: pytest.MonkeyPatch, tmp_path: Path
) -> None:
    payload = b"re-fetched"
    monkeypatch.setattr(video_steps, "download_object", lambda _key: payload)

    stale_path = tmp_path / "no-such-file.mp4"
    out = video_steps._ensure_local(
        video_id="vid4",
        source_key="uploads/u/a.mp4",
        original_name="a.mp4",
        local_path=str(stale_path),
    )
    assert out.exists()
    assert out.read_bytes() == payload


def test_ensure_local_uses_existing_file_when_present(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    called = False

    def fake_download(_key: str) -> bytes:
        nonlocal called
        called = True
        return b"x"

    monkeypatch.setattr(video_steps, "download_object", fake_download)
    # Prime the workdir with a cached copy via step_download, then ensure_local
    # should accept it without a refetch.
    monkeypatch.setattr(video_steps, "download_object", lambda _k: b"cached-bytes")
    cached = video_steps.step_download(
        video_id="vid5", source_key="uploads/u/b.mp4", original_name="b.mp4"
    )

    monkeypatch.setattr(video_steps, "download_object", fake_download)
    out = video_steps._ensure_local(
        video_id="vid5",
        source_key="uploads/u/b.mp4",
        original_name="b.mp4",
        local_path=cached["localPath"],
    )
    assert out.read_bytes() == b"cached-bytes"
    assert called is False


# ─── step_finalize ─────────────────────────────────────────────────────────


def test_step_finalize_assembles_full_ready_payload() -> None:
    meta = _sample_meta()
    hls = {
        "masterPlaylistKey": "uploads/u/videos/vid7/hls/master.m3u8",
        "variantKeys": {"720p": ["uploads/u/videos/vid7/hls/720p/index.m3u8"]},
    }
    mp4 = {"downloadMp4Key": "uploads/u/videos/vid7/download.mp4"}
    poster = {"posterKey": "uploads/u/videos/vid7/poster.jpg"}
    transcript = {
        "captionsKey": "uploads/u/videos/vid7/transcript/en.vtt",
        "transcriptKey": "uploads/u/videos/vid7/transcript/en.txt",
        "chapters": [{"t": 0, "title": "Intro"}],
    }

    ready = video_steps.step_finalize(
        video_id="vid7",
        meta=meta,
        hls=hls,
        mp4=mp4,
        poster=poster,
        transcript=transcript,
    )

    assert ready["videoId"] == "vid7"
    assert ready["duration"] == pytest.approx(12.5)
    assert ready["width"] == 1280
    assert ready["masterPlaylistKey"] == hls["masterPlaylistKey"]
    assert ready["downloadMp4Key"] == mp4["downloadMp4Key"]
    assert ready["captionsKey"] == transcript["captionsKey"]
    assert ready["chapters"] == transcript["chapters"]


def test_step_finalize_handles_skipped_transcript() -> None:
    meta = _sample_meta()
    ready = video_steps.step_finalize(
        video_id="vid8",
        meta=meta,
        hls={"masterPlaylistKey": "m", "variantKeys": {}},
        mp4={"downloadMp4Key": "d"},
        poster={"posterKey": "p"},
        transcript={"skipped": True, "reason": "whisper boom"},
    )
    assert ready["captionsKey"] is None
    assert ready["transcriptKey"] is None
    assert ready["chapters"] == []


# ─── artifact_base_key ─────────────────────────────────────────────────────


def test_artifact_base_key_preserves_owner_prefix() -> None:
    assert (
        video_steps.artifact_base_key("vidA", "uploads/alice/abc/source.mp4")
        == "uploads/alice/videos/vidA"
    )


def test_artifact_base_key_falls_back_when_prefix_missing() -> None:
    assert video_steps.artifact_base_key("vidB", "weird-key") == "uploads/user/videos/vidB"
