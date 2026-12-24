# Spec 23 — Inngest ingest + assistant pipelines (Phase 2 of ADR 0005)

> **Status:** Draft. Target branch: `feat/inngest-ingest-assistant`.
> **Depends on:** [ADR 0005 — Inngest workflow engine](adr/0005-inngest-workflow-engine.md); Phase 0 (`#130`), Phase 1 (`#131`), Phase 1b (`chore/decommission-video-bullmq`).
> **Replaces:** the BullMQ `ingest` + `assistant-index` queues and the `TechBase-IngestWorker` + `TechBase-AssistantWorker` Windows services with Inngest functions.

---

## 1. Goal

Finish the ADR 0005 migration. Move the last two BullMQ pipelines onto Inngest step functions so that:

1. A worker crash while an LLM extract call is in flight **resumes from the next step**, not from the top of the pipeline.
2. A flaky OpenAI-compatible call during reindex retries **that step alone**, not the whole article rebuild.
3. Both pipelines gain the Inngest UI for history, filtering, and "what is stuck right now" without grepping Redis streams.
4. Phase 1 was video (new feature, low traffic). Phase 2 is the heart of the product — document ingest + the AI Assistant's vector index. Both have to keep their current UX byte-identical.

Hard non-goal: do **not** change the ingest UI stepper, the `/api/jobs/{id}/stream` SSE contract, or the `/assistant` panel's silent indexing model. The only visible change for users is more reliable retries on transient failures.

Hard non-goal: do **not** introduce a feature flag. Phase 1 shipped behind `INNGEST_VIDEO_PIPELINE` and ran dual-path for a release; the flag then became the thing Phase 1b existed to remove. The Inngest runtime has been in production since 2026-12-20 (video pipeline, no incidents through Phase 1b on 2026-12-23). Spec 23 ships Inngest-only and removes the BullMQ side in the same PR — see §7 for why that is actually lower-risk than another dual-path release.

---

## 2. Today's pipelines (what we're replacing)

### 2.1 Document ingest

- **Enqueue.** `POST /api/upload/complete` creates an `IngestionJob(status=queued)` row and calls `enqueueIngestJob(jobId, userId)` on the BullMQ `ingest` queue (`frontend/lib/ingestion/queue.ts`, keyed by `jobId`, `attempts: 2`, exponential 5s backoff).
- **Worker.** `frontend/scripts/ingest-worker.ts` runs as **`TechBase-IngestWorker`**. Concurrency 2 (set by `INGEST_WORKER_CONCURRENCY`). Rehydrates an app session from `userId`, mints a 60s HMAC assertion, opens an SSE connection to FastAPI `POST /ingest`, and relays every event to the Redis stream `jobs:{jobId}:events` via `publishJobEvent` (`frontend/lib/ingestion/job-events.ts`).
- **Python pipeline.** FastAPI `POST /ingest` streams `{event: progress|done|failed, data: …}` for stages `parsing → segmenting → extracting → validating → done`. Parser → segmenter → `KBExtractor.structure()` (one repair pass on invalid JSON) → post-extract validate (title/sections/images/callouts, low-fidelity fallback). On `done` the Python side returns the full `ParsedDraft` + `IngestTrace` + optional warnings.
- **TS finalize (today, inside the worker).** `runIngestionJob` consumes the SSE stream, records trace stage durations on the `IngestionJob` row at each `progress` event, calls `saveArticleForSession(parsedToDraft(draft), "patch", …)` on `done`, writes `IngestionJob.status = succeeded|succeeded_with_warnings|failed`, writes the trace, creates an `ingestion_complete` notification. The run is a single generator; a worker crash mid-pipeline leaves `IngestionJob.status` stuck on the last `jobStatusForStage(stage)` value and the next retry reparses from zero.
- **UI consumption.** `/api/jobs/{jobId}/stream` tails Redis for the live progress; `/kb/[slug]/edit` opens once the `done` event flips the job to `succeeded(_with_warnings)`.

### 2.2 Assistant reindex

