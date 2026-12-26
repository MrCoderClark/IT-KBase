# Spec 24 — Inngest admin + observability (Phase 3 of ADR 0005)

> **Status:** Draft. Target branch: `feat/inngest-admin-observability`.
> **Depends on:** [ADR 0005 — Inngest workflow engine](adr/0005-inngest-workflow-engine.md); Phase 0 (`#130`), Phase 1 (`#131`), Phase 1b (`chore/decommission-video-bullmq`), Phase 2 (`feat/inngest-ingest-assistant`).
> **Replaces:** nothing yet — adds the admin + runbook surface that spec 21 §10 and spec 23 §10 deferred.

---

## 1. Goal

Phase 2 shipped the migration; Phase 3 makes operating it a one-page job. After Phase 3:

1. A reviewer or admin can see every ingest / video job that is **failed** or **stuck** in one list, both pipelines in one table.
2. From that list, an admin can **retry one job** without opening a shell or the Inngest UI.
3. A runbook covers the three failure modes we have actually seen in Phase 1 / Phase 2: a function timed out, the Inngest dev server is down, the Redis stream is empty while the Inngest UI shows success.
4. OTEL spans cover the handoff where a job currently has no span: TS `ingestFinalize` and TS `assistantReindex`. Video's TS finalize already had one from Phase 1.

Hard non-goal: do **not** build a general Inngest clone. The Inngest dev UI at `:8288` is the source of truth for run-by-run detail; this spec adds the admin-side view of **jobs** (`IngestionJob` rows, `Video` rows), not runs.

Hard non-goal: do **not** add Prometheus / metrics plumbing — that stays deferred until there is a shared Grafana to point them at. Phase 3 is admin UI + runbook + a few spans, nothing more.

---

## 2. Today's state (what an admin has when a job breaks)

- **For a failed ingest.** `IngestionJob.status = failed` + `IngestionJob.errorMessage`. The row is visible only on the author's import page; an admin has no list. The "retry" affordance on that page re-runs through the upload server action, which creates a **new** `IngestionJob` row and sends a fresh `ingest/document.requested` event. Operationally that works, but the audit trail splits across two rows.
- **For a failed video.** `Video.status = failed` + `Video.errorMessage` (8 KB stderr tail). Surfaced on the article's video panel to the author; no admin list. There is no retry primitive at all — a failed video is deleted and re-uploaded.
- **For a stuck job (either kind).** No signal in the UI. The Inngest dev server shows the hung run; a human pattern-matches `jobs:{id}:events` TTL + DB `updatedAt` to decide "stuck" vs "slow". `/kb/[slug]/import` eventually gives up with a 90s idle-timeout toast but the row stays `running` forever.
- **For a failed reindex.** No row anywhere. The Inngest `assistantReindex` function is the only trace; a reviewer opening `/assistant` on a stale article is the only observable. Phase 2's `scheduleReindex` already writes keyword-only chunks inline when the embedder is down, so "failed" here means "even the keyword floor did not run".

Takeaway: ingest has rows and no list, video has rows and no retry, reindex has neither. Phase 3 fills all three to the minimum useful level — a list for the two pipelines that have rows, a retry button for both, no new row shape for reindex.

---

## 3. Target

### 3.1 `/admin/inngest` page

New route at `app/(app)/admin/inngest/page.tsx`. Peer of `audit`, `integrations`, `settings`, `taxonomy`, `users`. Sidebar link under Admin → Jobs (gated to reviewer + admin; retry action admin-only).

One table, both pipelines, most recent first, capped at the last 200 rows. Columns:

