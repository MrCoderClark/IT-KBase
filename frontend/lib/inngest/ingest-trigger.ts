/**
 * Dispatch an `ingest/document.requested` event to the Python Inngest
 * function `ingest.process` (backend/src/backend/inngest_app/ingest.py).
 * Replaces the BullMQ `enqueueIngestJob` from before spec 23.
 */

import { inngest } from "./client";

export const INGEST_REQUESTED_EVENT = "ingest/document.requested";

export type IngestRequestedData = {
  jobId: string;
  userId: string;
  sourceFileKey: string;
  sourceFileName: string;
  sourceKind: string;
  sizeBytes: number;
};

export type IngestRequestedOptions = {
  /** Suffix appended to the Inngest event id. Required on retry — without it,
   *  the 24h idempotency dedup would collapse the retry into the original
   *  run and nothing would happen. Omit on the first dispatch (`id = jobId`). */
  retrySuffix?: string;
};

/**
 * Returns the event id Inngest stored for this send. Equals `jobId` on first
 * dispatch, `${jobId}-${retrySuffix}` on retry. The caller persists it to
 * `IngestionJob.lastInngestEventId` so the admin UI can deep-link the run
 * (spec 24).
 */
export async function sendIngestProcessEvent(
  args: IngestRequestedData,
  options: IngestRequestedOptions = {},
): Promise<{ eventId: string }> {
  const eventId = options.retrySuffix
    ? `${args.jobId}-${options.retrySuffix}`
    : args.jobId;
  const result = await inngest.send({
    name: INGEST_REQUESTED_EVENT,
    id: eventId,
    data: args,
  });
  // The SDK returns { ids: [eventId] } for a single event. Fall back to the
  // id we passed if the response shape is empty — the event still dispatched.
  return { eventId: result.ids?.[0] ?? eventId };
}