- **Enqueue.** `scheduleReindex(articleId, actorUserId?)` (`frontend/lib/assistant/index-queue.ts`) is called from server actions on publish, restore, and current-version edits. It enqueues one BullMQ job keyed `reindex:{articleId}` (dedupes rapid re-publishes), `attempts: 3`, exponential 10s backoff. Falls back to an inline background rebuild when Redis is unset (dev without a worker).
- **Worker.** `frontend/scripts/assistant-index-worker.ts` runs as **`TechBase-AssistantWorker`**. Concurrency 2 (`ASSISTANT_INDEX_CONCURRENCY`). Each job calls `reindexArticle(articleId, actorUserId?)` which: reads the current `ArticleVersion`, chunks it (`chunker.ts`), diffs the chunk set against existing `ArticleChunk` rows (reuse unchanged embeddings by text hash), calls FastAPI `POST /assistant/embed` for the new text, writes the chunk rows via raw SQL (pgvector).
- **Failure model.** Best-effort: the `reindexArticle` embed call is caught and keyword-only chunks are written if the embedder is unreachable — a publish is never blocked by index failure. The BullMQ retries handle intermittent 5xx from the embedder before falling back.
- **No UI progress.** Reindex is invisible. The only observable is `/assistant` returning fresher chunks after a publish.

---

## 3. Target architecture

### 3.1 Trigger events

- `ingest/document.requested` — `data: { jobId, userId, sourceFileKey, sourceFileName, sourceKind, sizeBytes }`. Sent from `POST /api/upload/complete` in place of `enqueueIngestJob`. Event id = `jobId` (Inngest 24h dedup → a duplicate request within the window collapses).
- `assistant/article.reindex.requested` — `data: { articleId, actorUserId? }`. Sent from `scheduleReindex`. Event id = `reindex-${articleId}` (deduped across rapid re-publishes).
- `ingest/document.completed` — emitted by the Python `ingest.process` function from its final step; consumed by the TS `ingestFinalize` function (§3.3).

### 3.2 `ingest.process` function (Python)

Python-owned, matching the spec 21 split: the heavy lifting (parse, segment, extract, validate) lives next to the parsers; the TS finalize step owns the Prisma writes.

```python
@inngest_client.create_function(
    fn_id="ingest-process",
    name="Parse, structure and validate an uploaded document",
    trigger=inngest.TriggerEvent(event="ingest/document.requested"),
    retries=0,                         # per-step budgets own retries
    concurrency=[
        inngest.Concurrency(limit=4),                                 # global
        inngest.Concurrency(limit=1, key="event.data.userId"),        # per-user
    ],
)
async def ingest_process(ctx: inngest.Context) -> dict: ...
```

Per-user concurrency 1 keeps one admin importing 20 PDFs from starving everyone else. The old BullMQ concurrency of 2 moves into the global Inngest cap of 4 — slightly higher because the LLM calls dominate wall-clock and the box has headroom.

**Steps** (inputs/outputs are JSON; artifacts stay in S3 / Postgres):

| # | Step id | Input | Output | Retries | Timeout | Notes |
|---|---------|-------|--------|---------|---------|-------|
| 1 | `authorize` | `{jobId, userId}` | `{sourceFileKey, sourceFileName, sourceKind, sizeBytes}` | 3, exp | 10s | Prisma lookup through a thin backend helper; `NonRetriableError` on missing job or ownership mismatch. |
| 2 | `parse` | step 1 output | `{normalizedSections, pictures, lowFidelitySource}` | 2, exp | 5m | `python-docx` / `pdfplumber` / `unstructured` fallback. Scan-only PDF → `NonRetriableError("empty")`. |
| 3 | `segment` | `parse` output | `{segments: [...]}` | 2, exp | 30s | `backend/parse/segments.py` candidate-kind pass. |
| 4 | `extract` | `segment` output + `{segments, pictures}` | `{structuredDraft}` | 2, **linear** | 10m | `KBExtractor.structure()` + one repair pass on invalid JSON. Linear backoff: a second 10-minute LLM call at 2× exponential becomes "retry overnight". `RetryAfterError` on 429 from the LLM provider. |
| 5 | `validate` | `extract` output | `{parsedDraft, trace, outcome, warnings}` | 2, exp | 30s | Post-extract validate rules + low-confidence fallback. Pure logic; the retries catch any transient read against the source file. |
| 6 | `finalize` | *sends event* | — | n/a | 10s | `ctx.step.send_event("ingest/document.completed", data=…)`. Keeps all Prisma writes on the TS side (one ORM, not two). Carries `parsedDraft` + `trace` + `outcome` + `warnings`. |

**Progress emission.** `backend/ingestion/progress.py` (new, mirrors `backend/video/progress.py` from spec 21):

```python
publish_stage(job_id, stage, status, detail)   # on step entry / exit / failed
```

