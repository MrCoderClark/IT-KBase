# Spec 21 — Inngest video pipeline (Phase 1 of ADR 0005)

> **Status:** Shipped. Phase 1 merged in PR #131 (`feat/inngest-video-pipeline`). Phase 1b decommission landed on `chore/decommission-video-bullmq` (2026-12-23): BullMQ `video` queue, `TechBase-VideoWorker` service references, and the `INNGEST_VIDEO_PIPELINE` fallback flag are removed. Operator still runs `pnpm tsx scripts/drain-video-queue.ts` and `sc.exe delete TechBase-VideoWorker` on the Windows box once this branch lands.
> **Depends on:** [ADR 0005 — Inngest workflow engine](adr/0005-inngest-workflow-engine.md), Phase 0 (merged in `#130`).
> **Supersedes nothing;** incrementally replaces the BullMQ `video` queue + `TechBase-VideoWorker` service with Inngest step functions.

---

## 1. Goal

Replace the current BullMQ `video` queue + Node `TechBase-VideoWorker` service with
an **Inngest multi-step function** that owns the `download → probe → transcode →
poster → transcript → upload → finalize` pipeline end-to-end, so that:

1. A worker crash mid-transcode on a long lecture **resumes from the last
   completed step**, not from scratch.
2. A browser refresh / tab close during a 30-minute pipeline shows the current
   stage, not "Queued", when the user comes back.
3. Flaky S3 / Whisper / ffmpeg failures retry **per step** with sensible caps,
   not "fail the whole job after one hiccup".
4. Ops gets the Inngest UI instead of grepping Redis streams and worker stderr.

Hard non-goal: do **not** regress the per-second progress UX (ffmpeg
percentage, Whisper per-segment). ADR 0005 is explicit that Inngest Realtime
owns stage-level status and the existing Redis stream keeps owning sub-second
detail.

Hard non-goal: do **not** introduce a UI toggle, feature flag, or "new pipeline"
label. The migration is seamless to users; the only visible change is the new
resume behavior.

---

## 2. Today's pipeline (what we're replacing)

- **Enqueue.** `POST /api/videos` creates `Article(kind=video)` + `Video`
  row (`status=queued`), then `enqueueVideoJob(videoId, userId)` adds a BullMQ
  job to the `video` queue keyed by `videoId` (`lib/video/queue.ts`).
- **Worker.** `frontend/scripts/video-worker.ts` runs as the
  **`TechBase-VideoWorker`** Windows service. One job at a time (ffmpeg is
  CPU-bound). Rehydrates an app session from `userId`, mints a 60s HMAC
  assertion, opens an SSE connection to FastAPI
  `POST /v1/videos/process`, and relays every event to the Redis stream
  `videos:{videoId}:events` via `publishVideoEvent` (`lib/video/events.ts`).
- **Python pipeline.** `backend/src/backend/video/pipeline.py:run_video_job`
  yields a flat stream of `{event: progress|ready|failed, data: …}` dicts for
  stages `download → probe → transcode → download_mp4 → poster → transcript
  → upload` and a terminal `ready` with artifact keys. One big generator, no
  internal checkpointing — if the process dies partway through, the next
  attempt redoes every step.
- **UI consumption.** `VideoProgress` component opens an EventSource on
  `/api/videos/{id}/progress/stream`, which proxies the Redis stream via
  `readVideoEvents` (`frontend/app/api/videos/[id]/progress/stream/route.ts`).
  Fast-paths terminal rows to a single `ready`/`failed` event + `router.refresh()`.
- **Progress model.** The `progress` event carries
  `{videoId, stage, status, percent, detail}`. `percent` can update several
  times per second during ffmpeg / Whisper — that's the UX we must keep.

---

## 3. Target architecture

### 3.1 Trigger

`POST /api/videos` continues to create the DB rows and sets `Video.status =
"queued"`, but instead of `enqueueVideoJob(…)` it calls:

