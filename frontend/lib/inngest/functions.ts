/**
 * Inngest functions — Next.js side.
 *
 * Phase 0: a single smoke-test function that responds to `test/ping` so we
 * can verify the Next.js app is registered with the Inngest dev server and
 * its functions execute end-to-end. Phase 1 will add the real video pipeline
 * functions alongside it.
 */

import { inngest } from "./client";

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
export const functions = [ping];
