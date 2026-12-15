"use server";

import { revalidatePath } from "next/cache";
import { Prisma, SnippetVisibility } from "@prisma/client";
import { getSession } from "@/lib/auth/session";
import { prisma } from "@/lib/db";
import {
  canCreateSnippet,
  canDeleteSnippet,
  canEditSnippet,
  canMakeSnippetPublic,
} from "@/lib/auth/snippet-policy";
import { slugifyTitle } from "@/lib/editor/draft";
import type { SnippetVisibility as TypesSnippetVisibility } from "@/lib/types/snippet";

export type SnippetFileInput = {
  name: string;
  language: string;
  content: string;
};

export type SaveSnippetInput = {
  slug?: string;
  title: string;
  description?: string;
  notes?: string;
  visibility: TypesSnippetVisibility;
  collectionSlug?: string | null;
  tagSlugs: string[];
  files: SnippetFileInput[];
};

export type SnippetResult =
  | { ok: true; slug: string }
  | { ok: false; error: string };

const TITLE_LIMIT = 160;

export async function saveSnippet(input: SaveSnippetInput): Promise<SnippetResult> {
  const session = await getSession();
  if (!session) return { ok: false, error: "Sign in to continue." };

  const title = input.title.trim();
  if (!title) return { ok: false, error: "Title is required." };
  if (title.length > TITLE_LIMIT) {
    return { ok: false, error: `Keep the title under ${TITLE_LIMIT} characters.` };
  }

  // A snippet needs at least one non-empty file OR some notes.
  const cleanFiles = input.files
    .map((f, index) => ({
      name: f.name.trim() || `file-${index + 1}`,
      language: (f.language || "text").trim().toLowerCase() || "text",
      content: f.content.replace(/\r\n/g, "\n"),
    }))
    .filter((f) => f.content.trim().length > 0);
  const notes = input.notes?.trim() ?? "";
  if (cleanFiles.length === 0 && !notes) {
    return { ok: false, error: "Add at least one code block or some notes." };
  }

  // Visibility — only reviewer/admin may set public. Fall back to library.
  let visibility: SnippetVisibility;
  if (input.visibility === "public" && !canMakeSnippetPublic(session.role)) {
    visibility = SnippetVisibility.library;
  } else {
    visibility = input.visibility as SnippetVisibility;
  }

  // Collection: must exist and be owned by the caller.
  let collectionId: string | null = null;
  if (input.collectionSlug) {
    const collection = await prisma.collection.findUnique({
      where: { slug: input.collectionSlug },
      select: { id: true, ownerId: true },
    });
    if (!collection || collection.ownerId !== session.userId) {
      return { ok: false, error: "Unknown collection." };
    }
    collectionId = collection.id;
  }

  // Tags: must already exist (reuse the article tag vocabulary).
  const tagSlugs = [...new Set(input.tagSlugs.filter(Boolean))];
  const tags =
    tagSlugs.length > 0
      ? await prisma.tag.findMany({
          where: { slug: { in: tagSlugs } },
          select: { id: true },
        })
      : [];
  if (tags.length !== tagSlugs.length) {
    return { ok: false, error: "One or more tags no longer exist." };
  }

  const existing = input.slug
    ? await prisma.snippet.findUnique({
        where: { slug: input.slug },
        select: { id: true, slug: true, authorId: true },
      })
    : null;
  if (input.slug && !existing) return { ok: false, error: "Snippet not found." };

  if (!existing) {
    if (!canCreateSnippet(session.role)) {
      return { ok: false, error: "You do not have permission to create snippets." };
    }
  } else if (!canEditSnippet(session.role, session.userId, existing)) {
    return { ok: false, error: "You do not have permission to edit this snippet." };
  }

  const slug = existing ? existing.slug : await uniqueSnippetSlug(slugifyTitle(title));
  const description = input.description?.trim() || null;
  const notesValue = notes || null;

  await prisma.$transaction(async (tx) => {
    const snippet = existing
      ? await tx.snippet.update({
          where: { id: existing.id },
          data: {
            title,
            description,
            notes: notesValue,
            visibility,
            collectionId,
          },
        })
      : await tx.snippet.create({
          data: {
            slug,
            title,
            description,
            notes: notesValue,
            visibility,
            collectionId,
            authorId: session.userId,
          },
        });

    await tx.snippetTag.deleteMany({ where: { snippetId: snippet.id } });
    if (tags.length > 0) {
      await tx.snippetTag.createMany({
        data: tags.map((tag) => ({ snippetId: snippet.id, tagId: tag.id })),
      });
    }

    await tx.snippetFile.deleteMany({ where: { snippetId: snippet.id } });
    if (cleanFiles.length > 0) {
      await tx.snippetFile.createMany({
        data: cleanFiles.map((file, order) => ({
          snippetId: snippet.id,
          name: file.name,
          language: file.language,
          content: file.content,
          order,
        })),
      });
    }
  });

  revalidatePath("/snippets");
  revalidatePath(`/snippets/${slug}`);
  if (input.collectionSlug) revalidatePath(`/collections/${input.collectionSlug}`);

  return { ok: true, slug };
}

export async function deleteSnippet(slug: string): Promise<SnippetResult> {
  const session = await getSession();
  if (!session) return { ok: false, error: "Sign in to continue." };

  const snippet = await prisma.snippet.findUnique({
    where: { slug },
    select: { id: true, authorId: true, collection: { select: { slug: true } } },
  });
  if (!snippet) return { ok: false, error: "Snippet not found." };
  if (!canDeleteSnippet(session.role, session.userId, snippet)) {
    return { ok: false, error: "You do not have permission to delete this snippet." };
  }

  await prisma.snippet.delete({ where: { id: snippet.id } });

  revalidatePath("/snippets");
  if (snippet.collection) revalidatePath(`/collections/${snippet.collection.slug}`);
  return { ok: true, slug };
}

async function uniqueSnippetSlug(base: string): Promise<string> {
  let slug = base || "snippet";
  for (let n = 2; n < 100; n += 1) {
    const found = await prisma.snippet.findUnique({
      where: { slug },
      select: { id: true },
    });
    if (!found) return slug;
    slug = `${base}-${n}`;
  }
  return `${base}-${Date.now()}`;
}

// Prisma value helper for callers that want the transaction type.
export type _SnippetTx = Prisma.TransactionClient;
