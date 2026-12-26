import { can } from "@/lib/auth/policy";
import { getSession } from "@/lib/auth/session";
import { prisma } from "@/lib/db";
import { readJobEvents } from "@/lib/ingestion/job-events";
import { emptyTrace, type IngestTrace } from "@/lib/ingestion/trace";

/**
 * SSE route the ImportStepper tails. Spec 23 (ADR 0005 Phase 2) means the
 * pipeline lives on Inngest, so the only source of live progress is the
 * Redis stream `jobs:{jobId}:events`: the Python `ingest.process` function
 * writes stage events, the TS `ingestFinalize` function appends the save
 * progress and the terminal `done` event, and `ingestOnFailure` appends
 * the terminal `failed` event on exhausted retries. No in-process
 * fallback is needed — localhost ships Memurai alongside Next.
 */

export const maxDuration = 180;

type JobRow = {
  status: string;
  articleId: string | null;
  errorMessage: string | null;
  trace: unknown;
  article: { slug: string } | null;
};

export async function GET(
  _request: Request,
  context: { params: Promise<{ jobId: string }> },
): Promise<Response> {
  const session = await getSession();
  if (!session) return new Response("Sign in to continue.", { status: 401 });
  if (!can(session.role, "article.create")) {
    return new Response("You cannot import articles.", { status: 403 });
  }

  const { jobId } = await context.params;
  if (!jobId) return new Response("Missing job.", { status: 400 });

  const job = await prisma.ingestionJob.findUnique({
    where: { id: jobId },
    select: {
      status: true,
      articleId: true,
      errorMessage: true,
      trace: true,
      createdById: true,
      article: { select: { slug: true } },
    },
  });
  if (!job || job.createdById !== session.userId) {
    return new Response("That import job was not found.", { status: 404 });
  }

  const encoder = new TextEncoder();
  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      const send = (event: string, data: unknown) => {
        controller.enqueue(encoder.encode(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`));
      };
      try {
        const terminal = terminalEvent(jobId, job);
        if (terminal) {
          send(terminal.type, terminal.data);
          return;
        }
        for await (const item of readJobEvents(jobId)) {
          send(item.type, item.data);
        }
      } catch (err) {
        send("failed", {
          jobId,
          code: "stream",
          message: err instanceof Error ? err.message : "The document could not be read.",
        });
      } finally {
        controller.close();
      }
    },
  });

  return new Response(stream, {
    headers: {
      "Content-Type": "text/event-stream",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
    },
  });
}

/** Return a terminal event when the job is already finished in the DB. */
function terminalEvent(
  jobId: string,
  job: JobRow,
):
  | {
      type: "done";
      data: {
        jobId: string;
        articleId: string;
        slug: string;
        trace: IngestTrace;
      };
    }
  | { type: "failed"; data: { jobId: string; code: string; message: string } }
  | null {
  if (
    (job.status === "succeeded" || job.status === "succeeded_with_warnings") &&
    job.articleId &&
    job.article
  ) {
    return {
      type: "done",
      data: {
        jobId,
        articleId: job.articleId,
        slug: job.article.slug,
        trace:
          job.trace && typeof job.trace === "object"
            ? (job.trace as IngestTrace)
            : emptyTrace(),
      },
    };
  }
  if (job.status === "failed") {
    return {
      type: "failed",
      data: {
        jobId,
        code: "job",
        message: job.errorMessage ?? "Import failed.",
      },
    };
  }
  return null;
}