Writes to the existing Redis stream `jobs:{jobId}:events` with the current event shape so the SSE route at `/api/jobs/{jobId}/stream` does not change. Fail-soft on missing `TB_REDIS_URL`.

**Failure classification.** Same taxonomy as spec 21:

- `NonRetriableError(code, message)` — missing job, unreadable file, LLM returns malformed JSON after the repair pass. Terminates.
- `RetryAfterError(seconds)` — LLM 429, S3 5xx on `parse` reading the source object.
- Any other exception → retried per the step's budget, then terminates.

### 3.3 `ingestFinalize` function (TS)

Consumes `ingest/document.completed`, owns the DB write that used to live at the tail of `runIngestionJob`:

```ts
inngest.createFunction(
  { id: "ingest-finalize", retries: 3, concurrency: { limit: 4 } },
  { event: "ingest/document.completed" },
  async ({ event, step }) => {
    const { jobId, userId, parsedDraft, trace, outcome, warnings } = event.data;

    const session = await step.run("hydrate-session", () => appSessionForUserId(userId));
    if (!session) throw new NonRetriableError("session", "Import user missing");

    const saved = await step.run("save-article", () =>
      saveArticleForSession(session, parsedToDraft(parsedDraft), "patch",
        `Imported from ${parsedDraft.sourceFileName}`));
    if (!saved.ok) throw new NonRetriableError("save", saved.error);

    await step.run("record-trace", () =>
      prisma.ingestionJob.update({
        where: { id: jobId },
        data: {
          status: outcome ?? "succeeded",
          articleId: /* resolved from slug */,
          finishedAt: new Date(),
          trace,
        },
      }));

    await step.run("notify", () => createNotification({ … }));

    await step.run("final-sse", () =>
      publishJobEvent(jobId, { type: "done", data: { … } }));
  },
);
```

Four small steps so each is independently retryable. `save-article` is the one that must be idempotent — `saveArticleForSession` with `"patch"` is already (same slug, same version id) but the spec calls it out as an invariant.

**`ingestOnFailure`** (TS, mirrors spec 21): listens for `inngest/function.failed` filtered by `function_id in ("ingest-process", "ingest-finalize")`, flips `IngestionJob.status = "failed"` + writes `errorMessage`, publishes a `failed` SSE event. One place for the failure DB write, no double-emit.

### 3.4 `assistant.reindex` function (TS)

Reindex is already a TS function (`reindexArticle`) that calls FastAPI `/assistant/embed` once. There is no Python side to migrate. Wrap it:

```ts
inngest.createFunction(
  {
    id: "assistant-reindex",
    retries: 3,
    concurrency: [
      { limit: 4 },
      { limit: 1, key: "event.data.articleId" },   // dedupe rapid re-publishes
    ],
  },
  { event: "assistant/article.reindex.requested" },
  async ({ event, step }) => {
    await step.run("reindex", () =>
      reindexArticle(event.data.articleId, event.data.actorUserId));
  },
);
```

One step today; split into `chunk → embed → persist` only if we ever want per-stage retry granularity. The embed call is the only flaky part, and Inngest's single-step retry (3 attempts, exponential) handles it.

Idempotency: `reindexArticle` already reuses embeddings by text hash, so a retried run that gets past `embed` writes a vector row with the same text and overwrites cleanly.

### 3.5 `scheduleReindex` fallback

Keep the inline-rebuild fallback in `scheduleReindex` for dev boxes without Inngest configured — same policy as today's Redis fallback. When Inngest is unreachable:

1. `inngest.send(...)` throws.
2. The catch logs and calls `reindexArticle(…)` inline in the background.

This preserves today's "local dev with just the DB" story.

---

## 4. Progress model (keep the stepper byte-identical)

`/api/jobs/{jobId}/stream` and the `ImportStepper` component **do not change**. They tail the Redis stream, which Python keeps writing to via `publish_stage`.

Mapping from Inngest step → stepper stage:

| Inngest step | SSE `progress.stage` | SSE `progress.status` (on entry) | (on exit) |
|---|---|---|---|
| `parse` | `parsing` | `started` | `done` |
| `segment` | `segmenting` | `started` | `done` |
| `extract` | `extracting` | `started` | `done` |
| `validate` | `validating` | `started` | `done` |
| `finalize` event → TS `save-article` | `persisting` | `started` | `done` |
| TS `final-sse` | `done` | `succeeded` | — |

