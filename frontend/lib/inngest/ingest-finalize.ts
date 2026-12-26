/**
 * TS half of the Inngest ingest pipeline (spec 23 §3.3).
 *
 * The Python `ingest.process` function parses, segments, extracts and
 * validates the uploaded document, then sends `ingest/document.completed`
 * carrying the structured draft + trace. Two TS functions react to that:
 *
 *   - `ingestFinalize` consumes `ingest/document.completed`: hydrate a
 *     session, write the article via Prisma, update the IngestionJob row,
 *     notify the author, and publish the final `done` SSE event the
 *     import stepper is waiting on.
 *
 *   - `ingestOnFailure` consumes Inngest's `inngest/function.failed`,
 *     filtered to the two ingest functions (`ingest-process` on Python,
 *     `ingest-finalize` on TS). It flips the IngestionJob row to `failed`
 *     and publishes a `failed` SSE event.
 *
 * Keeping the DB writes on the TS side keeps a single Prisma runtime in the
 * repo — matches the split ADR 0005 called for, same as the video pipeline.
 */

import { Prisma } from "@prisma/client";
import { NonRetriableError } from "inngest";
import { prisma } from "@/lib/db";
import { saveArticleForSession } from "@/lib/actions/save-article";
import { publishJobEvent } from "@/lib/ingestion/job-events";
import { appSessionForUserId } from "@/lib/ingestion/worker-session";
import { recordStage, type IngestTrace } from "@/lib/ingestion/trace";
import { parsedToDraft, type ParsedDraft } from "@/lib/ingestion/to-draft";
import { createNotification } from "@/lib/notifications/create";
import { withIngestSpan } from "@/lib/otel/ingest";
import { inngest } from "./client";

type CompletedPayload = {
  jobId: string;
  userId: string;
  sourceFileName: string;
  parsedDraft: ParsedDraft;
  trace: IngestTrace;
  outcome?: "succeeded" | "succeeded_with_warnings";
  warnings?: string[];
};

