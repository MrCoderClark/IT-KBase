/**
 * Find the course a given article is viewed inside — for the playlist rail on
 * the article page. Pure Prisma read; no auth filtering (the caller already
 * checked the article is readable).
 */

import { prisma } from "@/lib/db";

export type CoursePlaylistItem = {
  itemId: string;
  position: number;
  articleId: string;
  slug: string;
  title: string;
  kind: "article" | "video";
  durationSeconds: number | null;
};

export type CourseContext = {
  courseId: string;
  courseSlug: string;
  courseTitle: string;
  items: CoursePlaylistItem[];
  currentIndex: number;
  prev: CoursePlaylistItem | null;
  next: CoursePlaylistItem | null;
  completedItemIds: string[];
};

export async function getCourseContextForArticle(
  articleId: string,
  userId: string,
  preferCourseSlug?: string,
): Promise<CourseContext | null> {
  const memberships = await prisma.courseItem.findMany({
    where: { articleId },
    orderBy: { course: { updatedAt: "desc" } },
    select: {
      id: true,
      position: true,
      course: { select: { id: true, slug: true, title: true } },
    },
  });
  if (memberships.length === 0) return null;

  const chosen =
    (preferCourseSlug
      ? memberships.find((m) => m.course.slug === preferCourseSlug)
      : null) ?? memberships[0]!;

  const items = await prisma.courseItem.findMany({
    where: { courseId: chosen.course.id },
    orderBy: { position: "asc" },
    select: {
      id: true,
      position: true,
      articleId: true,
      article: {
        select: {
          slug: true,
          title: true,
          kind: true,
          video: { select: { durationSeconds: true } },
        },
      },
    },
  });

  const playlist: CoursePlaylistItem[] = items.map((i) => ({
    itemId: i.id,
    position: i.position,
    articleId: i.articleId,
    slug: i.article.slug,
    title: i.article.title,
    kind: i.article.kind as "article" | "video",
    durationSeconds: i.article.video?.durationSeconds ?? null,
  }));

  const currentIndex = playlist.findIndex((p) => p.articleId === articleId);
  const prev = currentIndex > 0 ? playlist[currentIndex - 1]! : null;
  const next = currentIndex >= 0 && currentIndex < playlist.length - 1 ? playlist[currentIndex + 1]! : null;

  const progress = await prisma.courseProgress.findUnique({
    where: { courseId_userId: { courseId: chosen.course.id, userId } },
    select: { completedIds: true },
  });

  return {
    courseId: chosen.course.id,
    courseSlug: chosen.course.slug,
    courseTitle: chosen.course.title,
    items: playlist,
    currentIndex,
    prev,
    next,
    completedItemIds: progress?.completedIds ?? [],
  };
}
