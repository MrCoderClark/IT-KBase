import Form from "next/form";
import Link from "next/link";
import { Suspense } from "react";
import { ArrowUp, Play } from "lucide-react";
import { StatusChip } from "@/components/kb/status-chip";
import { TopicArt, TopicCover } from "@/components/kb/topic-art";
import { can } from "@/lib/auth/policy";
import { getSession, requestTime } from "@/lib/auth/session";
import { formatDuration, type Featured, type TopicCount } from "@/lib/kb/home";
import { topicFor } from "@/lib/kb/topic";
import { getHomeData, type VideoCard } from "@/lib/queries/home";
import type { Article } from "@/lib/types/article";

/**
 * Home: a featured article beside the assistant, then topics, recent articles,
 * and videos. Layout from Docs/mocks/techbase-v2-home.png. Everything reads
 * Postgres inside Suspense (`cacheComponents`).
 */
export default function HomePage() {
  return (
    <div className="mx-auto w-full max-w-[1280px] px-4 py-8 md:px-8">
      <Suspense fallback={<HomeFallback />}>
        <Home />
      </Suspense>
    </div>
  );
}

async function Home() {
  const session = await getSession();
  if (!session) return null;
  const now = await requestTime();
  const home = await getHomeData(session.role, session.userId, now);
  const canCreate = can(session.role, "article.create");

  return (
    <>
      <div className="grid gap-6 wide:grid-cols-[minmax(0,1fr)_340px]">
        {home.featured ? <FeaturedCover featured={home.featured} /> : <EmptyCover canCreate={canCreate} />}
        <AskCard titles={home.askable} />
      </div>

      {home.topics.length > 0 ? (
        <section className="mt-10">
          <SectionHeading title="Browse by topic" href="/categories" link="All topics" />
          <ul className="grid grid-cols-2 gap-4 md:grid-cols-3 wide:grid-cols-6">
            {home.topics.map((topic) => (
              <TopicTile key={topic.slug} topic={topic} />
            ))}
          </ul>
        </section>
      ) : null}

      <div className={home.videos.length > 0 ? "grid gap-x-12 wide:grid-cols-2" : undefined}>
        <section className="mt-10 min-w-0">
          <SectionHeading title="Recently updated" href="/kb/recent" link="View all">
            {home.draftCount > 0 ? (
              <Link href="/kb/drafts" className="text-[14px] font-medium text-accent hover:underline">
                My drafts ({home.draftCount})
              </Link>
            ) : null}
          </SectionHeading>
          {home.recent.length === 0 ? (
            <p className="text-[14px] leading-6 text-fg-muted">
              No articles yet. {canCreate ? "Upload a Word or PDF, or start one from scratch." : null}
            </p>
          ) : (
            <ul>
              {home.recent.map((article) => (
                <RecentRow key={article.id} article={article} now={now} />
              ))}
            </ul>
          )}
        </section>

        {home.videos.length > 0 ? (
          <section className="mt-10 min-w-0">
            <SectionHeading title="Watch and learn" href="/courses" link="Courses" />
            <ul className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              {home.videos.map((video) => (
                <VideoTile key={video.slug} video={video} />
              ))}
            </ul>
          </section>
        ) : null}
      </div>
    </>
  );
}

const FEATURED_COPY: Record<Featured["kind"], { label: string; action: string }> = {
  popular: { label: "Most used this week", action: "Open article" },
  latest: { label: "Latest update", action: "Open article" },
  draft: { label: "Pick up where you left off", action: "Open draft" },
};

function FeaturedCover({ featured: { kind, article } }: { featured: Featured }) {
  const copy = FEATURED_COPY[kind];
  return (
    <TopicCover
      topic={topicFor(article.category, article.title, article.kind === "video" ? "video" : "general")}
      className="flex min-h-[320px] flex-col justify-end p-6 md:p-8"
    >
      <div className="md:max-w-[50%]">
        <p className="text-[14px] leading-5 font-medium">{copy.label}</p>
        <h1 className="mt-2 text-[36px] leading-[42px] font-bold tracking-tight text-balance">{article.title}</h1>
        {article.summary ? <p className="mt-3 line-clamp-3 text-[15px] leading-6">{article.summary}</p> : null}
        <CoverLink href={`/kb/${article.slug}`}>{copy.action}</CoverLink>
      </div>
    </TopicCover>
  );
}

function EmptyCover({ canCreate }: { canCreate: boolean }) {
  return (
    <TopicCover topic="general" className="flex min-h-[320px] flex-col justify-end p-6 md:p-8">
      <div className="md:max-w-[50%]">
        <h1 className="text-[36px] leading-[42px] font-bold tracking-tight text-balance">
          {canCreate ? "Start your knowledge base" : "Nothing published yet"}
        </h1>
        <p className="mt-3 text-[15px] leading-6">
          {canCreate
            ? "Import a Word document or PDF. You review the draft before anyone else sees it."
            : "Articles show up here as soon as your team publishes them."}
        </p>
        {canCreate ? <CoverLink href="/import">Import a document</CoverLink> : null}
      </div>
    </TopicCover>
  );
}

function CoverLink({ href, children }: { href: string; children: React.ReactNode }) {
  return (
    <Link
      href={href}
      className="mt-5 inline-flex h-10 items-center rounded-sm bg-white px-4 text-[14px] font-semibold text-[#0B1220] transition-colors hover:bg-[#E7EFFF]"
    >
      {children}
    </Link>
  );
}