| Column | Source |
|---|---|
| Kind | `ingest` or `video` — join of `IngestionJob` + `Video.status != ready` |
| Subject | `IngestionJob.sourceFileName` or article title via `Video.articleId` |
| Who | `IngestionJob.createdById` (user name) or `Video.article.owner` |
| Status | `queued` / `running` / `failed` / `stuck` (derived — see §3.2) |
| Started | `IngestionJob.startedAt` or `Video.createdAt` |
| Duration | elapsed since `startedAt` (running / stuck) or `finishedAt - startedAt` (failed / succeeded) |
| Error | first line of `errorMessage`, truncated to 80 chars, full text on hover |
| Actions | `Retry` (admin only; disabled for `queued` / `running`), `Open run` (deep link to Inngest UI at `:8288/run/{inngestRunId}` when known, else the function page) |

Filter chips at the top: **Only failed/stuck** (default on), **Ingest**, **Video**, **Last 24h / 7d / 30d**. Keyboard: `f` focuses the filter row, `r` retries the focused row (confirm dialog first).

Backed by one Prisma query per kind — no new table, no join table. Server Component; no polling (the row goes stale between navigations, same as `/admin/audit`). A manual **Refresh** button re-runs the query.

### 3.2 Stuck detection

Pure helper in `lib/inngest/stuck.ts`:

```ts
export function stuckStatus(
  row: { status: JobStatus; startedAt: Date | null; updatedAt: Date },
  now: Date,
): "running" | "stuck" | null {
  if (row.status !== "running" || !row.startedAt) return null;
  const elapsedMs = now.getTime() - row.startedAt.getTime();
  const idleMs = now.getTime() - row.updatedAt.getTime();
  if (elapsedMs > STUCK_AFTER_MS || idleMs > IDLE_AFTER_MS) return "stuck";
  return "running";
}
```

`STUCK_AFTER_MS = 20 * 60_000` (20 minutes end-to-end — longer than the longest observed clean PDF run). `IDLE_AFTER_MS = 5 * 60_000` (5 minutes with no `updatedAt` write — a healthy ingest writes a progress stage every ~30s). Both constants exported for the unit test; no env override until a real need shows up.

Unit tests in `lib/inngest/stuck.test.ts`: healthy mid-run returns `running`, idle 6m returns `stuck`, elapsed 21m returns `stuck`, `failed` returns `null` (caller already knows it is failed), `queued` returns `null`. Node's built-in test runner, matching the repo's `tsx --test` pattern.

No cron, no daemon. The derived status is computed on every admin-page render.

### 3.3 Retry primitives

Two server actions, one file: `lib/inngest/retry.ts`.

```ts
"use server";
export async function retryIngestJob(jobId: string): Promise<RetryResult> { … }
export async function retryVideoJob(videoId: string): Promise<RetryResult> { … }
```

Both:

1. **Auth.** Call the admin capability check from `lib/auth/policy.ts`. Non-admins get `{ ok: false, error: "forbidden" }`.
2. **Load.** Read the row by id; fail fast if it is not in a terminal state (`failed` / `stuck`). An admin retrying a `running` row is a UI bug — refuse with `{ ok: false, error: "not-terminal" }`.
3. **Reset the row.** `UPDATE ingestion_job SET status='queued', error_message=NULL, started_at=NULL, finished_at=NULL, trace=NULL WHERE id=?` (or the video equivalent — which already has `status='queued'`, `processing_job_id=NULL`, `error_message=NULL`). Same transaction as the audit write below.
4. **Send the trigger.** `inngest.send({ name: "ingest/document.requested" | "video/process.requested", data: { … }, id: `${jobId}-retry-${Date.now()}` })`. The retry suffix on the event id is the whole point: without it, Inngest's 24h idempotency dedup would collapse the retry into the original run and nothing would happen. The `jobId` in the event data is still the real row id so progress + finalize write back to the same row.
5. **Audit.** Write one `audit_event` row (new kind `ingest.retry` / `video.retry`), actor = admin, target = jobId. Reuses the existing `/admin/audit` surface at no cost.
6. **Return.** `{ ok: true, eventId }` so the client can show a `Retried · open in Inngest` toast with a deep link.

Failure modes: `inngest.send` throws → return `{ ok: false, error: "send" }` and leave the row reset to `queued` (next refresh will show it stuck; the admin can retry again).