`jobStatusForStage` (`frontend/lib/ingestion/stages.ts`) already maps these to `IngestionJob.status`. No new enum values.

`IngestionJob.trace` is written by the TS `record-trace` step from the trace the Python `validate` step emits. Each Python step computes its own `durationMs` and appends via the shared helper.

---

## 5. Failure UX

| Failure | Today | Phase 2 |
|---|---|---|
| Worker crash mid-extract | Job stuck at `extracting`, retry = reparse from top | Inngest resumes from the step after `parse` / `segment` — extract runs again (its retry budget) but parse does not. |
| LLM 429 on `extract` | One BullMQ attempt uses it, second retry hits the same budget | `RetryAfterError` with the provider's retry-after; step reruns only `extract`. |
| S3 5xx on `parse` reading source | Whole job retried | Only `parse` retried, 2× exp. |
| `save-article` raises on slug collision | Worker crashes, no finalize | `ingest-finalize` step retries 3×; after that, `ingestOnFailure` flips the job to `failed`. |
| Reindex embedder down for 10 minutes | 3 retries over ~1 minute, then fallback keyword-only chunks | 3 Inngest retries over exponentially longer intervals (last attempt ~10 min later). After exhaustion the function yields and `reindexArticle` has already written keyword-only chunks inside the step — same floor as today. |

No UI additions required — the retry button on failed `IngestionJob` rows already re-sends through the same server action, which after this spec re-sends the Inngest event.

---

## 6. `TechBase-IngestWorker` + `TechBase-AssistantWorker` decommission

Order matters. Done **in the Phase 2 merge commit**, not a follow-up branch:

1. Phase 2 branch adds `ingest.process`, `ingestFinalize`, `ingestOnFailure`, `assistant.reindex` and wires the three `inngest.send` call sites (upload-complete → ingest, scheduleReindex → reindex, retry action → ingest).
2. Same branch deletes:
   - `frontend/scripts/ingest-worker.ts` + `frontend/scripts/assistant-index-worker.ts`
   - `frontend/lib/ingestion/queue.ts` + `frontend/lib/assistant/index-queue.ts` (the `enqueue*` + `*QueueEnabled` helpers)
   - `frontend/lib/ingestion/run-job.ts`'s SSE-plus-save body — the parse/extract/validate half moves to Python steps, the save half moves to `ingestFinalize`
   - `worker:ingest` and `worker:assistant-index` scripts from `frontend/package.json`
   - `INGEST_WORKER_CONCURRENCY` and `ASSISTANT_INDEX_CONCURRENCY` env vars
3. Same branch updates `infra/windows/techbase.ps1` and `claude.md §0.5` to drop both services from the list, aliases, log stems, menu, and help text. After this the only TechBase-* services are `TechBase-Web` and `TechBase-Backend`.
4. Same branch adds one combined drain script, `frontend/scripts/drain-bullmq-queues.ts`, that obliterates both `ingest` and `assistant-index` queues in Redis. Model on `drain-video-queue.ts` from Phase 1b (same `process.exit(code)` on completion so it exits cleanly).
5. **User-run steps on the Windows box** (hand over per rule 0.1):
   ```powershell
   # admin PowerShell
   Stop-Service TechBase-IngestWorker
   Stop-Service TechBase-AssistantWorker
   cd D:\Code\aw\it-kbase\frontend
   pnpm tsx scripts/drain-bullmq-queues.ts
   sc.exe delete TechBase-IngestWorker
   sc.exe delete TechBase-AssistantWorker
   Restart-Service TechBase-Web
   ```

After this PR, `bullmq` can be removed from `frontend/package.json` **if** no other code imports it. That is a separate housekeeping commit — the removal is only valid after `pnpm exec tsc --noEmit` passes with it gone.

---

## 7. Why no feature flag this time

Phase 1 shipped `INNGEST_VIDEO_PIPELINE=0|1` as a one-line rollback. The flag's cost showed up over the next three days:

- `.env.example` default was `0`, so the Inngest runtime that had been deployed was still the fallback path until an operator typed. The dual-write safety net created a dual-read confusion.
- Phase 1b existed almost entirely to remove the flag. Half of its diff was deleting the flag's branches, not deleting BullMQ.
- No rollback ever happened.

Spec 23 takes the opposite bet: Inngest has been running the video pipeline continuously since 2026-12-20. If it is going to fall over, it has had three days of production traffic to do so, and it did not. A flag for Phase 2 would protect against a failure mode we have evidence against.