export const ingestFinalize = inngest.createFunction(
  {
    id: "ingest-finalize",
    name: "Finalize imported document",
    // Four small steps on top of hydrate-session, each independently
    // retryable. Save-article is the invariant-sensitive one (idempotent
    // by `saveArticleForSession("patch")` on the same slug).
    retries: 3,
    concurrency: { limit: 4 },
    triggers: [{ event: "ingest/document.completed" }],
  },
  async ({ event, step }) => {
    const data = event.data as CompletedPayload | undefined;
    const jobId = data?.jobId;
    const userId = data?.userId;
    const parsedDraft = data?.parsedDraft;
    if (!jobId || !userId || !parsedDraft) {
      throw new Error(
        "ingest/document.completed missing jobId, userId or parsedDraft",
      );
    }

    return await withIngestSpan(
      "ingestFinalize",
      { "tb.job_id": jobId, "tb.user_id": userId },
      async (span) => {
        const session = await step.run("hydrate-session", async () => {
          const found = await appSessionForUserId(userId);
          if (!found) {
            throw new NonRetriableError("Import user is missing or lost identity");
          }
          return found;
        });

        const persistStartMs = Date.now();
        const saved = await step.run("save-article", async () => {
          await publishJobEvent(jobId, {
            type: "progress",
            data: {
              jobId,
              stage: "done",
              status: "started",
              detail: "Saving the draft",
              progress: 0.98,
            },
          });
          const result = await saveArticleForSession(
            session,
            parsedToDraft(parsedDraft),
            "patch",
            `Imported from ${data?.sourceFileName ?? "document"}`,
          );
          if (!result.ok) {
            throw new NonRetriableError(result.error);
          }
          return { slug: result.slug, articleId: result.articleId };
        });

        const persistMs = Math.max(0, Date.now() - persistStartMs);

        const warnings = data?.warnings ?? data?.trace?.warnings ?? [];
        const withWarnings =
          data?.outcome === "succeeded_with_warnings" ||
          warnings.length > 0 ||
          Boolean(parsedDraft.lowConfidence) ||
          Boolean(parsedDraft.lowFidelitySource) ||
          Boolean(parsedDraft.validationWarnings?.length);

        const trace: IngestTrace = (() => {
          const base = data?.trace ?? { stages: [], totalMs: 0 };
          const withPersist = recordStage(base, "persisting", persistMs, "Saved draft");
          if (withWarnings) {
            return {
              ...withPersist,
              outcome: "succeeded_with_warnings",
              warnings: warnings.length ? warnings : parsedDraft.validationWarnings ?? [],
            };
          }
          return withPersist;
        })();

        await step.run("record-trace", async () => {
          await prisma.ingestionJob.update({
            where: { id: jobId },
            data: {
              status: withWarnings ? "succeeded_with_warnings" : "succeeded",
              articleId: saved.articleId,
              finishedAt: new Date(),
              errorMessage: null,
              trace: trace as unknown as Prisma.InputJsonValue,
            },
          });
        });

        await step.run("notify", async () => {
          await createNotification({
            userId,
            kind: "ingestion_complete",
            title: withWarnings ? "Import finished with warnings" : "Import finished",
            body: withWarnings
              ? `“${data?.sourceFileName ?? "Your document"}” is ready as a draft — review the structure before publishing.`
              : `“${data?.sourceFileName ?? "Your document"}” is ready as a draft.`,
            href: `/kb/${saved.slug}/edit`,
            articleId: saved.articleId,
          });
        });

        await step.run("final-sse", async () => {
          await publishJobEvent(jobId, {
            type: "progress",
            data: {
              jobId,
              stage: "done",
              status: "succeeded",
              detail: withWarnings ? "Draft ready with warnings" : "Draft ready",
              progress: 1,
              durationMs: persistMs,
            },
          });
          await publishJobEvent(jobId, {
            type: "done",
            data: {
              jobId,
              articleId: saved.articleId,
              slug: saved.slug,
              trace,
              outcome: withWarnings ? "succeeded_with_warnings" : "succeeded",
              warnings: withWarnings ? trace.warnings ?? [] : [],
            },
          });
        });

        const outcome = trace.outcome ?? "succeeded";
        span.setAttribute("tb.outcome", outcome);
        return { jobId, articleId: saved.articleId, outcome };
      },
    );
  },
);


/**
 * Inngest emits `inngest/function.failed` when any run terminates in a
 * failed state. Filter in-handler to the two ingest functions because the
 * TS SDK's `if` expression typing isn't stable across versions. On a match,
 * flip the IngestionJob row to `failed` and publish the SSE event the
 * stepper is listening for.
 */
export const ingestOnFailure = inngest.createFunction(
  {
    id: "ingest-on-failure",
    name: "Mark failed ingest job",
    retries: 3,
    triggers: [{ event: "inngest/function.failed" }],
  },
  async ({ event, step }) => {
    const payload = event.data as
      | {
          function_id?: string;
          event?: { data?: { jobId?: string } };
          error?: { message?: string };
        }
      | undefined;

    const functionId = payload?.function_id ?? "";
    // Either SDK may prefix the fn id with the app id; endsWith covers both.
    const matches =
      functionId.endsWith("ingest-process") ||
      functionId.endsWith("ingest_process") ||
      functionId.endsWith("ingest-finalize");
    if (!matches) return { skipped: true, functionId };

    const jobId = payload?.event?.data?.jobId;
    if (!jobId) return { skipped: true, reason: "no jobId" };

    const message = payload?.error?.message ?? "The document could not be read.";

    await step.run("persist-failed-row", async () => {
      await prisma.ingestionJob
        .update({
          where: { id: jobId },
          data: {
            status: "failed",
            errorMessage: message.slice(0, 500),
            finishedAt: new Date(),
          },
        })
        .catch(() => undefined);
    });

    await step.run("publish-failed-sse", async () => {
      await publishJobEvent(jobId, {
        type: "failed",
        data: { jobId, code: "pipeline", message },
      });
    });

    return { jobId, status: "failed" };
  },
);
