/**
 * `scheduleReindex` is what server actions call to rebuild an article's
 * assistant chunks after its current version changes (spec 20 §5.2; spec 23
 * §3.4–3.5). Preferred path: send an Inngest event; the `assistant-reindex`
 * TS function (lib/inngest/assistant-reindex.ts) picks it up.
 *
 * Inline fallback: when `inngest.send` throws (local dev without an Inngest
 * dev server, or a transient outage), rebuild in the background so a lone
 * `pnpm dev` box still indexes. Best-effort either way: a failure is logged
 * and never breaks a publish or restore.
 */

import { sendReindexEvent } from "@/lib/inngest/assistant-reindex";

export async function scheduleReindex(
  articleId: string,
  actorUserId?: string,
): Promise<void> {
  try {
    await sendReindexEvent({ articleId, actorUserId });
    return;
  } catch (err) {
    logFailure(articleId, err, "inngest");
  }
  // Inngest unreachable: rebuild in the background. Never awaited by the
  // caller — a publish must not stall on indexing.
  void import("./indexer")
    .then(({ reindexArticle }) => reindexArticle(articleId, actorUserId))
    .catch((err) => logFailure(articleId, err, "inline"));
}

function logFailure(articleId: string, err: unknown, phase: string): void {
  console.warn(
    JSON.stringify({
      event: "assistant.index.schedule_failed",
      phase,
      articleId,
      error: err instanceof Error ? err.message : String(err),
    }),
  );
}