```ts
await inngest.send({
  name: "video/process.requested",
  data: { videoId, userId },
  // traceparent/tracestate carried in event metadata for OTel linking
});
```

The BullMQ `video` queue + `enqueueVideoJob` helper are **kept for one
release** behind an `INNGEST_VIDEO_PIPELINE=1` env flag (default on in
Phase 1, removable in the Phase 1 cleanup commit). This is the only
"feature flag" in the migration and exists solely to give us a one-line rollback
if the Inngest dev server falls over in prod.

### 3.2 Function shape

Named `video.process` on the **Python** app (`backend/src/backend/inngest_app/`),
not the TS app. Reasoning:

- The entire ffmpeg/Whisper pipeline is already Python. A TS wrapper would
  just marshal across HTTP for every step.
- The Python Inngest SDK has first-class step support. The only thing TS
  does today is session hydration + Redis publishing — both easy to delete.
- We lose the per-user HMAC assertion check (steps run on Inngest, not via
  FastAPI). That's fine: the trigger carries `userId`, each step can
  `require_capability(userId, "article.create")` via a thin DB lookup, and
  Inngest signing-key auth on the `/api/inngest` route is the outer gate.

Signature:

```python
@inngest_client.create_function(
    fn_id="video-process",
    name="Process uploaded video",
    trigger=inngest.TriggerEvent(event="video/process.requested"),
    retries=0,                         # per-step retries do the heavy lifting
    concurrency=inngest.Concurrency(limit=1, key="event.data.userId"),
)
async def process_video(ctx: inngest.Context) -> dict: ...
```

`concurrency=1 per userId` matches today's `VIDEO_WORKER_CONCURRENCY=1` default
and keeps ffmpeg from starving the box when one user queues five videos.
Global parallelism is bounded by the single Inngest executor pool.

### 3.3 Steps (seven)

Each step runs inside `ctx.step.run("…", fn)` or `ctx.step.run_step(…)`.
Inputs/outputs are **JSON-serializable** (Inngest persists them). A step
that produces a binary artifact writes to S3 and returns only its key.

| # | Step id | Input | Output | Retries | Timeout | Notes |
|---|---------|-------|--------|---------|---------|-------|
| 1 | `authorize` | `{videoId, userId}` | `{sourceKey, originalName, articleId}` | 3, exp | 10s | DB lookup; fails hard on missing Video or ownership mismatch (non-retryable). |
| 2 | `download` | `{sourceKey}` | `{localPath, bytes}` | 3, exp | 5m | S3 → local tmp. **Idempotent by content hash**: if `localPath` already exists with matching `bytes`, skip. |
| 3 | `probe` | `{localPath}` | `ProbeMeta` (duration, w/h, codecs, container) | 2, exp | 30s | ffprobe. Non-retryable if the file is not a video (422 → `failed`). |
| 4 | `transcode_hls` | `{localPath, meta}` | `{variantKeys, masterKey}` — **already uploaded** | 2, **linear** | 2h | The big one. Writes HLS ladder straight to S3 under `uploads/{owner}/videos/{videoId}/hls/`. Per-second ffmpeg progress → Redis stream (see §4). Not retried on OOM — only on transient ffmpeg exit codes we whitelist. |
| 5 | `transcode_mp4` | `{localPath, meta}` | `{downloadMp4Key}` | 2, exp | 30m | 720p download fallback. Same per-second progress channel. |
| 6 | `poster` | `{localPath, meta}` | `{posterKey}` | 3, exp | 2m | Single frame extract. |
| 7 | `transcript` | `{localPath, meta}` | `{captionsKey, transcriptKey, chapters}` or `{skipped: true, reason}` | 2, exp | 2h | **Non-fatal.** Any exception returns `{skipped: true}` — the video is still watchable. Whisper per-segment % still emits to the Redis stream. |
| 8 | `finalize` | all step outputs | — | 3, exp | 30s | One `Article`+`Video` update inside a Prisma `$transaction` that sets `status=ready` + every artifact key + chapters. Emits `video/process.completed` for downstream listeners (indexer, notifications). |

