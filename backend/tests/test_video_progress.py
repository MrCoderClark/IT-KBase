"""The Redis publisher is fail-soft: without a REDIS_URL it must no-op."""

from __future__ import annotations

import pytest

from backend.config import get_settings
from backend.video import progress


@pytest.fixture(autouse=True)
def _clear_client_cache() -> None:
    progress.reset_client_cache()
    get_settings.cache_clear()
    yield
    progress.reset_client_cache()
    get_settings.cache_clear()


def test_publish_without_redis_url_does_not_raise(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.delenv("TB_REDIS_URL", raising=False)
    # The publishers should be callable with no Redis configured — Inngest step
    # durability must not depend on the UI progress stream.
    progress.publish_stage("vidX", "download", "running", "no redis")
    progress.publish_detail("vidX", "transcode", 50, "halfway")
    progress.publish_failed("vidX", "x", "boom")


def test_events_key_matches_ts_shape() -> None:
    assert progress.events_key("abc") == "videos:abc:events"
