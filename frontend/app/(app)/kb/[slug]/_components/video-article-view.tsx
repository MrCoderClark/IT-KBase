import { notFound } from "next/navigation";
import { FileVideo, Play } from "lucide-react";
import { UserAvatar } from "@/components/kb/user-avatar";
import { can, canReadArticle } from "@/lib/auth/policy";
import { getSession } from "@/lib/auth/session";
import { prisma } from "@/lib/db";
import { getCourseContextForArticle } from "@/lib/courses/context";
import { getEngagementSummary } from "@/lib/videos/engagement-queries";
import { CoursePlaylist } from "./course-playlist";
import { VideoChapters } from "./video-chapters";
import { VideoComments } from "./video-comments";
import { VideoLikeButton } from "./video-like-button";
import { VideoPlayer } from "./video-player";
import { VideoProgress } from "./video-progress";
import { VideoRetryButton } from "./video-retry-button";
import { VideoTranscript } from "./video-transcript";

/**
 * Stub video article view (spec 22, phase 1a).
 *
 * Shows the upload metadata and a placeholder for the player. The actual
 * `<video>` element wiring and source proxy come in phase 1b; HLS + player
 * chrome + chapters + transcript come in phases 2–3.
 */
export async function VideoArticleView({
  slug,
  courseSlug,
}: {
  slug: string;
  courseSlug?: string;
}) {
  const session = await getSession();
  if (!session) notFound();

  const article = await prisma.article.findUnique({
    where: { slug },
    select: {
      id: true,
      title: true,
      summary: true,
      status: true,
      author: { select: { id: true, name: true, avatarUrl: true } },
      createdAt: true,
      updatedAt: true,
      category: { select: { name: true, slug: true, color: true } },
      tags: {
        select: { tag: { select: { name: true, slug: true } } },
      },
      video: {
        select: {
          id: true,
          originalName: true,
          originalBytes: true,
          mimeType: true,
          status: true,
          durationSeconds: true,
          width: true,
          height: true,
          videoCodec: true,
          captionsKey: true,
          transcriptKey: true,
          chapters: true,
          errorMessage: true,
          createdAt: true,
        },
      },
    },
  });
  if (!article || !article.video) notFound();

  const allowed = canReadArticle(session.role, session.userId, {
    authorId: article.author.id,
    status: article.status,
  });
  if (!allowed) notFound();

  const dateStr = article.updatedAt.toLocaleDateString("en-US", {
    month: "long",
    day: "numeric",
    year: "numeric",
  });

  const [courseContext, engagement] = await Promise.all([
    getCourseContextForArticle(article.id, session.userId, courseSlug),
    getEngagementSummary(article.video.id, session.userId),
  ]);
  const viewerIsAdmin = can(session.role, "admin.manage");

  return (
    <div className="mx-auto w-full max-w-[1200px] px-6 py-6">
      <header className="mb-5">
        <nav aria-label="Breadcrumb" className="mb-2 text-[12px] text-fg-subtle">
          <span>Knowledge Base</span>
          <span className="mx-1.5">›</span>
          <span>Videos</span>
          {article.category ? (
            <>
              <span className="mx-1.5">›</span>
              <span>{article.category.name}</span>
            </>
          ) : null}
        </nav>
        <h1 className="text-[26px] font-bold tracking-tight text-fg">{article.title}</h1>
        <div className="mt-2 flex flex-wrap items-center gap-3 text-[12px] text-fg-muted">
          <UserAvatar name={article.author.name} src={article.author.avatarUrl} size={20} />
          <span>Uploaded by {article.author.name}</span>
          <span aria-hidden>·</span>
          <span>Updated {dateStr}</span>
          <span aria-hidden>·</span>
          <span className="inline-flex items-center gap-1">
            <FileVideo size={12} aria-hidden /> {formatBytes(article.video.originalBytes)}
          </span>
        </div>
      </header>

      <div className="grid gap-5 md:grid-cols-[1fr_320px]">
        <section className="flex flex-col gap-4">
          {article.video.status === "ready" ? (
            <>
              <VideoPlayer
                videoId={article.video.id}
                hasCaptions={Boolean(article.video.captionsKey)}
              />
              <div className="flex items-center justify-between gap-3">
                <VideoLikeButton
                  videoId={article.video.id}
                  initialLiked={engagement.userLiked}
                  initialCount={engagement.likeCount}
                  canLike
                />
                <a href="#comments" className="text-[12px] text-fg-muted hover:text-accent">
                  {engagement.commentCount} {engagement.commentCount === 1 ? "comment" : "comments"}
                </a>
              </div>
              {!article.video.captionsKey ? (
                <p className="text-[12px] text-fg-muted">
                  No captions or transcript were generated for this video (the audio may be silent,
                  or the transcriber was unavailable). Retry the pipeline to try again.
                </p>
              ) : null}
            </>
          ) : (
            <div className="relative flex aspect-video items-center justify-center overflow-hidden rounded-xl border border-border bg-[#0B1220] text-white">
              <div className="absolute inset-0 bg-gradient-to-br from-[#0B1220] to-[#182238]" />
              <div className="relative z-10 flex flex-col items-center gap-3 px-6 text-center">
                <span className="inline-flex size-16 items-center justify-center rounded-full bg-white/15 ring-1 ring-white/25 backdrop-blur-sm">
                  <Play size={28} aria-hidden className="translate-x-0.5 text-white" />
                </span>
                <div className="text-[15px] font-semibold text-white">
                  {statusLabel(article.video.status)}
                </div>
                <p className="max-w-sm text-[13px] text-white/70">
                  {article.video.status === "failed" && article.video.errorMessage
                    ? article.video.errorMessage
                    : "Processing this video — the progress bar below updates live, and the page switches to the player as soon as it finishes."}
                </p>
                {article.video.status === "failed" ? (
                  <VideoRetryButton videoId={article.video.id} />
                ) : null}
              </div>
              {(article.video.status === "queued" || article.video.status === "processing" || article.video.status === "uploading") ? (
                <VideoProgress videoId={article.video.id} />
              ) : null}
            </div>
          )}

          {article.summary ? (
            <section className="rounded-xl border border-border bg-surface p-5">
              <h2 className="text-[13px] font-semibold uppercase tracking-wide text-fg-muted">
                Overview
              </h2>
              <p className="mt-2 text-[14px] leading-6 text-fg">{article.summary}</p>
            </section>
          ) : null}

          {article.video.status === "ready" ? (
            <VideoChapters
              videoId={article.video.id}
              chapters={toChapterList(article.video.chapters)}
              canEdit={session.userId === article.author.id || viewerIsAdmin}
            />
          ) : null}

          {article.video.status === "ready" && article.video.captionsKey ? (
            <VideoTranscript videoId={article.video.id} />
          ) : null}

          {article.video.status === "ready" ? (
            <VideoComments
              videoId={article.video.id}
              viewerId={session.userId}
              viewerIsAdmin={viewerIsAdmin}
              commentCount={engagement.commentCount}
            />
          ) : null}
        </section>

        <aside className="flex flex-col gap-3">
          {courseContext ? <CoursePlaylist context={courseContext} /> : null}

          <div className="rounded-xl border border-border bg-surface p-4">
            <h2 className="text-[13px] font-semibold text-fg">Video details</h2>
            <dl className="mt-3 grid grid-cols-1 gap-2 text-[12px]">
              <Row label="File" value={article.video.originalName} />
              <Row label="Format" value={article.video.mimeType} />
              <Row label="Size" value={formatBytes(article.video.originalBytes)} />
              <Row
                label="Duration"
                value={article.video.durationSeconds ? formatDuration(article.video.durationSeconds) : "Not probed yet"}
              />
              {article.video.width && article.video.height ? (
                <Row label="Resolution" value={`${article.video.width}×${article.video.height}`} />
              ) : null}
              {article.video.videoCodec ? (
                <Row label="Codec" value={article.video.videoCodec} />
              ) : null}
              <Row label="Status" value={statusLabel(article.video.status)} />
              <Row
                label="Uploaded"
                value={article.video.createdAt.toLocaleString("en-US", {
                  month: "short",
                  day: "numeric",
                  year: "numeric",
                  hour: "numeric",
                  minute: "2-digit",
                })}
              />
            </dl>
          </div>

          {article.tags.length ? (
            <div className="rounded-xl border border-border bg-surface p-4">
              <h2 className="text-[13px] font-semibold text-fg">Tags</h2>
              <div className="mt-2 flex flex-wrap gap-1.5">
                {article.tags.map(({ tag }) => (
                  <span
                    key={tag.slug}
                    className="rounded-full border border-border px-2 py-0.5 text-[11px] font-medium text-fg-muted"
                  >
                    {tag.name}
                  </span>
                ))}
              </div>
            </div>
          ) : null}

          <div className="rounded-xl border border-border bg-surface p-4">
            <h2 className="text-[13px] font-semibold text-fg">Pipeline</h2>
            <ol className="mt-2 space-y-1.5 text-[12px] text-fg-muted">
              <li className="flex items-center gap-2">
                <StepDot done /> Upload stored
              </li>
              <li className="flex items-center gap-2">
                <StepDot done={article.video.status === "ready"} /> ffmpeg transcode
              </li>
              <li className="flex items-center gap-2">
                <StepDot done={article.video.status === "ready"} /> HLS playback
              </li>
              <li className="flex items-center gap-2">
                <StepDot done={Boolean(article.video.captionsKey)} /> Whisper transcript
              </li>
              <li className="flex items-center gap-2">
                <StepDot done={toChapterList(article.video.chapters).length > 0} /> Chapters
              </li>
              <li className="flex items-center gap-2">
                <StepDot done={Boolean(courseContext)} />{" "}
                {courseContext ? (
                  <>In course: <span className="text-fg">{courseContext.courseTitle}</span></>
                ) : (
                  <>Not in a course</>
                )}
              </li>
            </ol>
          </div>
        </aside>
      </div>
    </div>
  );
}