**Rollback plan if this bet is wrong:** `git revert` the Phase 2 merge, run `techbase.cmd` from the restored ps1 to recreate the two services (the Install step is still in operator-runbook land; see §8 for the follow-up), start them, and the old BullMQ path is live again. The delta from "merged" to "fully reverted" is one `git revert`, one `pnpm build`, one `Restart-Service TechBase-Web`, and two service-install commands. Same rollback surface as a flag, less steady-state complexity.

**The dual-write trap.** If we did ship a flag, we would be writing new ingest jobs into Redis for the old workers to pick up, *and* into Inngest for the new functions. For video that was fine because the trigger decided at enqueue time — new jobs went to Inngest, old queued jobs drained through BullMQ. For ingest the exact same split works (`upload-complete` chooses Inngest, old queued jobs drain). But the saved operational time is marginal against the demonstrated runtime stability.

---

## 8. Open questions (resolve before implementation)

1. **Where does `appSessionForUserId` live after `run-job.ts` is deleted?** It is already exported from `frontend/lib/ingestion/worker-session.ts` and used by the assistant worker too. Keep the file; the ingest finalize function imports from it.
2. **How does the TS finalize step look up `articleId` by slug cleanly?** `saveArticleForSession` returns `{ ok, slug }` on success — add `articleId` to the return so the finalize step does not re-query. Scope creep: two call sites, a one-line change.
3. **Does `assistant/article.reindex.requested` need a fan-out when a tag or category is renamed?** Today, `scheduleReindex` is called per-article from server actions. No fan-out needed; the per-article events still arrive in order. Worth confirming during implementation that the taxonomy-admin flows call `scheduleReindex` per touched article and not once for a batch.
4. **Should we add a service-install `.ps1` to the branch so the rollback plan is turnkey?** Open — spec 21's Uninstall-VideoWorker.ps1 was listed as "add alongside the code deletes" and never shipped. If rollback needs a one-liner, this is where to put it; otherwise the install stays in operator-runbook form.

---

## 9. Acceptance criteria

Phase 2 is **done** when all of the following are true on the Windows prod box (localhost) after the merge:

- [ ] Upload a 40-page PDF → the `/kb/[slug]/import` stepper walks through the same stages the current UI shows (`parsing → segmenting → extracting → validating → persisting → done`), the draft opens in the editor, and `IngestionJob.trace` records the four Python step durations plus the TS persist duration.
- [ ] Publish an article → within 5 seconds a new `ArticleChunk` set is written for its current version; the Inngest UI shows one `assistant-reindex` run with one `reindex` step.
- [ ] `Stop-Service TechBase-Web` partway through a long PDF ingest → start it → Inngest resumes from the step after the last completed one (verified in the Inngest UI), the article eventually opens as a draft without re-running `parse` or `segment`.
- [ ] Simulated LLM 429 on `extract` → the step retries once with the provider's retry-after, then continues; the job's trace shows the retry.
- [ ] `TechBase-IngestWorker` and `TechBase-AssistantWorker` do not exist on the box after the operator steps in §6 run.
- [ ] `techbase status` lists exactly `TechBase-Backend`, `TechBase-Web`, `postgresql-x64-19`, `Memurai` — four services, two app, two dependency.
- [ ] `pnpm lint`, `pnpm exec tsc --noEmit`, `pnpm test`, `pnpm test:a11y`, `pnpm build`, `uv run ruff check .`, `uv run pytest` all pass.
- [ ] CI `OpenAPI types` drift check passes — any new FastAPI routes from the finalize-event emit or the ingestion progress helper are either in the typed client or `include_in_schema=False`.

---

## 10. Out of scope (deferred)

- **Prometheus metrics on Inngest.** Comes with Phase 3 observability — same deferral as spec 21 §10.
- **Inngest admin UI for IT admins.** Phase 3.
- **Removing `bullmq` from `package.json`.** Post-merge housekeeping; only after `tsc --noEmit` passes without it.
- **Cross-runtime workflows that span ingest and assistant.** A published article should trigger a reindex today, but that is a separate server-action call, not a chained Inngest workflow. Chain them only if a real need shows up.
- **Reindex on taxonomy rename at scale.** If a tag or category rename ever means reindexing hundreds of articles at once, consider a `scheduleReindexMany` that fans out N `assistant/article.reindex.requested` events. Not required for Phase 2.
