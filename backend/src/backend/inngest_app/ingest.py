"""Inngest ingest pipeline — Phase 2 of ADR 0005 (spec 23).

`ingest.process` owns the six-step pipeline: authorize → parse → segment →
extract → validate → finalize-event. Each step runs sync parser / LLM work
on a thread pool so Inngest's event loop never blocks on python-docx or
the OpenAI-compatible call. Inngest memoizes every successful step's
output, so a worker crash resumes from the first step that has not yet
returned.

The final step emits `ingest/document.completed`; the TS Inngest function
`ingestFinalize` (frontend/lib/inngest/ingest-finalize.ts) consumes that
event, writes the article via Prisma, and sends the `done` SSE event to
the ImportStepper. Keeping Prisma on the TS side matches the video
pipeline split from Phase 1.

Failure taxonomy (spec 23 §3.2):

- `inngest.NonRetriableError` — missing payload field, malformed source,
  LLM returns unparseable JSON after the repair pass. Terminates
  immediately.
- `inngest.RetryAfterError` — S3 503 on parse, LLM 429 on extract. The
  step reruns after the hinted delay, within the function's retry budget.
- Any other exception — retried per the function's `retries` (step
  durability means only the failing step reruns).
"""

from __future__ import annotations

import asyncio
import time
from typing import Any

import inngest

from backend.ingestion.progress import publish_stage
from backend.inngest_app.client import inngest_client
from backend.parse.docx import DocxError, parse_docx
from backend.parse.models import ParsedDraft
from backend.parse.pdf import PdfError, parse_pdf
from backend.parse.unstructured_fallback import UnstructuredError, parse_unstructured
from backend.parse.validate import validate_draft
from backend.extractors import get_extractor
from backend.storage import StorageError, download_object, key_owned
from backend.telemetry import get_logger

log = get_logger(__name__)

_MAX_BYTES = 25 * 1024 * 1024


@inngest_client.create_function(
    fn_id="ingest-process",
    name="Parse, structure and validate an uploaded document",
    trigger=inngest.TriggerEvent(event="ingest/document.requested"),
    # Per-step retries carry the work's own risk-vs-cost tradeoff; `retries=2`
    # at the function level means a terminal step error retries the failing
    # step twice. Step durability (memoized outputs) means parse / segment
    # run once and only the failing step reruns on a subsequent attempt.
    retries=2,
    concurrency=[
        # Global cap matches spec 23 §3.2 (slightly higher than the old
        # BullMQ concurrency=2 — the LLM wait dominates and the box has
        # headroom).
        inngest.Concurrency(limit=4),
        # Per-user cap keeps one admin importing 20 PDFs from starving
        # everyone else; matches the "fair share" policy spec 23 §3.2.
        inngest.Concurrency(limit=1, key="event.data.userId"),
    ],
    # One function run per IngestionJob id. A duplicate request inside 24h
    # (retry button, flaky client) collapses to one run — defense in depth
    # beside the explicit `id=jobId` the TS trigger already sets.
    idempotency="event.data.jobId",
)
async def ingest_process(ctx: inngest.Context) -> dict[str, Any]:
    event_data = ctx.event.data or {}
    if not isinstance(event_data, dict):
        raise inngest.NonRetriableError("ingest/document.requested had no data payload.")

    job_id = str(event_data.get("jobId") or "")
    user_id = str(event_data.get("userId") or "")
    source_key = str(event_data.get("sourceFileKey") or "")
    source_file_name = str(event_data.get("sourceFileName") or "")
    source_kind = str(event_data.get("sourceKind") or "")
    size_bytes = int(event_data.get("sizeBytes") or 0)
    if not (job_id and user_id and source_key and source_file_name and source_kind):
        raise inngest.NonRetriableError(
            "ingest/document.requested missing jobId/userId/sourceFileKey/sourceFileName/sourceKind."
        )

    authorized = await ctx.step.run(
        "authorize",
        _wrap(_step_authorize),
        {
            "job_id": job_id,
            "user_id": user_id,
            "source_key": source_key,
            "source_file_name": source_file_name,
            "source_kind": source_kind,
            "size_bytes": size_bytes,
        },
    )

    parsed = await ctx.step.run(
        "parse",
        _wrap(_step_parse),
        {
            "job_id": job_id,
            "source_key": source_key,
            "source_file_name": source_file_name,
            "source_kind": source_kind,
        },
    )

    segmented = await ctx.step.run(
        "segment",
        _wrap(_step_segment),
        {"job_id": job_id, "parser_draft": parsed["parserDraft"]},
    )

    extracted = await ctx.step.run(
        "extract",
        _wrap(_step_extract),
        {
            "job_id": job_id,
            "parser_draft": segmented["parserDraft"],
            "source_file_name": source_file_name,
        },
    )

    validated = await ctx.step.run(
        "validate",
        _wrap(_step_validate),
        {
            "job_id": job_id,
            "draft_proto": extracted["draftProto"],
            "parser_draft": segmented["parserDraft"],
        },
    )

    # Collect every stage's duration into the shape IngestTrace expects on
    # the TS side. `recordStage` in frontend/lib/ingestion/trace.ts appends
    # a `persisting` stage for us from inside ingestFinalize.
    trace = {
        "stages": [
            _stage_timing("parsing", parsed, detail=source_file_name),
            _stage_timing(
                "segmenting",
                segmented,
                detail=f"{segmented['segmentCount']} segment"
                + ("s" if segmented["segmentCount"] != 1 else ""),
            ),
            _stage_timing(
                "extracting", extracted, detail=extracted.get("extractDetail") or source_file_name
            ),
            _stage_timing("validating", validated, detail=validated.get("validateDetail") or ""),
        ],
        "totalMs": sum(
            int(row["durationMs"])
            for row in (parsed, segmented, extracted, validated)
        ),
    }
    if validated.get("outcome") == "succeeded_with_warnings" or validated.get("warnings"):
        trace["outcome"] = "succeeded_with_warnings"
        trace["warnings"] = list(validated.get("warnings") or [])

    # Final step: hand off to the TS finalize function, which writes the
    # article + flips IngestionJob.status via Prisma, then publishes the
    # terminal SSE event the ImportStepper closes on.
    await ctx.step.send_event(
        "notify-completed",
        inngest.Event(
            name="ingest/document.completed",
            data={
                "jobId": job_id,
                "userId": user_id,
                "sourceFileName": source_file_name,
                "parsedDraft": validated["parsedDraft"],
                "trace": trace,
                "outcome": validated.get("outcome") or "succeeded",
                "warnings": validated.get("warnings") or [],
            },
        ),
    )

    return {
        "jobId": job_id,
        "outcome": validated.get("outcome") or "succeeded",
        "warnings": validated.get("warnings") or [],
    }


