import { prisma } from "@/lib/db";

export type CourseListItem = {
  id: string;
  slug: string;
  title: string;
  description: string | null;
  coverKey: string | null;
  itemCount: number;
  updatedAt: Date;
};

export type CourseDetailItem = {
  id: string;
  position: number;
  article: {
    id: string;
    slug: string;
    title: string;
    kind: "article" | "video";
    summary: string | null;
    updatedAt: Date;
    video: {
      id: string;
      status: string;
      durationSeconds: number | null;
      posterKey: string | null;
    } | null;
  };
};

export type CourseDetail = {
  id: string;
  slug: string;
  title: string;
  description: string | null;
  coverKey: string | null;
  createdAt: Date;
  updatedAt: Date;
  items: CourseDetailItem[];
};

export async function listCourses(): Promise<CourseListItem[]> {
  const rows = await prisma.course.findMany({
    orderBy: { updatedAt: "desc" },
    select: {
      id: true,
      slug: true,
      title: true,
      description: true,
      coverKey: true,
      updatedAt: true,
      _count: { select: { items: true } },
    },
  });
  return rows.map((r) => ({
    id: r.id,
    slug: r.slug,
    title: r.title,
    description: r.description,
    coverKey: r.coverKey,
    itemCount: r._count.items,
    updatedAt: r.updatedAt,
  }));
}

export async function getCourseBySlug(slug: string): Promise<CourseDetail | null> {
  const course = await prisma.course.findUnique({
    where: { slug },
    select: {
      id: true,
      slug: true,
      title: true,
      description: true,
      coverKey: true,
      createdAt: true,
      updatedAt: true,
      items: {
        orderBy: { position: "asc" },
        select: {
          id: true,
          position: true,
          article: {
            select: {
              id: true,
              slug: true,
              title: true,
              kind: true,
              summary: true,
              updatedAt: true,
              video: {
                select: { id: true, status: true, durationSeconds: true, posterKey: true },
              },
            },
          },
        },
      },
    },
  });
  if (!course) return null;
  return {
    id: course.id,
    slug: course.slug,
    title: course.title,
    description: course.description,
    coverKey: course.coverKey,
    createdAt: course.createdAt,
    updatedAt: course.updatedAt,
    items: course.items.map((i) => ({
      id: i.id,
      position: i.position,
      article: {
        id: i.article.id,
        slug: i.article.slug,
        title: i.article.title,
        kind: i.article.kind as "article" | "video",
        summary: i.article.summary,
        updatedAt: i.article.updatedAt,
        video: i.article.video,
      },
    })),
  };
}

/** Articles that an author can add to a course (published or their own draft/review),
 *  excluding those already in the given course. Case-insensitive title contains. */
export async function searchAddableArticles(
  courseId: string,
  query: string,
  viewerUserId: string,
  isAdmin: boolean,
): Promise<{ id: string; slug: string; title: string; kind: "article" | "video" }[]> {
  const q = query.trim();
  const take = 20;
  const existing = await prisma.courseItem.findMany({
    where: { courseId },
    select: { articleId: true },
  });
  const excludeIds = existing.map((e) => e.articleId);

  const visibility = isAdmin
    ? {}
    : { OR: [{ status: "published" as const }, { authorId: viewerUserId }] };
  const rows = await prisma.article.findMany({
    where: {
      id: { notIn: excludeIds.length ? excludeIds : undefined },
      ...visibility,
      ...(q ? { title: { contains: q, mode: "insensitive" as const } } : {}),
    },
    orderBy: { updatedAt: "desc" },
    take,
    select: { id: true, slug: true, title: true, kind: true },
  });
  return rows.map((r) => ({
    id: r.id,
    slug: r.slug,
    title: r.title,
    kind: r.kind as "article" | "video",
  }));
}
