/**
 * Server-side snippet queries. Visibility filtering is done in SQL so a page
 * component never relies on the caller to filter out private rows.
 */

import { Prisma, SnippetVisibility as PrismaSnippetVisibility } from "@prisma/client";
import { prisma } from "@/lib/db";
import { can, type Role } from "@/lib/auth/policy";
import type {
  Collection,
  Snippet,
  SnippetListItem,
  SnippetVisibility,
} from "@/lib/types/snippet";

const snippetListSelect = {
  id: true,
  slug: true,
  title: true,
  description: true,
  visibility: true,
  notes: true,
  views: true,
  favorites: true,
  createdAt: true,
  updatedAt: true,
  author: { select: { id: true, name: true, email: true, avatarUrl: true } },
  collection: { select: { id: true, slug: true, name: true, color: true } },
  tags: { select: { tag: { select: { name: true, slug: true } } } },
  files: {
    orderBy: { order: "asc" as const },
    select: { id: true, name: true, language: true, content: true, order: true },
  },
} as const;

type SnippetRow = Prisma.SnippetGetPayload<{ select: typeof snippetListSelect }>;

function toListItem(row: SnippetRow): SnippetListItem {
  return {
    id: row.id,
    slug: row.slug,
    title: row.title,
    description: row.description,
    visibility: row.visibility as SnippetVisibility,
    author: {
      id: row.author.id,
      name: row.author.name,
      email: row.author.email,
      avatarUrl: row.author.avatarUrl,
    },
    collection: row.collection
      ? {
          id: row.collection.id,
          slug: row.collection.slug,
          name: row.collection.name,
          color: row.collection.color,
        }
      : null,
    tags: row.tags.map(({ tag }) => ({ name: tag.name, slug: tag.slug })),
    primaryLanguage: row.files[0]?.language ?? null,
    fileCount: row.files.length,
    hasNotes: Boolean(row.notes?.trim()),
    views: row.views,
    favorites: row.favorites,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

function toSnippet(row: SnippetRow): Snippet {
  return {
    ...toListItem(row),
    notes: row.notes,
    files: row.files,
  };
}

/** The Prisma `where` that encodes "this role + user may see these rows". */
function visibilityFilter(role: Role | null, userId: string | null): Prisma.SnippetWhereInput {
  if (role && can(role, "admin.manage")) return {};
  if (role && userId) {
    return {
      OR: [
        { visibility: PrismaSnippetVisibility.public },
        { visibility: PrismaSnippetVisibility.library },
        { authorId: userId },
      ],
    };
  }
  return { visibility: PrismaSnippetVisibility.public };
}

export type SnippetFacets = {
  q?: string;
  language?: string;
  tag?: string;
  collection?: string;
  visibility?: SnippetVisibility;
  mine?: boolean;
};

export async function listSnippets(
  role: Role | null,
  userId: string | null,
  facets: SnippetFacets = {},
): Promise<SnippetListItem[]> {
  const where: Prisma.SnippetWhereInput = {
    AND: [visibilityFilter(role, userId)],
  };
  const and = where.AND as Prisma.SnippetWhereInput[];

  if (facets.mine && userId) and.push({ authorId: userId });
  if (facets.visibility) and.push({ visibility: facets.visibility });
  if (facets.tag) and.push({ tags: { some: { tag: { slug: facets.tag } } } });
  if (facets.collection) and.push({ collection: { slug: facets.collection } });
  if (facets.language) and.push({ files: { some: { language: facets.language } } });
  if (facets.q?.trim()) {
    const q = facets.q.trim();
    // Use FTS when ≥3 chars; fall back to ILIKE for short fragments.
    if (q.length >= 3) {
      const ids = await prisma.$queryRaw<{ id: string }[]>`
        SELECT id
        FROM "public"."Snippet"
        WHERE "searchVector" @@ websearch_to_tsquery('english', ${q})
        ORDER BY ts_rank("searchVector", websearch_to_tsquery('english', ${q})) DESC
        LIMIT 200
      `;
      if (ids.length === 0) return [];
      and.push({ id: { in: ids.map((r) => r.id) } });
    } else {
      and.push({
        OR: [
          { title: { contains: q, mode: "insensitive" } },
          { description: { contains: q, mode: "insensitive" } },
        ],
      });
    }
  }

  const rows = await prisma.snippet.findMany({
    where,
    orderBy: { updatedAt: "desc" },
    take: 200,
    select: snippetListSelect,
  });
  return rows.map(toListItem);
}

export async function getSnippet(
  slug: string,
  role: Role | null,
  userId: string | null,
): Promise<Snippet | null> {
  const row = await prisma.snippet.findUnique({
    where: { slug },
    select: snippetListSelect,
  });
  if (!row) return null;
  // Access check lives here: a page with the slug but the wrong visibility reads as 404.
  if (row.visibility === "public") return toSnippet(row);
  if (!role || !userId) return null;
  if (role && can(role, "admin.manage")) return toSnippet(row);
  if (row.visibility === "library") return toSnippet(row);
  if (row.author.id === userId) return toSnippet(row);
  return null;
}

export async function listLanguagesInUse(): Promise<string[]> {
  const rows = await prisma.snippetFile.findMany({
    select: { language: true },
    distinct: ["language"],
    orderBy: { language: "asc" },
  });
  return rows.map((r) => r.language).filter((l) => l && l !== "text");
}

export async function getSnippetNavCount(
  role: Role | null,
  userId: string | null,
): Promise<number> {
  return prisma.snippet.count({ where: visibilityFilter(role, userId) });
}

export async function listCollectionsForUser(userId: string): Promise<Collection[]> {
  const rows = await prisma.collection.findMany({
    where: { ownerId: userId },
    orderBy: { updatedAt: "desc" },
    include: { _count: { select: { snippets: true } } },
  });
  return rows.map((r) => ({
    id: r.id,
    slug: r.slug,
    name: r.name,
    description: r.description,
    color: r.color,
    ownerId: r.ownerId,
    createdAt: r.createdAt,
    updatedAt: r.updatedAt,
    snippetCount: r._count.snippets,
  }));
}

export async function getCollectionForUser(
  slug: string,
  userId: string,
): Promise<Collection | null> {
  const row = await prisma.collection.findUnique({
    where: { slug },
    include: { _count: { select: { snippets: true } } },
  });
  if (!row) return null;
  if (row.ownerId !== userId) return null;
  return {
    id: row.id,
    slug: row.slug,
    name: row.name,
    description: row.description,
    color: row.color,
    ownerId: row.ownerId,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
    snippetCount: row._count.snippets,
  };
}
