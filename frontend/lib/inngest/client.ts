/**
 * Inngest client — Next.js side.
 *
 * Phase 0 scaffolding. No real workflows yet; the smoke-test function in
 * `./functions.ts` exists only to prove the plumbing. Phase 1 will add
 * real video-pipeline functions here.
 *
 * Mode is driven by INNGEST_ENV (same switch the Python side uses):
 *   - unset or "development" → dev mode. The SDK talks to the local dev
 *     server at http://localhost:8288 and no signing / event keys are
 *     required. This is the right mode when Next.js itself is running as
 *     a production build against a local Inngest dev server (which is our
 *     Phase 0 setup — "localhost is prod" for the app, but Inngest is
 *     still in dev mode).
 *   - "production" → prod mode. Requires INNGEST_SIGNING_KEY and
 *     INNGEST_EVENT_KEY env vars. Phase 1+ will flip this on once we run
 *     the production-mode Inngest binary.
 */

import { Inngest } from "inngest";

const isProduction = process.env.INNGEST_ENV === "production";

export const inngest = new Inngest({
  id: "techbase-web",
  isDev: !isProduction,
  eventKey: process.env.INNGEST_EVENT_KEY,
});
