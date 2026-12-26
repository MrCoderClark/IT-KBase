import Link from "next/link";
import { notFound } from "next/navigation";
import { Pencil, Play } from "lucide-react";
import { Breadcrumbs } from "@/components/kb/breadcrumbs";
import { RecordArticleView } from "@/components/kb/record-article-view";
import { ShareLinkButton } from "@/components/kb/share-link-button";
import { StatusChip } from "@/components/kb/status-chip";
import { TagChip } from "@/components/kb/tag-chip";
import { TopicArt } from "@/components/kb/topic-art";
import { UserAvatar } from "@/components/kb/user-avatar";
import { VideoDownloadButton } from "@/components/kb/video-download-button";
import { can, canEditArticle } from "@/lib/auth/policy";
import { getSession } from "@/lib/auth/session";
import { prisma } from "@/lib/db";
import { getCourseContextForArticle } from "@/lib/courses/context";
import { formatDuration } from "@/lib/kb/home";
import { topicFor } from "@/lib/kb/topic";
import { getUpNextVideos } from "@/lib/queries/home";
import { articlePassesPageAccess } from "@/lib/queries/page-access";
import { getEngagementSummary } from "@/lib/videos/engagement-queries";
import { CoursePlaylist } from "./course-playlist";
import { VideoChapterBar } from "./video-chapters";
import { VideoComments } from "./video-comments";
import { VideoLikeButton } from "./video-like-button";
import { VideoPlayer } from "./video-player";
import { VideoProgress } from "./video-progress";
import { VideoRetryButton } from "./video-retry-button";
import { VideoTranscript } from "./video-transcript";