function AskCard({ titles }: { titles: string[] }) {
  return (
    <section className="flex flex-col rounded-xl border border-border bg-surface p-6">
      <h2 className="text-[20px] leading-7 font-semibold text-fg">Ask TechBase</h2>
      <p className="mt-2 mb-6 text-[14px] leading-5 text-fg-muted">
        {titles.length > 0
          ? "Get an answer from articles you can open, with its sources beside it."
          : "Answers come from published articles. Publish your first one to get useful answers here."}
      </p>
      {titles.length > 0 ? (
        <ul className="mb-6 flex flex-col gap-2">
          {titles.map((title) => (
            <li key={title}>
              <Link
                href={`/assistant?q=${encodeURIComponent(`Summarize the key steps in "${title}"`)}`}
                prefetch={false}
                className="block rounded-md bg-accent-soft px-3 py-2.5 text-[14px] leading-5 text-fg hover:underline"
              >
                Summarize the steps in {title}
              </Link>
            </li>
          ))}
        </ul>
      ) : null}
      <Form
        action="/assistant"
        className="mt-auto flex h-11 items-center rounded-sm border border-border-strong bg-surface pr-1 pl-3 focus-within:border-accent focus-within:shadow-[var(--shadow-focus)]"
      >
        <input
          name="q"
          required
          maxLength={500}
          autoComplete="off"
          aria-label="Ask a question"
          placeholder="Ask a question"
          data-search-field
          className="min-w-0 flex-1 bg-transparent text-[14px] text-fg placeholder:text-fg-subtle"
        />
        <button
          type="submit"
          aria-label="Ask"
          className="inline-flex size-9 items-center justify-center rounded-sm text-fg-muted transition-colors hover:bg-surface-muted hover:text-fg"
        >
          <ArrowUp size={18} aria-hidden />
        </button>
      </Form>
    </section>
  );
}

function SectionHeading({
  title,
  href,
  link,
  children,
}: {
  title: string;
  href: string;
  link: string;
  children?: React.ReactNode;
}) {
  return (
    <div className="mb-4 flex items-baseline gap-4">
      <h2 className="flex-1 text-[20px] leading-7 font-semibold text-fg">{title}</h2>
      {children}
      <Link href={href} className="text-[14px] font-medium text-accent hover:underline">
        {link}
      </Link>
    </div>
  );
}

function TopicTile({ topic }: { topic: TopicCount }) {
  return (
    <li>
      <Link href={`/categories/${topic.slug}`} className="group block">
        <span className="block h-28 overflow-hidden rounded-lg">
          <TopicArt topic={topicFor(topic)} />
        </span>
        <span className="mt-3 block truncate text-[14px] leading-5 font-semibold text-fg group-hover:text-accent">
          {topic.name}
        </span>
        <span className="block text-[13px] leading-5 text-fg-subtle">
          {topic.count === 0 ? "No articles yet" : topic.count === 1 ? "1 article" : `${topic.count} articles`}
        </span>
      </Link>
    </li>
  );
}

function RecentRow({ article, now }: { article: Article; now: Date }) {
  return (
    <li className="border-b border-border">
      <Link href={`/kb/${article.slug}`} className="group flex items-center gap-4 py-3">
        <span className="h-13 w-18 shrink-0 overflow-hidden rounded-sm">
          <TopicArt topic={topicFor(article.category, article.title, article.kind === "video" ? "video" : "general")} />
        </span>
        <span className="min-w-0 flex-1">
          <span className="block truncate text-[14px] leading-5 font-semibold text-fg group-hover:text-accent">
            {article.title}
          </span>
          <span className="block truncate text-[13px] leading-5 text-fg-subtle">
            {article.category ? `${article.category.name}, updated` : "Updated"}{" "}
            {relativeUpdated(article.updatedAt, now)} by {article.author.name}
          </span>
        </span>
        {article.status === "published" ? null : <StatusChip status={article.status} />}
      </Link>
    </li>
  );
}

function VideoTile({ video }: { video: VideoCard }) {
  const percent = video.watchedPercent;
  return (
    <li>
      <Link href={`/kb/${video.slug}`} className="group block">
        <span className="relative block h-[136px] overflow-hidden rounded-md">
          <TopicArt topic={topicFor(video.category, video.title, "video")} />
          <span className="absolute bottom-3 left-3 inline-flex items-center gap-1.5 rounded-xs bg-[#0B1220] px-2 py-1 text-[12px] leading-4 font-medium text-white tabular-nums">
            <Play size={12} aria-hidden />
            {video.durationSeconds ? formatDuration(video.durationSeconds) : "Play"}
          </span>
          {percent ? (
            <span className="absolute bottom-0 left-0 h-1 bg-[#93B4FF]" style={{ width: `${percent}%` }} />
          ) : null}
        </span>
        <span className="mt-2 block truncate text-[14px] leading-5 font-semibold text-fg group-hover:text-accent">
          {video.title}
        </span>
        <span className="block text-[13px] leading-5 text-fg-subtle">
          {percent === null ? "Not watched yet" : percent === 100 ? "Watched" : `${percent}% watched`}
        </span>
      </Link>
    </li>
  );
}

function HomeFallback() {
  return (
    <div aria-busy="true" className="grid gap-6 wide:grid-cols-[minmax(0,1fr)_340px]">
      <span className="sr-only">Loading Home</span>
      <div className="h-[320px] rounded-xl bg-surface-muted" />
      <div className="h-[320px] rounded-xl bg-surface-muted" />
    </div>
  );
}

function relativeUpdated(iso: string, now: Date): string {
  const then = new Date(iso);
  const minutes = Math.round((now.getTime() - then.getTime()) / 60_000);
  if (minutes < 1) return "just now";
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.round(hours / 24);
  if (days < 7) return `${days}d ago`;
  return then.toLocaleDateString("en-US", { month: "short", day: "numeric" });
}
