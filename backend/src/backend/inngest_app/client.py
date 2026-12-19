"""Inngest client — Python / FastAPI side.

Phase 0 scaffolding: a single smoke-test function exercises this client.
Phase 2 adds real ingest-pipeline functions on top.

In dev mode (default), the client talks to the local Inngest dev server at
http://localhost:8288 and needs no signing key. For production (Phase 2+),
set INNGEST_EVENT_KEY + INNGEST_SIGNING_KEY env vars; the SDK reads them
automatically.
"""

from __future__ import annotations

import os

import inngest

inngest_client = inngest.Inngest(
    app_id="techbase-backend",
    # inngest-python reads INNGEST_DEV / INNGEST_BASE_URL / INNGEST_SIGNING_KEY
    # from env when these are left unset.
    is_production=os.getenv("INNGEST_ENV", "development") == "production",
)