# ─── Steps ──────────────────────────────────────────────────────────────────


def _step_authorize(
    *,
    job_id: str,
    user_id: str,
    source_key: str,
    source_file_name: str,
    source_kind: str,
    size_bytes: int,
) -> dict[str, Any]:
    """Validate the event payload and the S3 key.

    The IngestionJob row was created by `POST /api/upload/complete` right
    before it sent this event, so a Prisma lookup here would be defensive
    noise — the event never fires without the row. We still enforce two
    cheap invariants that catch malformed events early:

    - The S3 key must live under this user's prefix (`key_owned`).
    - `sourceKind` must be docx or pdf (what the parser can handle).
    - `sizeBytes` must be within the 25 MB per-ingest cap.

    Any failure is non-retriable: a malformed event never becomes a well
    formed one on retry.
    """
    started = time.perf_counter()
    publish_stage(job_id, "parsing", "started", detail="Reading the document", progress=0.05)
    if source_kind not in {"docx", "pdf"}:
        _fail(job_id, "parsing", "That file is not a supported document kind.")
        raise inngest.NonRetriableError(f"Unsupported sourceKind: {source_kind!r}")
    if not key_owned(source_key, user_id):
        _fail(job_id, "parsing", "That file is not in storage.")
        raise inngest.NonRetriableError("sourceFileKey does not belong to the import user.")
    if size_bytes and size_bytes > _MAX_BYTES:
        _fail(job_id, "parsing", "That file is larger than 25 MB.")
        raise inngest.NonRetriableError("sourceFile is larger than the 25 MB cap.")
    return {"durationMs": _ms_since(started)}


