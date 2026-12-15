"use server";

import { revalidatePath } from "next/cache";
import { getSession } from "@/lib/auth/session";
import { prisma } from "@/lib/db";
import { canCreateSnippet } from "@/lib/auth/snippet-policy";
import { slugifyTitle } from "@/lib/editor/draft";

export type CollectionResult =
  | { ok: true; slug: string }
  | { ok: false; error: string };

const NAME_LIMIT = 80;

export async function saveCollection(input: {
  slug?: string;
  name: string;
  description?: string;
  color?: string | null;
}): Promise<CollectionResult> {
  const session = await getSession();
  if (!session) return { ok: false, error: "Sign in to continue." };
  if (!canCreateSnippet(session.role)) {
    return { ok: false, error: "You do not have permission to manage collections." };
  }

  const name = input.name.trim().replace(/\s+/g, " ");
  if (!name) return { ok: false, error: "Enter a collection name." };
  if (name.length > NAME_LIMIT) {
    return { ok: false, error: `Use ${NAME_LIMIT} characters or fewer.` };
  }

  const existing = input.slug
    ? await prisma.collection.findUnique({
        where: { slug: input.slug },
        select: { id: true, slug: true, ownerId: true },
      })
    : null;
  if (input.slug && !existing) return { ok: false, error: "Collection not found." };
  if (existing && existing.ownerId !== session.userId) {
    return { ok: false, error: "You can only edit your own collections." };
  }

  const description = input.description?.trim() || null;
  const color = input.color?.trim() || null;

  if (existing) {
    await prisma.collection.update({
      where: { id: existing.id },
      data: { name, description, color },
    });
    revalidatePath("/collections");
    revalidatePath(`/collections/${existing.slug}`);
    return { ok: true, slug: existing.slug };
  }

  const slug = await uniqueCollectionSlug(slugifyTitle(name));
  await prisma.collection.create({
    data: {
      slug,
      name,
      description,
      color,
      ownerId: session.userId,
    },
  });
  revalidatePath("/collections");
  revalidatePath(`/collections/${slug}`);
  return { ok: true, slug };
}

export async function deleteCollection(slug: string): Promise<CollectionResult> {
  const session = await getSession();
  if (!session) return { ok: false, error: "Sign in to continue." };

  const collection = await prisma.collection.findUnique({
    where: { slug },
    select: { id: true, ownerId: true },
  });
  if (!collection) return { ok: false, error: "Collection not found." };
  if (collection.ownerId !== session.userId) {
    return { ok: false, error: "You can only delete your own collections." };
  }

  // Snippets survive — collectionId is set to null by the FK ON DELETE SET NULL.
  await prisma.collection.delete({ where: { id: collection.id } });

  revalidatePath("/collections");
  revalidatePath("/snippets");
  return { ok: true, slug };
}

async function uniqueCollectionSlug(base: string): Promise<string> {
  let slug = base || "collection";
  for (let n = 2; n < 100; n += 1) {
    const found = await prisma.collection.findUnique({
      where: { slug },
      select: { id: true },
    });
    if (!found) return slug;
    slug = `${base}-${n}`;
  }
  return `${base}-${Date.now()}`;
}