/**
 * Video article: player and transcript side by side, then title and actions,
 * comments, and what to watch next. Layout from Docs/mocks/techbase-v3-video.png.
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
      views: true,
      author: { select: { id: true, name: true, avatarUrl: true } },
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
          status: true,
          durationSeconds: true,
          width: true,
          height: true,
          captionsKey: true,
          chapters: true,
          errorMessage: true,
          createdAt: true,
        },
      },
    },
  });
  if (!article || !article.video) notFound();

  const allowed = await articlePassesPageAccess(session.role, session.userId, {
    id: article.id,
    authorId: article.author.id,
    status: article.status,
  });
  if (!allowed) notFound();

  const video = article.video;
  const ready = video.status === "ready";
  const [courseContext, engagement, upNext, watch] = await Promise.all([
    getCourseContextForArticle(article.id, session.userId, courseSlug),
    getEngagementSummary(video.id, session.userId),
    getUpNextVideos(session.role, session.userId, article.id),
    prisma.videoWatch.findUnique({
      where: { videoId_userId: { videoId: video.id, userId: session.userId } },
      select: { positionSeconds: true, completed: true },
    }),
  ]);
  const viewerIsAdmin = can(session.role, "admin.manage");
  const chapters = toChapterList(video.chapters);
  const canEditChapters = session.userId === article.author.id || viewerIsAdmin;
  const canEdit = canEditArticle(session.role, session.userId, { authorId: article.author.id, status: article.status });
  const tags = article.tags.map(({ tag }) => tag);

  return (
    <div className="mx-auto w-full max-w-[1280px] px-4 py-6 md:px-8">
      <RecordArticleView articleId={article.id} />
      <Breadcrumbs
        segments={[
          { label: "Knowledge Base", href: "/kb" },
          ...(article.category
            ? [{ label: article.category.name, href: `/categories/${article.category.slug}` }]
            : []),
          { label: article.title },
        ]}
      />

      <div className="mt-4">
        {ready ? (
          <div className="grid overflow-hidden rounded-xl border border-border bg-surface min-[1360px]:grid-cols-[minmax(0,1fr)_360px]">
            <div className="min-w-0 self-start">
              <VideoPlayer
                videoId={video.id}
                hasCaptions={Boolean(video.captionsKey)}
                resumeAt={watch && !watch.completed ? watch.positionSeconds : 0}
              />
              {chapters.length > 1 && video.durationSeconds ? (
                <VideoChapterBar videoId={video.id} chapters={chapters} durationSeconds={video.durationSeconds} />
              ) : null}
            </div>
            <VideoTranscript
              videoId={video.id}
              hasCaptions={Boolean(video.captionsKey)}
              chapters={chapters}
              canEditChapters={canEditChapters}
            />
          </div>
        ) : (
        <div className="relative flex aspect-video items-center justify-center overflow-hidden rounded-xl bg-[#0B1220] text-white">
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
          {(article.video.status === "queued" ||
            article.video.status === "processing" ||
            article.video.status === "uploading") ? (
            <VideoProgress videoId={article.video.id} />
          ) : null}
        </div>
        )}
      </div>

      <div className="mt-6 flex flex-wrap items-start justify-between gap-6">
        <div className="min-w-0 max-w-[720px]">
          <h1 className="text-[28px] leading-9 font-bold tracking-tight text-balance text-fg">{article.title}</h1>
          {article.summary ? (
            <p className="mt-2 text-[15px] leading-6 text-fg-muted">{article.summary}</p>
          ) : canEdit ? (
            <Link href={`/kb/${slug}/edit`} className="mt-2 inline-block text-[14px] font-medium text-accent hover:underline">
              Add a summary
            </Link>
          ) : null}
          <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-2 text-[13px] leading-5 text-fg-subtle">
            <span className="flex items-center gap-2">
              <UserAvatar name={article.author.name} src={article.author.avatarUrl} size={24} />
              {article.author.name}
            </span>
            <span>Updated {shortDate(article.updatedAt)}</span>
            <span className="tabular-nums">
              {article.views === 1 ? "1 view" : `${article.views.toLocaleString("en-US")} views`}
            </span>
            {article.status === "published" ? null : <StatusChip status={article.status} />}
            {tags.map((tag) => (
              <TagChip key={tag.slug} name={tag.name} slug={tag.slug} />
            ))}
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {ready ? (
            <VideoLikeButton
              videoId={video.id}
              initialLiked={engagement.userLiked}
              initialCount={engagement.likeCount}
              canLike
            />
          ) : null}
          <ShareLinkButton />
          {ready ? <VideoDownloadButton videoId={video.id} originalName={video.originalName} /> : null}
          {canEdit ? (
            <Link
              href={`/kb/${slug}/edit`}
              className="inline-flex h-9 items-center gap-2 rounded-sm border border-border-strong bg-surface px-3.5 text-[14px] font-semibold text-fg transition-colors hover:bg-surface-muted"
            >
              <Pencil size={14} aria-hidden />
              Edit
            </Link>
          ) : null}
        </div>
      </div>

      <div className="mt-8 grid gap-10 wide:grid-cols-[minmax(0,1fr)_320px]">
        <VideoComments
          videoId={video.id}
          viewerId={session.userId}
          viewerIsAdmin={viewerIsAdmin}
          commentCount={engagement.commentCount}
        />

        <aside className="flex min-w-0 flex-col gap-8">
          {courseContext ? <CoursePlaylist context={courseContext} /> : null}
          {!courseContext && upNext.length > 0 ? (
            <section>
              <h2 className="mb-2 text-[20px] leading-7 font-semibold text-fg">Up next</h2>
              <ul>
                {upNext.map((card) => (
                  <li key={card.slug}>
                    <Link href={`/kb/${card.slug}`} className="group flex items-center gap-3 py-2">
                      <span className="relative h-[68px] w-28 shrink-0 overflow-hidden rounded-sm">
                        <TopicArt topic={topicFor(card.category, card.title, "video")} />
                        {card.durationSeconds ? (
                          <span className="absolute bottom-1.5 left-1.5 rounded-xs bg-[#0B1220] px-1.5 py-0.5 text-[12px] leading-4 font-medium text-white tabular-nums">
                            {formatDuration(card.durationSeconds)}
                          </span>
                        ) : null}
                      </span>
                      <span className="line-clamp-2 min-w-0 text-[14px] leading-5 font-semibold text-fg group-hover:text-accent">
                        {card.title}
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>
            </section>
          ) : null}

          <details className="border-t border-border pt-4" open={!ready}>
            <summary className="cursor-pointer text-[14px] leading-6 font-semibold text-fg">File details</summary>
            <dl className="mt-2 grid gap-2 text-[13px] leading-5">
              <Row label="File" value={video.originalName} />
              <Row label="Size" value={formatBytes(video.originalBytes)} />
              {video.durationSeconds ? <Row label="Length" value={formatDuration(video.durationSeconds)} /> : null}
              {video.width && video.height ? <Row label="Resolution" value={`${video.width} × ${video.height}`} /> : null}
              {engagement.avgWatchSeconds ? (
                <Row label="Average watch time" value={formatDuration(engagement.avgWatchSeconds)} />
              ) : null}
              <Row label="Uploaded" value={shortDate(video.createdAt)} />
              {ready ? null : <Row label="Status" value={statusLabel(video.status)} />}
            </dl>
          </details>
        </aside>
      </div>
    </div>
  );
}

function shortDate(date: Date): string {
  return date.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
}

function Row({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-3">
      <dt className="text-fg-muted">{label}</dt>
      <dd className="min-w-0 text-right break-words text-fg">{value}</dd>
    </div>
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