**Retry policy.** Exponential backoff with jitter is Inngest's default; the
long steps use **linear** because a 2-hour transcode at 2× exponential becomes
"retry tomorrow". Max 2 retries on the transcode stages — a third attempt that
takes another 2h is almost certainly the same failure.

**Explicit failure classification.** Each step raises one of:

- `inngest.NonRetriableError(code, message)` — never retry (missing file,
  auth mismatch, unreadable container, corrupted upload). Terminates job.
- `inngest.RetryAfterError(seconds)` — storage timeouts, transient S3 5xx.
- Any other exception → retried per the step's budget, then terminates.

### 3.4 Idempotency keys

- **Function level:** Inngest event id = `videoId` (set on `inngest.send`).
  A duplicate "retry this video" request within the Inngest dedup window
  collapses to one run.
- **Step level:** Inngest already memoizes step results by step id within a
  run, so a resumed run after a worker crash skips completed steps for
  free — this is the whole point. We don't add our own keys.
- **Artifact keys:** derived deterministically from `videoId` + `sourceKey`
  (`uploads/{owner}/videos/{videoId}/...`), so a retried upload step overwrites
  rather than duplicates. Same scheme as today.

### 3.5 Trigger → function error flow

```
POST /api/videos
  → DB row (status=queued)
  → inngest.send("video/process.requested")

[Inngest dev server]
  → dispatch to Python handler at /api/inngest
    → download ──┐  (publishes stage events to Redis)
    → probe ─────┤
    → transcode_hls   (emits ffmpeg % to Redis stream directly)
    → transcode_mp4   (ditto)
    → poster
    → transcript      (emits Whisper % to Redis stream directly)
    → finalize ──┘    returns `ready` payload
                      ctx.step.send_event("video/process.completed")

[Inngest dev server]
  → dispatch to TS handler at /api/inngest
    → videoFinalize    writes DB row (status=ready), publishes `ready` SSE
```

Terminal failures (any unretried step raises `NonRetriableError`) cause
Inngest to emit `inngest/function.failed`. The TS `videoOnFailure` function
listens for that event, filters by `function_id`, writes
`Video.status=failed` + `errorMessage`, and publishes a `failed` SSE event.

Keeping the failure handler TS-side avoids double-emitting the SSE `failed`
event and keeps all DB writes behind the Prisma client (no second ORM in
Python).

---

## 4. Progress model (keep the per-second UX)

**Pivot from the earlier draft:** Inngest Python Realtime is still marked
experimental and requires token exchange + the `@inngest/realtime` npm
package on the client. For Phase 1 we take the simpler path and emit
**both** stage-boundary and per-second events into the same Redis stream
the UI SSE route already tails. The UI contract is byte-identical; no new
subscription layer, no new client-side dependency.

### 4.1 One stream, two writers

`backend/video/progress.py` is a tiny helper with three publishers:

```python
publish_stage(video_id, stage, status, detail)     # step boundary (running|done|skipped|failed)
publish_detail(video_id, stage, pct, detail)       # per-second ffmpeg / Whisper update
publish_failed(video_id, code, message)            # terminal failure
```

All three `xadd` into `videos:{videoId}:events` with the same event shape
the TS worker used to publish. **Both writers hit the same stream:**

- Each Inngest step calls `publish_stage(...)` on entry and exit via the
  `backend/video/steps.py` wrappers.
- ffmpeg callbacks and the Whisper per-segment loop call `publish_detail(...)`.

The publisher is fail-soft: without `TB_REDIS_URL` it logs and returns.
Step durability never depends on the UI stream being up.

### 4.2 UI subscription

`frontend/app/api/videos/{id}/progress/stream/route.ts` is **unchanged** in
Phase 1. It already tails the Redis stream and already has the fast-path
for terminal `ready`/`failed` DB rows. `VideoProgress` component also
unchanged — same event names, same fields.

