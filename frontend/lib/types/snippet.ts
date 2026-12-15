/**
 * Snippet types used by the frontend. Mirrors the Prisma Snippet / SnippetFile
 * / Collection models but keeps dates as `Date` and strips Prisma-internal fields.
 */

export type SnippetVisibility = "private" | "library" | "public";

export type SnippetAuthor = {
  id: string;
  name: string;
  email: string;
  avatarUrl: string | null;
};

export type SnippetFile = {
  id: string;
  name: string;
  language: string;
  content: string;
  order: number;
};

export type SnippetTagChip = {
  name: string;
  slug: string;
};

export type SnippetCollectionRef = {
  id: string;
  slug: string;
  name: string;
  color: string | null;
};

export type SnippetListItem = {
  id: string;
  slug: string;
  title: string;
  description: string | null;
  visibility: SnippetVisibility;
  author: SnippetAuthor;
  collection: SnippetCollectionRef | null;
  tags: SnippetTagChip[];
  /** First file's language, used as the badge in the list. */
  primaryLanguage: string | null;
  fileCount: number;
  hasNotes: boolean;
  views: number;
  favorites: number;
  createdAt: Date;
  updatedAt: Date;
};

export type Snippet = SnippetListItem & {
  notes: string | null;
  files: SnippetFile[];
};

export type Collection = {
  id: string;
  slug: string;
  name: string;
  description: string | null;
  color: string | null;
  ownerId: string;
  createdAt: Date;
  updatedAt: Date;
  snippetCount: number;
};
