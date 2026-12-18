"use server";

import { revalidatePath } from "next/cache";
import { Prisma } from "@prisma/client";
import { can } from "@/lib/auth/policy";
import { getSession, type AppSession } from "@/lib/auth/session";
import { prisma } from "@/lib/db";

export type ActionResult<T = null> = { ok: true; data: T } | { ok: false; error: string };

type AuthGate = { ok: true; session: AppSession } | { ok: false; error: string };

async function requireAuthor(): Promise<AuthGate> {
  const session = await getSession();
  if (!session) return { ok: false, error: "Sign in to continue." };
  if (!can(session.role, "article.create")) {
    return { ok: false, error: "You do not have permission to manage courses." };
  }
  return { ok: true, session };
}

function slugify(value: string): string {
  return value
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 80);
}

export async function createCourse(input: {
  title: string;
  slug?: string;
  description?: string;
}): Promise<ActionResult<{ slug: string }>> {
  const gate = await requireAuthor();
  if (!gate.ok) return { ok: false, error: gate.error };

  const title = input.title.trim();
  if (!title) return { ok: false, error: "Title is required." };
  const slug = slugify(input.slug?.trim() || title);
  if (!slug) return { ok: false, error: "That slug is empty." };

  try {
    await prisma.course.create({
      data: {
        slug,
        title,
        description: input.description?.trim() || null,
      },
    });
  } catch (err) {
    if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002") {
      return { ok: false, error: "A course with that slug already exists." };
    }
    throw err;
  }
  revalidatePath("/courses");
  return { ok: true, data: { slug } };
}

export async function updateCourse(
  id: string,
  input: { title: string; description?: string },
): Promise<ActionResult> {
  const gate = await requireAuthor();
  if (!gate.ok) return { ok: false, error: gate.error };
  const title = input.title.trim();
  if (!title) return { ok: false, error: "Title is required." };
  const course = await prisma.course.update({
    where: { id },
    data: { title, description: input.description?.trim() || null },
    select: { slug: true },
  });
  revalidatePath("/courses");
  revalidatePath(`/courses/${course.slug}`);
  return { ok: true, data: null };
}

export async function deleteCourse(id: string): Promise<ActionResult> {
  const gate = await requireAuthor();
  if (!gate.ok) return { ok: false, error: gate.error };
  await prisma.course.delete({ where: { id } });
  revalidatePath("/courses");
  return { ok: true, data: null };
}

export async function addCourseItem(
  courseId: string,
  articleId: string,
): Promise<ActionResult> {
  const gate = await requireAuthor();
  if (!gate.ok) return { ok: false, error: gate.error };

  const course = await prisma.course.findUnique({ where: { id: courseId }, select: { slug: true } });
  if (!course) return { ok: false, error: "Course not found." };

  const article = await prisma.article.findUnique({ where: { id: articleId }, select: { id: true } });
  if (!article) return { ok: false, error: "Article not found." };

  const last = await prisma.courseItem.findFirst({
    where: { courseId },
    orderBy: { position: "desc" },
    select: { position: true },
  });
  const nextPosition = (last?.position ?? -1) + 1;

  try {
    await prisma.courseItem.create({
      data: { courseId, articleId, position: nextPosition },
    });
  } catch (err) {
    if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002") {
      return { ok: false, error: "Could not add — position conflict." };
    }
    throw err;
  }
  revalidatePath(`/courses/${course.slug}`);
  return { ok: true, data: null };
}

export async function removeCourseItem(itemId: string): Promise<ActionResult> {
  const gate = await requireAuthor();
  if (!gate.ok) return { ok: false, error: gate.error };
  const item = await prisma.courseItem.findUnique({
    where: { id: itemId },
    select: { course: { select: { slug: true } } },
  });
  if (!item) return { ok: false, error: "Item not found." };
  await prisma.courseItem.delete({ where: { id: itemId } });
  revalidatePath(`/courses/${item.course.slug}`);
  return { ok: true, data: null };
}

/** Swap positions with the neighbor (up or down). Two-step to avoid the
 *  `(courseId, position)` unique-index conflict: park the mover at -1 first. */
export async function moveCourseItem(
  itemId: string,
  direction: "up" | "down",
): Promise<ActionResult> {
  const gate = await requireAuthor();
  if (!gate.ok) return { ok: false, error: gate.error };

  const current = await prisma.courseItem.findUnique({
    where: { id: itemId },
    select: { id: true, courseId: true, position: true, course: { select: { slug: true } } },
  });
  if (!current) return { ok: false, error: "Item not found." };

  const neighborPosition = direction === "up" ? current.position - 1 : current.position + 1;
  const neighbor = await prisma.courseItem.findFirst({
    where: { courseId: current.courseId, position: neighborPosition },
    select: { id: true, position: true },
  });
  if (!neighbor) return { ok: true, data: null };

  await prisma.$transaction([
    prisma.courseItem.update({ where: { id: current.id }, data: { position: -1 } }),
    prisma.courseItem.update({ where: { id: neighbor.id }, data: { position: current.position } }),
    prisma.courseItem.update({ where: { id: current.id }, data: { position: neighbor.position } }),
  ]);

  revalidatePath(`/courses/${current.course.slug}`);
  return { ok: true, data: null };
}

// --- learner-side progress -------------------------------------------------

async function requireSession(): Promise<AuthGate> {
  const session = await getSession();
  if (!session) return { ok: false, error: "Sign in to continue." };
  return { ok: true, session };
}

/** Mark the given course item as completed for the current user and record it
 *  as the last-visited item so a resume affordance can land them back here. */
export async function markCourseItemComplete(
  courseId: string,
  itemId: string,
): Promise<ActionResult> {
  const gate = await requireSession();
  if (!gate.ok) return { ok: false, error: gate.error };
  const userId = gate.session.userId;

  const item = await prisma.courseItem.findFirst({
    where: { id: itemId, courseId },
    select: { id: true, course: { select: { slug: true } } },
  });
  if (!item) return { ok: false, error: "Item not found in this course." };

  const existing = await prisma.courseProgress.findUnique({
    where: { courseId_userId: { courseId, userId } },
    select: { completedIds: true },
  });
  const nextIds = Array.from(new Set([...(existing?.completedIds ?? []), itemId]));

  await prisma.courseProgress.upsert({
    where: { courseId_userId: { courseId, userId } },
    create: { courseId, userId, completedIds: nextIds, lastItemId: itemId },
    update: { completedIds: nextIds, lastItemId: itemId },
  });

  revalidatePath(`/courses/${item.course.slug}`);
  return { ok: true, data: null };
}

/** Record this item as the user's current position in the course without
 *  marking it complete (called on page visit for the resume affordance). */
export async function setCurrentCourseItem(
  courseId: string,
  itemId: string,
): Promise<ActionResult> {
  const gate = await requireSession();
  if (!gate.ok) return { ok: false, error: gate.error };
  const userId = gate.session.userId;

  await prisma.courseProgress.upsert({
    where: { courseId_userId: { courseId, userId } },
    create: { courseId, userId, completedIds: [], lastItemId: itemId },
    update: { lastItemId: itemId },
  });
  return { ok: true, data: null };
}