def _step_parse(
    *,
    job_id: str,
    source_key: str,
    source_file_name: str,
    source_kind: str,
) -> dict[str, Any]:
    """Download the source and run the primary parser, with unstructured fallback."""
    started = time.perf_counter()
    try:
        data = download_object(source_key)
    except StorageError as exc:
        _fail(job_id, "parsing", str(exc))
        raise inngest.NonRetriableError(f"storage: {exc}") from exc

    if len(data) > _MAX_BYTES:
        _fail(job_id, "parsing", "That file is larger than 25 MB.")
        raise inngest.NonRetriableError("sourceFile is larger than the 25 MB cap.")

    parser: ParsedDraft
    detail = source_file_name
    if source_kind == "pdf":
        if not data.startswith(b"%PDF"):
            _fail(job_id, "parsing", "That file is not a valid PDF.")
            raise inngest.NonRetriableError("sourceFile is not a valid PDF.")
        try:
            parser = parse_pdf(data, source_file_name)
        except PdfError as primary:
            log.warning("ingest.parse.primary_failed", job_id=job_id, error=str(primary))
            try:
                parser = parse_unstructured(data, source_file_name)
                detail = f"{source_file_name} (low fidelity)"
            except UnstructuredError as fallback:
                _fail(job_id, "parsing", str(primary))
                raise inngest.NonRetriableError(f"parse: {primary}") from fallback
    else:
        if len(data) < 4 or data[:2] != b"PK":
            _fail(job_id, "parsing", "That file is not a valid Word document.")
            raise inngest.NonRetriableError("sourceFile is not a valid Word document.")
        try:
            parser = parse_docx(data, source_file_name)
        except DocxError as primary:
            log.warning("ingest.parse.primary_failed", job_id=job_id, error=str(primary))
            try:
                parser = parse_unstructured(data, source_file_name)
                detail = f"{source_file_name} (low fidelity)"
            except UnstructuredError as fallback:
                _fail(job_id, "parsing", str(primary))
                raise inngest.NonRetriableError(f"parse: {primary}") from fallback

    duration_ms = _ms_since(started)
    publish_stage(
        job_id,
        "parsing",
        "succeeded",
        detail=detail,
        progress=0.28,
        duration_ms=duration_ms,
    )
    return {
        "durationMs": duration_ms,
        "parserDraft": _parser_to_payload(parser),
    }


def _step_segment(*, job_id: str, parser_draft: dict[str, Any]) -> dict[str, Any]:
    """Thin pass-through step — the segmenter already ran inside `parse`.

    Kept as its own Inngest step so the ImportStepper's `segmenting` slot
    gets its own entry/exit events (and any future segmentation work has
    a home that does not reparse the source).
    """
    started = time.perf_counter()
    publish_stage(job_id, "segmenting", "started", detail="Mapping headings", progress=0.32)
    segments = list(parser_draft.get("ingestSegments") or [])
    duration_ms = _ms_since(started)
    publish_stage(
        job_id,
        "segmenting",
        "succeeded",
        detail=f"{len(segments)} segment{'s' if len(segments) != 1 else ''}",
        progress=0.4,
        duration_ms=duration_ms,
    )
    return {
        "durationMs": duration_ms,
        "segmentCount": len(segments),
        "parserDraft": parser_draft,
    }


def _step_extract(
    *,
    job_id: str,
    parser_draft: dict[str, Any],
    source_file_name: str,
) -> dict[str, Any]:
    """Call the pluggable `KBExtractor` to structure the parser draft."""
    started = time.perf_counter()
    publish_stage(
        job_id, "extracting", "started", detail="Structuring the article", progress=0.45
    )
    parser = _parser_from_payload(parser_draft)
    extractor = get_extractor()
    # Deliberately no try/except: an LLM timeout or 5xx is legitimately
    # retry-worthy, and Inngest's function-level retry budget handles it.
    # If the budget is exhausted, ingestOnFailure records the terminal
    # failure. A classified failure (e.g. KBExtractor returning an obvious
    # structural error) should surface as `inngest.NonRetriableError` from
    # inside the extractor — that stops retries without a second-guessing
    # catch here.
    draft_proto = extractor.structure(parser)
    duration_ms = _ms_since(started)
    detail = (draft_proto.title or "").strip() or source_file_name
    publish_stage(
        job_id,
        "extracting",
        "succeeded",
        detail=detail,
        progress=0.82,
        duration_ms=duration_ms,
    )
    return {
        "durationMs": duration_ms,
        "extractDetail": detail,
        "draftProto": _parser_to_payload(draft_proto),
    }


