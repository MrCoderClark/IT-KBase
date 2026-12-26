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

export async function sendIngestProcessEvent(
  args: IngestRequestedData,
): Promise<void> {
  await inngest.send({
    name: INGEST_REQUESTED_EVENT,
    // Explicit id = jobId so a duplicate request inside 24h (retry button,
    // flaky client) collapses into one Inngest run. Matches the dedup belt
    // we use on the video trigger.
    id: args.jobId,
    data: args,
  });
}
