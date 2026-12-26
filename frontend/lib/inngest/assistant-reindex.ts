/**
 * TS Inngest function for the assistant reindex pipeline (spec 23 §3.4).
 *
 * `reindexArticle` already lives on this side; the Inngest wrap gives us
 * step durability (a worker crash mid-embed restarts just the one step on
 * resume, not the whole rebuild) and the Inngest UI for history.
 *
 * Idempotency: `reindexArticle` already reuses embeddings by text hash, so
 * a retried run writes the same chunk rows and vector literals. Per-article
 * concurrency 1 dedupes rapid re-publishes without losing the latest event
 * (Inngest coalesces on concurrency-key waits, not drops).
 */

import { reindexArticle } from "@/lib/assistant/indexer";
import { withIngestSpan } from "@/lib/otel/ingest";
import { inngest } from "./client";

export const REINDEX_EVENT_NAME = "assistant/article.reindex.requested";

export type ReindexEventData = {
  articleId: string;
  actorUserId?: string;
};

export async function sendReindexEvent(args: ReindexEventData): Promise<void> {
  await inngest.send({
    name: REINDEX_EVENT_NAME,
    // Per-article dedup: a second publish inside the 24h window collapses
    // into one run. The function-level concurrency key still serializes
    // runs from different events for the same article.
    id: `reindex-${args.articleId}`,
    data: args,
  });
}

export const assistantReindex = inngest.createFunction(
  {
    id: "assistant-reindex",
    name: "Reindex an article for the assistant",
    retries: 3,
    concurrency: [
      { limit: 4 },
      { limit: 1, key: "event.data.articleId" },
    ],
    triggers: [{ event: REINDEX_EVENT_NAME }],
  },
  async ({ event, step }) => {
    const data = event.data as ReindexEventData | undefined;
    const articleId = data?.articleId;
    if (!articleId) {
      // Nothing to do; swallow instead of throwing so the Inngest UI reads
      // cleanly. A malformed event never came from our code paths.
      return { skipped: true, reason: "missing articleId" };
    }

    return await withIngestSpan(
      "assistantReindex",
      {
        "tb.article_id": articleId,
        "tb.actor_user_id": data?.actorUserId ?? "",
      },
      async (span) => {
        const result = await step.run("reindex", () =>
          reindexArticle(articleId, data?.actorUserId),
        );
        span.setAttribute("tb.chunk_count", result.chunks);
        span.setAttribute("tb.embedded", result.embedded);
        return result;
      },
    );
  },
);