The TS `videoFinalize` Inngest function (consumes
`video/process.completed` from the Python side) writes the DB row and then
`publishVideoEvent({ type: "ready", data: ready })` — the one final event
the SSE client is waiting on.

### 4.3 Resume on tab reopen

The existing `/api/videos/{id}/progress/stream` route reads `Video.status`
first. Mid-run that's `processing`, so it tails Redis from `$` (newest).
The next `publish_detail` tick from ffmpeg or Whisper (max ~1s away)
restores the percent bar. We do not replay old stream entries from the
start — the user does not care about a 15-minute-old "33% ffmpeg".

---

## 5. Failure UX

| Failure | Today | Phase 1 |
|---------|-------|---------|
| Worker crash mid-transcode | Job stuck `processing` until manual re-enqueue, full restart on retry | Inngest retries from last completed step automatically |
| S3 5xx on upload | Whole job fails after single HTTP retry | `transcode_hls` step retries 2×, `upload` embedded in it; if still failing, Inngest marks that step failed and only that step is replayed on manual retry |
| ffmpeg OOM | Job fails, retry = rerun whole pipeline | NonRetriableError on OOM exit codes; user sees "Transcode failed: out of memory" with a "Retry" button |
| Whisper fails | `transcript` yields `skipped`, video completes without captions | **Same** — explicitly `return {skipped: true}` from the step; no retry pressure on a known-flaky external |
| User closes tab mid-run | On reopen: "Queued" until finish | On reopen: current stage + percent within 1s of tab regaining focus |

**UI additions in article detail view** when `Video.status == "failed"`:

- Already shipped: `<VideoRetryButton>` (`_components/video-retry-button.tsx`).
  Refactor its POST handler to re-send `video/process.requested` (idempotent by
  `videoId`) instead of calling the BullMQ enqueue. Button label and placement
  stay identical.

---

## 6. `TechBase-VideoWorker` decommission

Order matters. Decommission happens **in the Phase 1 merge commit**, not a
follow-up.

1. Phase 1 branch lands with both the Inngest function and the BullMQ worker.
2. Behind `INNGEST_VIDEO_PIPELINE=1` (default on), `POST /api/videos` uses
   Inngest. Set to `0` to fall back to the old queue.
3. After one week of stable Inngest runs in prod (ops signoff), a
   `chore/decommission-video-worker` branch:
   - Deletes `frontend/scripts/video-worker.ts`.
   - Deletes `frontend/lib/video/queue.ts` and `lib/video/run-job.ts`.
   - Deletes `enqueueVideoJob` / `videoQueueEnabled` call sites.
   - Removes the `INNGEST_VIDEO_PIPELINE` flag (Inngest is the only path).
   - Removes the `video:*` BullMQ keys from Redis via a one-shot
     `pnpm scripts/drain-video-queue.ts` the user runs before uninstalling
     the service.
4. **User-run step on the Windows box** (hand over per rule 0.1):
   ```powershell
   Stop-Service TechBase-VideoWorker
   # confirm nothing is still processing
   .\scripts\service\Uninstall-VideoWorker.ps1
   ```
   Add `Uninstall-VideoWorker.ps1` to the branch alongside the code deletes,
   mirroring the existing `Install-*.ps1` shape under `scripts/service/`.

---

## 7. In-flight BullMQ job handling on cutover

When `INNGEST_VIDEO_PIPELINE=1` first flips on, there may be jobs already in
the BullMQ `video` queue or mid-processing in the worker.

Decision: **drain, don't dual-write.**

- The worker keeps running during the transition week. Any job already picked
  up finishes under the old code path.
- The flag flip only changes the *enqueue* path. New videos go to Inngest; old
  queued jobs drain through BullMQ.
