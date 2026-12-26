"use server";

/**
 * Admin retry server actions for the /admin/inngest page (spec 24 §3.3).
 *
 * Each action:
 *   1. Enforces an admin gate.
 *   2. Loads the job and refuses rows that are not in a retry-eligible state
 *      (`failed` / `cancelled`, or an active-state row the stuck helper flags).
 *   3. Resets the row to `queued` so the Python function can own its state
 *      machine again.
 *   4. Re-sends the Inngest event with a `retry-${Date.now()}` suffix so the
 *      24h idempotency dedup doesn't collapse the retry into the original run.
 *   5. Persists the new event id so the admin UI can deep-link.
 *
 * Logging goes through an OTEL span; we don't persist a DB audit row yet —
 * `AuthAuditEvent` is auth-scoped and a public admin-action log is its own
 * design decision.
 */

import { Prisma } from "@prisma/client";
import { getSession } from "@/lib/auth/session";
import { can } from "@/lib/auth/policy";
import { prisma } from "@/lib/db";
import { sendIngestProcessEvent } from "@/lib/inngest/ingest-trigger";
import { sendVideoProcessEvent } from "@/lib/inngest/video-trigger";
import {
  INGEST_ACTIVE_STATUSES,
  VIDEO_ACTIVE_STATUSES,
  stuckStatus,
} from "@/lib/inngest/stuck";
import { withIngestSpan } from "@/lib/otel/ingest";

export type RetryResult =
  | { ok: true; eventId: string }
  | { ok: false; error: RetryError };

export type RetryError =
  | "forbidden"
  | "not-found"
  | "not-terminal"
  | "send-failed";

const TERMINAL_INGEST_STATUSES: ReadonlySet<string> = new Set([
  "failed",
  "cancelled",
]);

const TERMINAL_VIDEO_STATUSES: ReadonlySet<string> = new Set(["failed"]);

/** Resetting the row to `queued` + handing the state machine back to Inngest
 *  is the same reset `/api/upload/complete` would do for a brand-new job, so
 *  the `ingest.process` function can't tell "retry" from "first run" except
 *  by the event-id suffix (which is intentional). */
export async function retryIngestJob(jobId: string): Promise<RetryResult> {
  const session = await getSession();
  if (!session || !can(session.role, "admin.manage")) {
    return { ok: false, error: "forbidden" };
  }

  const row = await prisma.ingestionJob.findUnique({
    where: { id: jobId },
    select: {
      id: true,
      status: true,
      startedAt: true,
      updatedAt: true,
      sourceFileKey: true,
      sourceFileName: true,
      sourceKind: true,
      sizeBytes: true,
      createdById: true,
    },
  });
  if (!row) return { ok: false, error: "not-found" };

  const now = new Date();
  const eligible =
    TERMINAL_INGEST_STATUSES.has(row.status) ||
    stuckStatus(
      { status: row.status, startedAt: row.startedAt, updatedAt: row.updatedAt },
      INGEST_ACTIVE_STATUSES,
      now,
    ) === "stuck";
  if (!eligible) return { ok: false, error: "not-terminal" };

  await prisma.ingestionJob.update({
    where: { id: jobId },
    data: {
      status: "queued",
      errorMessage: null,
      startedAt: null,
      finishedAt: null,
      trace: Prisma.JsonNull,
    },
  });

  try {
    const { eventId } = await withIngestSpan(
      "ingest.retry",
      {
        "tb.job_id": jobId,
        "tb.actor_user_id": session.userId,
        "tb.previous_status": row.status,
      },
      async () =>
        sendIngestProcessEvent(
          {
            jobId: row.id,
            userId: row.createdById,
            sourceFileKey: row.sourceFileKey,
            sourceFileName: row.sourceFileName,
            sourceKind: row.sourceKind,
            sizeBytes: row.sizeBytes,
          },
          { retrySuffix: `retry-${now.getTime()}` },
        ),
    );
    await prisma.ingestionJob.update({
      where: { id: jobId },
      data: { lastInngestEventId: eventId },
    });
    return { ok: true, eventId };
  } catch {
    return { ok: false, error: "send-failed" };
  }
}

export async function retryVideoJob(videoId: string): Promise<RetryResult> {
  const session = await getSession();
  if (!session || !can(session.role, "admin.manage")) {
    return { ok: false, error: "forbidden" };
  }

  const row = await prisma.video.findUnique({
    where: { id: videoId },
    select: {
      id: true,
      status: true,
      createdAt: true,
      updatedAt: true,
      originalKey: true,
      originalName: true,
      article: { select: { authorId: true } },
    },
  });
  if (!row || !row.article) return { ok: false, error: "not-found" };

  const now = new Date();
  const eligible =
    TERMINAL_VIDEO_STATUSES.has(row.status) ||
    stuckStatus(
      // Video has no startedAt column — createdAt is the best "age" we have.
      { status: row.status, startedAt: row.createdAt, updatedAt: row.updatedAt },
      VIDEO_ACTIVE_STATUSES,
      now,
    ) === "stuck";
  if (!eligible) return { ok: false, error: "not-terminal" };

  await prisma.video.update({
    where: { id: videoId },
    data: {
      status: "queued",
      errorMessage: null,
      processingJobId: null,
    },
  });

  try {
    const { eventId } = await withIngestSpan(
      "video.retry",
      {
        "tb.video_id": videoId,
        "tb.actor_user_id": session.userId,
        "tb.previous_status": row.status,
      },
      async () =>
        sendVideoProcessEvent(
          {
            videoId: row.id,
            userId: row.article!.authorId,
            sourceKey: row.originalKey,
            originalName: row.originalName,
          },
          { retrySuffix: `retry-${now.getTime()}` },
        ),
    );
    await prisma.video.update({
      where: { id: videoId },
      data: { lastInngestEventId: eventId },
    });
    return { ok: true, eventId };
  } catch {
    return { ok: false, error: "send-failed" };
  }
}