**No reindex retry.** The assistant's reindex failures have no row to retry from. A reviewer who sees stale citations on `/assistant` can already force a reindex by re-saving the article; that stays the surface. If this proves insufficient after pilot, add a `scheduleReindex` call from a new admin row-action on the article page. Out of scope for Phase 3.

### 3.4 OTEL wiring

Three span additions, zero refactors:

- `ingestFinalize` in `frontend/lib/inngest/ingest-finalize.ts` — wrap the whole function body in one `startActiveSpan("ingestFinalize", …)` with attributes `jobId`, `userId`, `outcome`. Child spans around `save-article` and `record-trace` are nice-to-have but skip them unless the dashboard panel actually needs them.
- `assistantReindex` in `frontend/lib/inngest/assistant-reindex.ts` — same shape: one span, attributes `articleId`, `actorUserId`, `chunkCount`.
- Keep the Python `ingest.process` spans as they are. The authorize → parse → segment → extract → validate steps each already run under Inngest's own span; adding another layer is noise.

Updates `infra/otel/grafana/dashboards/ingest-traces.json` to include the two new TS spans in the "Recent ingest traces" panel's trace filter so a Tempo query from an admin still shows the whole chain (upload → Python steps → finalize → notify).

### 3.5 Runbook

New file `Docs/runbooks/inngest.md`. Short, operator-shaped, cross-linked from `claude.md §0.5` and `infra/otel/README.md`. Three scenarios, each ≤ 15 lines:

1. **"A job is stuck."** The `stuck` row on `/admin/inngest` is `elapsed > 20m` or `idle > 5m`. Open the run in the Inngest UI at `:8288`. If the function has no runs the trigger never arrived — check `Memurai` service (Redis) and the dev server. If the function has a run hanging on one step, cancel it in the Inngest UI, then press Retry on the admin row.
2. **"The Inngest dev server is down."** `Get-Service TechBase-*` is green, `/admin/inngest` lists pending `queued` rows, nothing moves. Check `http://localhost:8288/health`. If 503, restart the dev server (one line — the ps1 command to spell out when the ps1 changes). Rows automatically pick up when triggers re-fire.
3. **"The Inngest UI says the function succeeded but the browser never got done."** Redis stream `jobs:{id}:events` was evicted (24h TTL) or the TS `ingestFinalize` crashed after writing the DB. Cross-check `IngestionJob.status` — if `succeeded`, open `/kb/{slug}` directly; the import UI is showing a lost SSE, not a failed job. If still `running`, the finalize step crashed; retry from `/admin/inngest`.

No other scenarios added pre-emptively. New scenarios go in when a real incident surfaces one.

---

## 4. Edge cases

| Case | Handling |
|---|---|
| Admin retries while another admin retried 5 seconds ago | Second retry sends a new event with a different `-retry-{ms}` suffix; Inngest runs it. Not idempotent across admins, but cheap: the function's own `jobId` idempotency inside `ingest.process` keeps the actual work single-threaded via the `jobId` concurrency key. |
| Retry sent, Inngest never acknowledges | `inngest.send` throws → row stays `queued` → stuck detection flips it in 5 minutes → admin retries again. |
| `IngestionJob.sourceFileKey` has been GC'd by S3 lifecycle | `authorize` step throws `NonRetriableError("sourceFileKey does not belong to the import user")` (today's behaviour — `key_owned` is false when the object is gone). Row flips to `failed` with a legible message. No new handling needed. |
| Admin opens `/admin/inngest` with 10 000 rows in the DB | Default query caps at 200 rows most-recent-first + the "only failed/stuck" filter applied by default. Pagination deferred until a real admin complains. |
| Reviewer (not admin) opens the page | Table renders, retry buttons do not. Keyboard shortcut `r` is a no-op. |

---

## 5. Open questions (resolve before implementation)

