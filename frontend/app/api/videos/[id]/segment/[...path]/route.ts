import { mintIngestionAssertion } from "@/lib/auth/assertion";
import { getSession } from "@/lib/auth/session";
import { prisma } from "@/lib/db";
import { articlePassesPageAccess } from "@/lib/queries/page-access";

export const maxDuration = 120;

/**
 * Stream a video artifact (HLS master, child playlist, .ts segment, poster, or
 * download.mp4) through the Next BFF. Rejects anyone who cannot read the parent
 * article. Reads bytes from SeaweedFS via the FastAPI /v1/videos/object route
 * so we don't need an S3 SDK in the web tier.
 *
 * The URL-space mirrors the on-disk layout under the video's prefix:
 *   /api/videos/{id}/segment/hls/master.m3u8
 *   /api/videos/{id}/segment/hls/720p/index.m3u8
 *   /api/videos/{id}/segment/hls/720p/seg_0003.ts
 *   /api/videos/{id}/segment/poster.jpg
 *   /api/videos/{id}/segment/download.mp4
 */
export async function GET(
  _request: Request,
  context: { params: Promise<{ id: string; path: string[] }> },
): Promise<Response> {
  const session = await getSession();
  if (!session) return new Response("Sign in to continue.", { status: 401 });

  const { id, path } = await context.params;
  if (!id || !path || path.length === 0) {
    return new Response("Missing video id or path.", { status: 400 });
  }
  if (path.some((segment) => segment.includes("..") || segment.length === 0)) {
    return new Response("Invalid segment path.", { status: 400 });
  }

  const video = await prisma.video.findUnique({
    where: { id },
    select: {
      id: true,
      status: true,
      originalKey: true,
      masterPlaylistKey: true,
      article: { select: { id: true, authorId: true, status: true } },
    },
  });
  if (!video) return new Response("Video not found.", { status: 404 });
  if (!(await articlePassesPageAccess(session.role, session.userId, video.article))) {
    return new Response("You cannot view this video.", { status: 403 });
  }
  if (video.status !== "ready" || !video.masterPlaylistKey) {
    return new Response("That video is still processing.", { status: 409 });
  }

  // Build the storage key from the Video's own prefix — never trust the
  // client's path to pick the owner. masterPlaylistKey is of the shape
  // uploads/<owner>/videos/<videoId>/hls/master.m3u8, so strip the trailing
  // "hls/master.m3u8" and append the requested suffix.
  const prefix = video.masterPlaylistKey.replace(/\/hls\/master\.m3u8$/, "");
  if (!prefix.includes(`/videos/${id}`)) {
    return new Response("Video storage prefix is malformed.", { status: 500 });
  }
  const key = `${prefix}/${path.join("/")}`;

  const assertion = await mintIngestionAssertion(session, new Date());
  if (!assertion) {
    return new Response("Ingestion is not configured.", { status: 503 });
  }

  const base = (process.env.INGESTION_URL ?? "http://127.0.0.1:8080").replace(/\/$/, "");
  const upstream = await fetch(`${base}/v1/videos/object?key=${encodeURIComponent(key)}`, {
    headers: { Authorization: `Bearer ${assertion}` },
    signal: AbortSignal.timeout(60_000),
  }).catch(() => null);

  if (!upstream) {
    return new Response("Video storage unreachable.", { status: 503 });
  }
  if (upstream.status === 404) {
    return new Response("That segment does not exist.", { status: 404 });
  }
  if (!upstream.ok) {
    return new Response("Video storage rejected the read.", { status: 502 });
  }

  // Forward the body stream (works for small .ts segments and the big MP4).
  return new Response(upstream.body, {
    status: 200,
    headers: {
      "Content-Type": upstream.headers.get("Content-Type") ?? "application/octet-stream",
      "Cache-Control": "private, max-age=60",
    },
  });
}
