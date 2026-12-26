/**
 * Inngest functions — Next.js side.
 *
 * Phase 0: smoke-test (`ping`).
 * Phase 1: video finalize + failure handler (`videoFinalize`,
 *   `videoOnFailure`) — DB writes for the Python-driven video pipeline.
 * Phase 2: ingest finalize + failure handler (`ingestFinalize`,
 *   `ingestOnFailure`) — DB write for the Python-driven ingest pipeline,
 *   and `assistantReindex` — resumable wrap of the chunk rebuild path.
 */

import { assistantReindex } from "./assistant-reindex";
import { inngest } from "./client";
import { ingestFinalize, ingestOnFailure } from "./ingest-finalize";
import { videoFinalize, videoOnFailure } from "./video-finalize";

export const ping = inngest.createFunction(
  {
    id: "test-ping-ts",
    name: "Smoke test (TypeScript)",
    triggers: [{ event: "test/ping" }],
  },
  async ({ event, step }) => {
    // One tiny step so the Inngest UI shows step-level progress even for
    // the smoke test — makes the dev-server UX legible when we add real
    // multi-step functions later.
    const greeting = await step.run("build-greeting", () => {
      const from = (event.data as { from?: string } | undefined)?.from ?? "unknown";
      return `pong from techbase-web, ack=${from}`;
    });
    return { ok: true, greeting };
  },
);

/** All functions this app exposes to the Inngest serve() handler. */
export const functions = [
  ping,
  videoFinalize,
  videoOnFailure,
  ingestFinalize,
  ingestOnFailure,
  assistantReindex,
];