def _step_validate(
    *,
    job_id: str,
    draft_proto: dict[str, Any],
    parser_draft: dict[str, Any],
) -> dict[str, Any]:
    """Post-extract validate rules + low-fidelity parser fallback."""
    started = time.perf_counter()
    publish_stage(
        job_id, "validating", "started", detail="Checking the draft", progress=0.88
    )
    proto = _fold_reading_notes(_parser_from_payload(draft_proto))
    parser_fallback = _fold_reading_notes(_parser_from_payload(parser_draft))

    result = validate_draft(proto, parser_draft=parser_fallback)
    final = result.draft
    warnings = list(result.warnings or [])
    if final.validationWarnings:
        # Deduplicate while preserving order, same as the SSE route did.
        warnings = list(dict.fromkeys([*final.validationWarnings, *warnings]))
        final = final.model_copy(update={"validationWarnings": warnings})

    if not final.title.strip() or not _draft_has_content(final):
        _fail(job_id, "validating", "That document has no text to import.")
        raise inngest.NonRetriableError("empty: no text to import")

    outcome = (
        "succeeded_with_warnings"
        if result.low_confidence or final.lowConfidence or final.lowFidelitySource or warnings
        else "succeeded"
    )
    duration_ms = _ms_since(started)
    detail = "Draft ready with warnings" if outcome == "succeeded_with_warnings" else "Draft ready"
    publish_stage(
        job_id,
        "validating",
        "succeeded",
        detail=detail,
        progress=0.96,
        duration_ms=duration_ms,
    )
    return {
        "durationMs": duration_ms,
        "validateDetail": detail,
        "outcome": outcome,
        "warnings": warnings,
        "parsedDraft": _parsed_to_payload_for_ts(final),
    }


# ─── Helpers ────────────────────────────────────────────────────────────────


def _wrap(sync_fn):
    """Adapt a sync step function to the async handler Inngest expects.

    Matches the pattern `backend.inngest_app.video._wrap` uses — unpack the
    single dict arg as kwargs and run on a worker thread so parser I/O
    does not block the event loop.
    """

    async def handler(arg: dict[str, Any]) -> Any:
        return await asyncio.to_thread(lambda: sync_fn(**arg))

    return handler


def _parser_to_payload(draft: ParsedDraft) -> dict[str, Any]:
    """Serialize `ParsedDraft` including the two `exclude=True` fields.

    `ingestSegments` and `readingNotes` are excluded from the API response
    (they are internal to the parser → extract → validate chain). Pydantic
    v2's `model_dump` honors that by default, so we merge them back in
    explicitly when passing between Inngest steps.
    """
    payload = draft.model_dump(mode="json")
    payload["ingestSegments"] = list(draft.ingestSegments or [])
    payload["readingNotes"] = draft.readingNotes
    return payload


def _parser_from_payload(payload: dict[str, Any]) -> ParsedDraft:
    return ParsedDraft.model_validate(payload)


def _parsed_to_payload_for_ts(draft: ParsedDraft) -> dict[str, Any]:
    """Serialize the final draft for the `ingest/document.completed` event.

    The TS side only needs the public fields — `parsedToDraft` on the
    frontend consumes `components["schemas"]["ParsedDraft"]`, which the
    OpenAPI schema generates with `exclude=True` fields dropped. So we
    omit `ingestSegments` + `readingNotes` here on purpose.
    """
    return draft.model_dump(mode="json")


def _fold_reading_notes(draft: ParsedDraft) -> ParsedDraft:
    """Mirror `backend.api.parse._fold_reading_notes` (kept local to avoid
    importing the SSE module just for one tiny helper)."""
    if not draft.readingNotes:
        return draft
    overview = f"{draft.overview}\n\n{draft.readingNotes}".strip()
    return draft.model_copy(update={"overview": overview, "readingNotes": ""})


def _draft_has_content(draft: ParsedDraft) -> bool:
    if draft.overview.strip() or draft.prerequisites or draft.verification:
        return True
    if draft.verificationCode.strip() or draft.troubleshooting:
        return True
    return any(
        step.title.strip() or step.body.strip() or step.code.strip() or step.images
        for step in draft.steps
    )


def _stage_timing(stage: str, step_result: dict[str, Any], *, detail: str) -> dict[str, Any]:
    return {
        "stage": stage,
        "durationMs": int(step_result.get("durationMs") or 0),
        "detail": detail,
    }


def _ms_since(started: float) -> int:
    return max(0, int((time.perf_counter() - started) * 1000))


def _fail(job_id: str, stage: str, message: str) -> None:
    """Emit the stage's `failed` progress marker.

    Deliberately does not publish the terminal `failed` event on the SSE
    stream — Inngest may retry the step. A premature terminal event would
    settle the browser's EventSource before the retry even runs. The TS
    `ingestOnFailure` function emits the terminal `failed` event once
    Inngest exhausts the retry budget.
    """
    publish_stage(job_id, stage, "failed", detail=message)
