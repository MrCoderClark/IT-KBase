import { getSession, requestTime } from "@/lib/auth/session";
import { prisma } from "@/lib/db";
import { WATCHED_FRACTION } from "@/lib/kb/home";
import { articlePassesPageAccess } from "@/lib/queries/page-access";
import { forbidBadOrigin } from "@/lib/security/request-origin";

/**
 * Save where this person is in a video. Sent by the player while it runs and
 * when the page closes. Once finished, a video stays finished on a rewatch.
 */
export async function POST(request: Request, context: { params: Promise<{ id: string }> }): Promise<Response> {
  const blocked = forbidBadOrigin(request);
  if (blocked) return blocked;
  const session = await getSession();
  if (!session) return new Response(null, { status: 401 });

  const body = (await request.json().catch(() => null)) as { position?: unknown } | null;
  const raw = body?.position;
  if (typeof raw !== "number" || !Number.isFinite(raw) || raw < 0) return new Response(null, { status: 400 });

  const { id } = await context.params;
  const video = await prisma.video.findUnique({
    where: { id },
    select: { durationSeconds: true, article: { select: { id: true, authorId: true, status: true } } },
  });
  if (!video || !(await articlePassesPageAccess(session.role, session.userId, video.article))) {
    return new Response(null, { status: 404 });
  }

  const duration = video.durationSeconds;
  const positionSeconds = Math.min(Math.round(raw), duration ?? 24 * 60 * 60);
  const completed = duration ? raw >= duration * WATCHED_FRACTION : false;
  const now = await requestTime();
  await prisma.videoWatch.upsert({
    where: { videoId_userId: { videoId: id, userId: session.userId } },
    create: { videoId: id, userId: session.userId, positionSeconds, completed, firstWatchedAt: now, lastWatchedAt: now },
    update: { positionSeconds, lastWatchedAt: now, ...(completed ? { completed } : {}) },
  });
  return new Response(null, { status: 204 });
}
