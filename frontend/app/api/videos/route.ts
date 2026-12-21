import { can } from "@/lib/auth/policy";
import { getSession } from "@/lib/auth/session";
import { prisma } from "@/lib/db";
import { slugifyTitle } from "@/lib/editor/draft";
import {
  inngestVideoPipelineEnabled,
  sendVideoProcessEvent,
} from "@/lib/inngest/video-trigger";
import {
  keyOwnedBy,
  safeFileName,
  videoKindOf,
  withinVideoUploadLimit,
} from "@/lib/ingestion/object-key";
import { forbidBadOrigin } from "@/lib/security/request-origin";
import { enqueueVideoJob, videoQueueEnabled } from "@/lib/video/queue";

/**
 * Creates a video article from an already-uploaded SeaweedFS object.
 *
 * Phase 1a (spec 22 §0): video is stored directly as its original. Playback
 * from the source MP4 will be wired in the next commit; HLS transcode via the
 * FastAPI /video/process pipeline ships in phase 2.
 */
export async function POST(request: Request): Promise<Response> {
  const blocked = forbidBadOrigin(request);
  if (blocked) return blocked;

  const session = await getSession();
  if (!session) return Response.json({ error: "Sign in to continue." }, { status: 401 });
  if (!can(session.role, "article.create")) {
    return Response.json(
      { error: "Your role can read articles. An author, reviewer, or admin can upload videos." },
      { status: 403 },
    );
  }

  const body = (await request.json().catch(() => null)) as {
    title?: unknown;
    summary?: unknown;
    categoryId?: unknown;
    tagIds?: unknown;
    originalKey?: unknown;
    originalName?: unknown;
    originalBytes?: unknown;
    mimeType?: unknown;
  } | null;

  const title = typeof body?.title === "string" ? body.title.trim() : "";
  if (title.length < 2 || title.length > 200) {
    return Response.json({ error: "Title must be 2 to 200 characters." }, { status: 400 });
  }

  const summary = typeof body?.summary === "string" ? body.summary.trim().slice(0, 500) : "";

  const originalKey = typeof body?.originalKey === "string" ? body.originalKey : "";
  if (!keyOwnedBy(session.userId, originalKey)) {
    return Response.json({ error: "That video file is not in storage." }, { status: 422 });
  }

  const originalName = typeof body?.originalName === "string" ? safeFileName(body.originalName) : "";
  if (!videoKindOf(originalName)) {
    return Response.json(
      { error: "Only .mp4, .mov, .m4v, .mkv, .webm, .mpeg, .mpg, or .avi videos can be uploaded." },
      { status: 415 },
    );
  }

  const originalBytes = typeof body?.originalBytes === "number" ? Math.floor(body.originalBytes) : 0;
  if (!withinVideoUploadLimit(originalBytes)) {
    return Response.json({ error: "That video is larger than 5 GB." }, { status: 413 });
  }

  const mimeType = typeof body?.mimeType === "string" && body.mimeType.startsWith("video/")
    ? body.mimeType
    : "video/mp4";

  const categoryId = typeof body?.categoryId === "string" && body.categoryId ? body.categoryId : null;
  const rawTagIds = Array.isArray(body?.tagIds)
    ? (body!.tagIds as unknown[]).filter((x): x is string => typeof x === "string" && x.length > 0)
    : [];
  const tagIds = Array.from(new Set(rawTagIds)).slice(0, 20);

  const slug = await uniqueVideoSlug(slugifyTitle(title));

  const result = await prisma.$transaction(async (tx) => {
    const article = await tx.article.create({
      data: {
        slug,
        title,
        summary: summary || null,
        kind: "video",
        status: "draft",
        authorId: session.userId,
        categoryId,
        tags: tagIds.length
          ? { create: tagIds.map((tagId) => ({ tagId })) }
          : undefined,
      },
      select: { id: true, slug: true },
    });

    const video = await tx.video.create({
      data: {
        articleId: article.id,
        originalKey,
        originalBytes,
        originalName,
        mimeType,
        // Queue for the ffmpeg pipeline when Redis is available; otherwise the
        // UI still shows the upload and an operator can re-enqueue later.
        // Inngest path uses the same `queued` status — the Python function
        // flips to `processing` at the first step boundary.
        status: videoQueueEnabled() ? "queued" : "ready",
      },
      select: { id: true, status: true },
    });

    return { article, video };
  });

  if (result.video.status === "queued") {
    if (inngestVideoPipelineEnabled()) {
      await sendVideoProcessEvent({
        videoId: result.video.id,
        userId: session.userId,
        sourceKey: originalKey,
        originalName,
      });
    } else {
      await enqueueVideoJob(result.video.id, session.userId);
    }
  }

  return Response.json({
    articleId: result.article.id,
    slug: result.article.slug,
    videoId: result.video.id,
    status: result.video.status,
  });
}

async function uniqueVideoSlug(base: string): Promise<string> {
  let slug = base || "video";
  for (let n = 2; n < 50; n += 1) {
    const found = await prisma.article.findUnique({ where: { slug }, select: { id: true } });
    if (!found) return slug;
    slug = `${base}-${n}`;
  }
  return `${base}-${Date.now()}`;
}