function Row({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-3">
      <dt className="text-fg-muted">{label}</dt>
      <dd className="text-right text-fg">{value}</dd>
    </div>
  );
}

function StepDot({ done = false }: { done?: boolean }) {
  return (
    <span
      aria-hidden
      className={`size-2 rounded-full ${done ? "bg-success" : "bg-fg-subtle/40"}`}
    />
  );
}

function statusLabel(status: string): string {
  switch (status) {
    case "uploading":
      return "Uploading";
    case "queued":
      return "Queued for processing";
    case "processing":
      return "Processing…";
    case "ready":
      return "Ready";
    case "failed":
      return "Processing failed";
    default:
      return status;
  }
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
  return `${(bytes / 1024 / 1024 / 1024).toFixed(2)} GB`;
}

function toChapterList(raw: unknown): { t: number; title: string }[] {
  if (!Array.isArray(raw)) return [];
  const out: { t: number; title: string }[] = [];
  for (const entry of raw) {
    if (entry && typeof entry === "object") {
      const t = Number((entry as { t?: unknown }).t);
      const title = (entry as { title?: unknown }).title;
      if (Number.isFinite(t) && typeof title === "string" && title.trim()) {
        out.push({ t: Math.max(0, Math.floor(t)), title });
      }
    }
  }
  return out;
}

function formatDuration(seconds: number): string {
  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  const s = seconds % 60;
  if (h) return `${h}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
  return `${m}:${String(s).padStart(2, "0")}`;
}
