/**
 * Inngest route handler for the Next.js app.
 *
 * The Inngest dev server polls this URL to discover functions registered
 * on the TS side. In production, Inngest hits this URL to invoke them.
 *
 * Phase 0: exposes the smoke-test function only. Phase 1 adds video-pipeline
 * functions to the `functions` array in `lib/inngest/functions.ts`.
 */

import { serve } from "inngest/next";
import { inngest } from "@/lib/inngest/client";
import { functions } from "@/lib/inngest/functions";

export const { GET, POST, PUT } = serve({
  client: inngest,
  functions,
});
