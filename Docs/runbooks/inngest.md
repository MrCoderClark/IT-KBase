# Runbook — Inngest

Short, operator-shaped. Covers the three failure modes we have actually seen
on the Inngest pipelines (video, ingest, assistant reindex).

Spec: [`24-inngest-observability.md`](../specs/24-inngest-observability.md).
Admin surface: [`/admin/inngest`](http://localhost:3000/admin/inngest).
Dev UI: [`http://localhost:8288`](http://localhost:8288) (localhost only).

---

## 1. A job is stuck

**Signal.** Row on `/admin/inngest` shows status **`stuck`**: elapsed > 20 min,
or idle > 5 min since the last progress event.

**Fix.**

1. Open the admin row's **Open** link → takes you to the Inngest dev UI
   filtered by the event id.
2. If the function has **no run**, the trigger never arrived. Check
   `Memurai` and the Inngest dev server (next section) and press **Retry**
   on the admin row.
3. If the function has a run **hanging on one step**, cancel it in the
   Inngest UI (`Cancel` on the run detail), then press **Retry** on the
   admin row. The retry re-sends the trigger with a fresh suffix so the
   24-hour dedup doesn't collapse it into the old run.
4. A retry writes an OTEL span `ingest.retry` / `video.retry` with the
   actor's user id — grep Tempo for it if you need the paper trail.

---

## 2. The Inngest dev server is down

**Signal.** `Get-Service TechBase-*` is green, `/admin/inngest` lists
`queued` rows that never move, and `http://localhost:8288/health` times
out or returns 5xx.

**Fix.**

1. Confirm: `curl http://localhost:8288/health` (PowerShell:
   `Invoke-WebRequest -UseBasicParsing http://localhost:8288/health`).
2. Restart the dev server. It lives in `infra/inngest/` and is normally
   started by the `techbase.cmd` dev entry. `techbase.cmd restart inngest`
   if your installed copy exposes it; otherwise stop and start the running
   `inngest-cli` process directly.
3. Rows automatically pick up when the dev server is back — Inngest
   re-delivers queued triggers.
4. If rows stay `queued` beyond 2 minutes of the dev server coming back,
   press **Retry** on `/admin/inngest`.

---

## 3. Inngest UI says the function succeeded but the browser never got done

**Signal.** `/kb/{slug}/import` stepper spins forever; the Inngest run for
`ingest.process` or `ingest-finalize` is green; `/admin/inngest` shows
`succeeded` (or `succeeded_with_warnings`).

**Fix.**

1. Open the article directly at `/kb/{slug}`. The import UI is a lost SSE,
   not a failed job.
2. If `IngestionJob.status` is `running` in the DB but the Inngest run is
   green, the TS `ingestFinalize` crashed after writing but before the
   final-sse step completed. Press **Retry** on `/admin/inngest` — the
   row resets and the finalize re-runs. `saveArticleForSession("patch")`
   is idempotent on the same slug.
3. The 24 h Redis TTL on `jobs:{id}:events` is the other reason an old
   job shows no terminal event. Nothing to fix; the row is final in the DB.

---

## New scenarios

Add one here only after a real incident surfaced it. Each entry stays ≤ 15
lines and names: signal, fix steps, and the admin action that resolves it.