- Before the decommission PR lands, operator runs
  `pnpm scripts/drain-video-queue.ts` to assert the queue is empty. If any
  jobs are still waiting (unlikely — new ones stop arriving the instant the
  flag flips), the script lists them so the operator can re-send them as
  Inngest events.

No dual-write. A job never belongs to both systems — the trigger decides at
enqueue time.

---

## 8. Open questions (resolve before implementation)

1. **Inngest signing key handling in local dev.** Dev server uses a fixed
   signing key; prod uses a generated one. Store under `INNGEST_SIGNING_KEY`
   in `.env` (both apps). Verify we're not already using that name for
   something else in `frontend/.env.example`.
2. **Realtime channel auth.** Inngest Realtime channels are scoped by key.
   We'll use `video:{videoId}` as the channel; the SSE route
   (`/api/videos/{id}/progress/stream`) already authorizes
   `canReadArticle(session, video.article)` before subscribing. Confirm the
   Inngest Realtime SDK exposes server-side `channel.subscribe()` from
   Next.js (vs. requiring a client-side subscription).
3. **Does Inngest dev handle step inputs larger than ~1 MB cleanly?** Our
   `ProbeMeta` output is tiny, but `meta` is passed to transcode. If we ever
   pass a big dict around, we need to spill to S3 and pass a key instead.
   Not expected here.
4. **Per-user concurrency = 1: does the Inngest free plan honor
   `event.data.userId` keys without additional config on self-hosted?**
   Verify in the Inngest self-hosted docs during the Phase 1 code spike,
   not here.

---

## 9. Acceptance criteria

Phase 1 is **done** when all of the following are true on the Windows prod
box (localhost) with `INNGEST_VIDEO_PIPELINE=1`:

- [ ] Upload a 30-second mp4 → article is created and
  `VideoProgress` shows the live `transcode_hls` percent updating at least
  once per second while ffmpeg runs.
- [ ] Upload a 5-minute lecture mp4 →
  `Stop-Service TechBase-WebApp` midway through `transcode_hls` → start the
  service → Inngest resumes from the *next* step after the last completed one
  (verified in Inngest UI), the article eventually reaches
  `status=ready` without re-running `download` / `probe`.
- [ ] A video whose `sourceKey` was deleted from S3 before processing shows
  `failed` with a human-readable error from the `authorize` or `download`
  step, no retries.
- [ ] A video where Whisper raises an exception still completes
  `status=ready` with `captionsKey=null` / `transcriptKey=null` and a
  message in the Inngest UI noting the skipped transcript.
- [ ] Closing the browser tab at 50% transcode and reopening it at 70% shows
  "Transcoding to HLS · 70%" within 2 seconds, not "Queued".
- [ ] `pnpm lint`, `pnpm exec tsc --noEmit`, `pnpm test`, `pnpm test:a11y`,
  `pnpm build`, `uv run ruff check .`, `uv run pytest` all pass.
- [ ] CI `OpenAPI types` drift check passes — any new FastAPI routes from
  the migration are either in the typed client or `include_in_schema=False`.

Phase 1 **decommission** (separate PR, one week later) is done when:

- [ ] `TechBase-VideoWorker` service does not exist on the box.
- [ ] `frontend/scripts/video-worker.ts` and `lib/video/queue.ts` are gone.
- [ ] `INNGEST_VIDEO_PIPELINE` flag is removed; Inngest is the only path.
- [ ] `bullmq` is still in `package.json` only if the ingest or assistant
  queues depend on it (Phase 2 removes those).

---

## 10. Out of scope (deferred)

- **Ingest pipeline migration** — Phase 2, separate spec.
- **Assistant pipeline migration** — Phase 2.
- **Prometheus metrics on Inngest.** Comes with Phase 3 observability.
- **Inngest UI exposure to IT admins.** The dev UI is operator-only through
  Phase 1; a filtered admin view is a later follow-up.
- **Cross-runtime workflows.** TS → Python step hand-offs are possible but
  nothing today needs them.