1. **Does the admin row show the Inngest run id?** The `ingest/document.requested` event id is `${jobId}` on the first send and `${jobId}-retry-{ms}` on retries; Inngest's **run** id is separate (generated server-side) and the SDK returns it from `inngest.send`. Decide whether to persist the run id back to `IngestionJob.lastInngestRunId` (new column, cheap) so the "Open run" deep link works, or just deep-link to the function page filtered by event-id substring. Recommendation: **persist it**. One nullable column, no migration pain, one-line update in `ingest-trigger.ts`.
2. **Should retry carry forward the original row's trace for diff?** Today the reset nukes `trace`. Nice-to-have: move the old trace into a new `IngestionJob.previousTraces Json[]` column before overwrite, so an admin can see "retry 3 of 3, previous failures at validate/extract/parse". Risk: unbounded growth on a run-many case. Recommendation: **skip for Phase 3**; the audit log already records each retry.
3. **Does the runbook live in `Docs/runbooks/` or `Docs/specs/`?** First runbook, no precedent. Recommendation: `Docs/runbooks/inngest.md`. If more follow, the directory grows. If none follow, it is one file and easy to move.
4. **Admin-UI access to the Inngest dev server at `:8288` through this session.** The dev server is bound to localhost only; the admin UI on `localhost:3000` can link to it directly from a browser on the same machine. Remote admins (none today) would not reach it. Flag it in the runbook, do not solve it.

---

## 6. Acceptance criteria

Phase 3 is **done** when all of the following are true on the Windows prod box after the merge:

- [ ] `/admin/inngest` renders for Joe Clark (admin) and Marcus Thompson (reviewer); retry buttons present for Joe, absent for Marcus. Table is non-empty when a seeded failed job exists.
- [ ] Deliberately fail an ingest (empty DOCX, scan-only PDF) → the row appears on `/admin/inngest` as `failed` with a legible error message.
- [ ] Press **Retry** on that row → row flips to `queued`, the Inngest UI shows one new run, the stepper on `/kb/[slug]/import` moves again, the row ends at `succeeded_with_warnings` or `failed` (same outcome the fix deserves), and `/admin/audit` has one `ingest.retry` row attributed to Joe.
- [ ] Stop `TechBase-Backend` partway through an ingest. Wait 6 minutes. Row flips to `stuck` on `/admin/inngest`. Start the service. Press **Retry**. Job completes.
- [ ] `lib/inngest/stuck.test.ts` passes under `pnpm exec tsx --test`.
- [ ] `/admin/inngest` deep-link opens the matching run in the Inngest UI at `:8288` (when an inngest run id is recorded; otherwise the function page).
- [ ] `Docs/runbooks/inngest.md` exists, is linked from `claude.md §0.5` and `infra/otel/README.md`, and all three scenarios resolve on a dry-run walk-through.
- [ ] OTEL: a Tempo query for an ingest trace shows `ingestFinalize` and (for a save that triggers a reindex) `assistantReindex` as child spans of the same trace id the Python `ingest.process` function started.
- [ ] `pnpm lint`, `pnpm exec tsc --noEmit`, `pnpm test`, `pnpm test:a11y`, `pnpm build`, `uv run ruff check .`, `uv run pytest` all pass.

---

## 7. Out of scope (deferred)

- **Prometheus / metrics.** Stays deferred — same reason as spec 21 §10 and spec 23 §10.
- **Admin retry for reindex.** No row to retry from; the author can re-save the article. Add when a real need surfaces.
- **Cancel a running job.** Inngest UI already has it; not worth a duplicate.
- **Bulk retry.** One row at a time. Admins doing 20 retries at once is a signal to debug the upstream fault, not a feature.
- **Email / Slack alerts on stuck jobs.** The admin opens `/admin/inngest`; the integrations shell is for publish events, not ops. Revisit post-pilot.
- **Pagination past 200 rows.** Add when "200 most recent" ever isn't enough. Likely never on single-tenant pilot scale.
- **A separate `AssistantIndexJob` row shape.** Reindex stays row-less. If it becomes operationally painful, spec it then.
