import { can } from "@/lib/auth/policy";
import { getSession } from "@/lib/auth/session";
import { prisma } from "@/lib/db";
import { sendIngestProcessEvent } from "@/lib/inngest/ingest-trigger";
import { keyOwnedBy, safeFileName, sourceKindOf, withinUploadLimit } from "@/lib/ingestion/object-key";
import { withIngestSpan } from "@/lib/otel/ingest";
import { forbidBadOrigin } from "@/lib/security/request-origin";

export async function POST(request: Request): Promise<Response> {
  const blocked = forbidBadOrigin(request);
  if (blocked) return blocked;
  const session = await getSession();
  if (!session) return Response.json({ error: "Sign in to continue." }, { status: 401 });
  if (!can(session.role, "article.create")) {
    return Response.json({ error: "Your role can read articles. An author, reviewer, or admin can import one." }, { status: 403 });
  }

  const body = (await request.json().catch(() => null)) as {
    key?: unknown;
    originalFileName?: unknown;
    sizeBytes?: unknown;
    sourceKind?: unknown;
  } | null;
  const key = typeof body?.key === "string" ? body.key : "";
  const filename = typeof body?.originalFileName === "string" ? safeFileName(body.originalFileName) : "";
  const sourceKind = sourceKindOf(filename);
  const sizeBytes = typeof body?.sizeBytes === "number" ? Math.floor(body.sizeBytes) : 0;
  if (!sourceKind || body?.sourceKind !== sourceKind) {
    return Response.json({ error: "Only a .docx or .pdf file can be imported." }, { status: 415 });
  }
  if (!withinUploadLimit(sizeBytes)) {
    return Response.json({ error: "That file is larger than 25 MB." }, { status: 413 });
  }
  if (!keyOwnedBy(session.userId, key)) {
    return Response.json({ error: "That file is not in storage." }, { status: 422 });
  }

  const job = await prisma.ingestionJob.create({
    data: {
      sourceKind,
      sourceFileKey: key,
      sourceFileName: filename,
      sizeBytes,
      status: "queued",
      createdById: session.userId,
    },
  });

  // Phase 2 (spec 23): the Python Inngest function `ingest.process` owns
  // parse → segment → extract → validate; its final step fires
  // `ingest/document.completed`, which the TS `ingestFinalize` function
  // consumes to write the article and publish the terminal SSE event.
  // Failure to dispatch flips the row to `failed` so the UI can retry.
  try {
    const { eventId } = await withIngestSpan(
      "ingest.enqueue",
      { "tb.job_id": job.id, "tb.source_kind": sourceKind },
      async () => {
        return await sendIngestProcessEvent({
          jobId: job.id,
          userId: session.userId,
          sourceFileKey: key,
          sourceFileName: filename,
          sourceKind,
          sizeBytes,
        });
      },
    );
    await prisma.ingestionJob.update({
      where: { id: job.id },
      data: { lastInngestEventId: eventId },
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : "The ingest pipeline is unreachable.";
    await prisma.ingestionJob.update({
      where: { id: job.id },
      data: {
        status: "failed",
        errorMessage: `Could not dispatch the ingest pipeline: ${message}`.slice(0, 500),
        finishedAt: new Date(),
      },
    });
    return Response.json({ jobId: job.id, status: "failed", error: message }, { status: 502 });
  }

  return Response.json({ jobId: job.id });
}
