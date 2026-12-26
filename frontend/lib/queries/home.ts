import { prisma } from "@/lib/db";
import type { Role } from "@/lib/auth/policy";
import { windowStartDay } from "@/lib/kb/dashboard";
import { pickFeatured, topicCounts, type Featured, type TopicCount } from "@/lib/kb/home";
import { getAllCategories, getRecentlyUpdated } from "@/lib/queries/articles";
import type { Article } from "@/lib/types/article";

export type HomeVideo = {
  slug: string;
  title: string;
  category: { name: string } | null;
  durationSeconds: number | null;
  /** 0–100 for this viewer. Null when they have not started it. */
  watchedPercent: number | null;
};

export type HomeData = {
  featured: Featured | null;
  recent: Article[];
  topics: TopicCount[];
  videos: HomeVideo[];
  draftCount: number;
  /** Published titles the assistant can answer from. */
  askable: string[];
};

/** Everything on Home, limited to articles this person may open. */
export async function getHomeData(role: Role, userId: string, now: Date): Promise<HomeData> {
  const [articles, categories, opens] = await Promise.all([
    getRecentlyUpdated(role, userId),
    getAllCategories(),
    prisma.articleView.groupBy({
      by: ["articleId"],
      where: { day: { gte: windowStartDay(now, 7) } },
      _count: { _all: true },
    }),
  ]);
  const videos = await prisma.video.findMany({
    where: { status: "ready", articleId: { in: articles.map((article) => article.id) } },
    orderBy: { createdAt: "desc" },
    take: 4,
    select: {
      durationSeconds: true,
      article: { select: { slug: true, title: true, category: { select: { name: true } } } },
      watches: { where: { userId }, select: { positionSeconds: true, completed: true } },
    },
  });

  return {
    featured: pickFeatured(articles, new Map(opens.map((row) => [row.articleId, row._count._all])), userId),
    recent: articles.slice(0, 5),
    topics: topicCounts(categories, articles),
    videos: videos.map(({ article, durationSeconds, watches: [watch] }) => ({
      ...article,
      durationSeconds,
      watchedPercent: !watch
        ? null
        : watch.completed
          ? 100
          : durationSeconds
            ? Math.min(100, Math.round((watch.positionSeconds / durationSeconds) * 100))
            : 0,
    })),
    draftCount: articles.filter((article) => article.status === "draft" && article.author.id === userId).length,
    askable: articles.filter((article) => article.status === "published").slice(0, 3).map((article) => article.title),
  };
}
