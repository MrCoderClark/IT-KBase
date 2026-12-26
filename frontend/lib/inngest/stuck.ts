/**
 * Derive a "stuck" status for an active ingest or video job on
 * `/admin/inngest` (spec 24 §3.2). Pure; no DB access. The admin page
 * computes this on every render — no cron, no daemon.
 *
 * A row is "stuck" when it looks active in the DB but either has been
 * running longer than any clean run should (`STUCK_AFTER_MS`) or has
 * gone silent for too long (`IDLE_AFTER_MS` since the last `updatedAt`
 * write — a healthy ingest writes a progress stage every ~30 s).
 */

/** Any single ingest run that takes longer than this is wedged. The
 *  longest observed clean PDF run on seed data is ~3 minutes; 20 minutes
 *  is the overrun threshold. */
export const STUCK_AFTER_MS = 20 * 60_000;

/** No progress for this long and the row is treated as stuck. The ingest
 *  pipeline writes `IngestionJob.updatedAt` at each step boundary, so
 *  5 minutes of silence is already unusual. */
export const IDLE_AFTER_MS = 5 * 60_000;

/** `IngestionJob.status` values that still have work in flight. */
export const INGEST_ACTIVE_STATUSES: ReadonlySet<string> = new Set([
  "queued",
  "parsing",
  "extracting",
  "structuring",
  "validating",
]);

/** `Video.status` values that still have work in flight. */
export const VIDEO_ACTIVE_STATUSES: ReadonlySet<string> = new Set([
  "uploading",
  "queued",
  "processing",
]);

export type ActiveRow = {
  startedAt: Date | null;
  updatedAt: Date;
};

/**
 * Classify an already-active row. Caller has established that `row.status`
 * is in the pipeline's active set — the admin table maps `"stuck"` to a
 * retry-eligible badge and `"running"` to a plain progress one.
 *
 * A row with no `startedAt` is treated as `"running"` — it was created but
 * never received a step entry (common for the first few hundred ms after
 * dispatch). If it stays that way beyond `IDLE_AFTER_MS` the `updatedAt`
 * check flips it to `"stuck"`.
 */
export function computeRunningState(
  row: ActiveRow,
  now: Date,
): "running" | "stuck" {
  const nowMs = now.getTime();
  const idleMs = nowMs - row.updatedAt.getTime();
  if (idleMs > IDLE_AFTER_MS) return "stuck";
  if (row.startedAt) {
    const elapsedMs = nowMs - row.startedAt.getTime();
    if (elapsedMs > STUCK_AFTER_MS) return "stuck";
  }
  return "running";
}

export type StuckStatusInput = {
  status: string;
  startedAt: Date | null;
  updatedAt: Date;
};

/** Three-valued convenience: `null` for terminal rows, `"running"` or
 *  `"stuck"` for active ones. Caller passes the pipeline-specific active
 *  set (one of `INGEST_ACTIVE_STATUSES` / `VIDEO_ACTIVE_STATUSES`). */
export function stuckStatus(
  row: StuckStatusInput,
  activeStatuses: ReadonlySet<string>,
  now: Date,
): "running" | "stuck" | null {
  if (!activeStatuses.has(row.status)) return null;
  return computeRunningState(row, now);
}
