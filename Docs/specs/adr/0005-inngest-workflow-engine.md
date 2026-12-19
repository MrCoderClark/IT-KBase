# ADR 0005: Adopt Inngest as the workflow engine for long-running jobs

- **Status:** Accepted (Phase 0 landed)
- **Date:** 2026-12-19
- **Deciders:** Joe Clark
- **Context:** videos roadmap wrap-up; moving on from BullMQ + custom SSE for the
  Whisper / ingest pipelines.

## Context

TechBase runs two long-running job pipelines:

1. **Video processing** — ffmpeg transcode, poster extraction, Whisper
   transcription, chapter detection, HLS variant upload. Minutes-long on
   realistic inputs.
2. **Document ingestion** — DOCX/PDF parse, LLM structuring, draft persist.
   Tens-of-seconds on typical inputs, minutes on long PDFs.

Both pipelines today use **BullMQ** (Redis-backed) with a Node worker (`TechBase-VideoWorker`,
`TechBase-IngestWorker`, `TechBase-AssistantWorker`), with a parallel Redis stream
(`videos:{id}:events`, …) used only to relay per-stage progress to the browser
over SSE.

Pain points this architecture leaves on the table, surfaced during the videos
phase-6 progress-bar discussion:

- **No step-level durability.** If the worker crashes mid-transcode on a
  30-minute lecture, the job restarts from zero.
- **No resume on browser close.** The SSE stream is ephemeral — close the tab
  and reopen it mid-pipeline and the UI shows "Queued" until the whole job
  finishes.
- **No step-level retries.** A flaky S3 upload fails the whole job; the user
  retries from scratch.
- **Poor operability.** Debugging a stuck job means digging through Redis
  streams and worker stderr. No dashboard, no history, no "show me every job
  this user kicked off in the last hour".

A durable workflow engine solves all four. Evaluated:

- **Temporal** — battle-hardened at Netflix / Snap scale. Requires its own
  server (Cassandra or Postgres), plus a worker SDK per language. Heavier
  ops footprint than we need for a KB app. Good TS + Python SDKs.
- **Inngest** — step-level durable functions with first-class TS and Python
  SDKs, a web UI built in, self-hostable via a single Docker image.
  Production mode backs onto Postgres + Redis — both of which we already run.
  Lighter ops than Temporal; sufficient for our scale (dozens of concurrent
  pipelines, not thousands).
- **Status quo (BullMQ + custom glue)** — we'd be reinventing durability,
  retries, and observability on top of BullMQ. Weeks of custom code for what
  Inngest gives us out of the box.

## Decision

Adopt **Inngest** (self-hosted) as the workflow engine for the video and
ingest pipelines. Migrate incrementally:

- **Phase 0 (this ADR):** infra + smoke tests only. Nothing user-visible
  changes. `infra/inngest/docker-compose.yml` runs the dev-mode binary;
  `frontend/lib/inngest/*` + `backend/src/backend/inngest_app/*` wire up
  each SDK with one "ping" function each.
- **Phase 1:** migrate the video pipeline (`feat/inngest-video-pipeline`).
  Steps: `download → probe → transcode → poster → transcript → upload →
  finalize`, each with step-level retries + timeouts. `TechBase-VideoWorker`
  is decommissioned.
- **Phase 2:** migrate the ingest + assistant pipelines
  (`feat/inngest-ingest-pipeline`). `TechBase-IngestWorker` and
  `TechBase-AssistantWorker` are decommissioned.
- **Phase 3:** observability — admin panel for stuck/failed jobs, OTEL
  wiring, runbook.

### Deployment

- **Local / phase 0:** `inngest/inngest:latest` in Docker Desktop, `inngest dev`
  mode. In-memory state; no Postgres / Redis config needed.
- **Production (phase 1+):** same image, `inngest start` mode, pointed at our
  existing Postgres (new schema `inngest`) and Memurai Redis. Runs on this
  Windows box via Docker Desktop, or on a Linux container host if we ever move
  off Windows. No Windows service wrapping needed — Docker Desktop restarts
  it on boot.

### UI progress model

We keep the Redis stream for **mid-step granular progress** (Whisper per-segment,
ffmpeg per-second). Inngest Realtime gets **stage-level** status (started /
running / done / failed per step). The UI subscribes to both — Inngest for
"which stage are we on", Redis for "47% through Whisper".

This avoids spamming Inngest Realtime with sub-second progress events it isn't
designed for, while letting us keep the hard-won granular progress UX from
the video roadmap's phase 6.

## Consequences

**Positive**

- Durable workflow state → crash-resume + browser-close-resume for free.
- Step-level retries + timeouts without custom code.
- Inngest UI replaces manual log digging for ops.
- Both runtimes (TS + Python) register functions against the same engine,
  so a workflow spanning both is trivial (not needed today, nice to have).

**Negative**

- New runtime dependency (Docker service). Mitigated: Docker Desktop is
  already installed; the image is small (~70 MB).
- New SDK learning curve for anyone touching the pipelines.
- Dual progress sources (Inngest + Redis) in the UI. Mitigated by
  encapsulating the subscription logic once.
- BullMQ stays in the codebase during the phase transition — we'll have
  two queueing systems for a few weeks. Explicit decommission steps at the
  end of Phase 1 and Phase 2 keep this bounded.

**Neutral**

- Postgres + Redis load goes up a little (Inngest writes workflow state).
  Both are nowhere near saturated on the current deployment.

## Alternatives rejected

- **Temporal.** Better at huge scale, but the operational footprint is not
  justified for an internal KB tool.
- **Keep BullMQ, add DB-persisted progress + checkpointed artifacts.** Gets
  us ~60% of the way for a lot of custom code we'd then have to maintain.
  Discussed in the videos phase-6 thread; rejected in favor of a mature
  engine built for exactly this.
- **Inngest Cloud.** Convenient, but adds a vendor + billing relationship
  the deployment doesn't need, and doesn't fit airgapped use cases.

## Follow-ups

- Phase 1 PR link: _(to be added)_
- Phase 2 PR link: _(to be added)_
- Phase 3 PR link: _(to be added)_
