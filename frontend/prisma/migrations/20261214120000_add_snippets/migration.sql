-- Snippets feature: code snippets + notes, lighter than articles.
-- Mirrors the article FTS trigger pattern from 20261019200000_article_search.

CREATE TYPE "public"."SnippetVisibility" AS ENUM ('private', 'library', 'public');

CREATE TABLE "public"."Collection" (
    "id" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "color" TEXT,
    "ownerId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "Collection_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "Collection_slug_key" ON "public"."Collection"("slug");
CREATE INDEX "Collection_ownerId_updatedAt_idx" ON "public"."Collection"("ownerId", "updatedAt");

ALTER TABLE "public"."Collection"
    ADD CONSTRAINT "Collection_ownerId_fkey"
    FOREIGN KEY ("ownerId") REFERENCES "public"."User"("id")
    ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "public"."Snippet" (
    "id" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "description" TEXT,
    "notes" TEXT,
    "visibility" "public"."SnippetVisibility" NOT NULL DEFAULT 'private',
    "collectionId" TEXT,
    "authorId" TEXT NOT NULL,
    "views" INTEGER NOT NULL DEFAULT 0,
    "favorites" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "searchVector" tsvector,
    CONSTRAINT "Snippet_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "Snippet_slug_key" ON "public"."Snippet"("slug");
CREATE INDEX "Snippet_authorId_updatedAt_idx" ON "public"."Snippet"("authorId", "updatedAt");
CREATE INDEX "Snippet_collectionId_updatedAt_idx" ON "public"."Snippet"("collectionId", "updatedAt");
CREATE INDEX "Snippet_visibility_updatedAt_idx" ON "public"."Snippet"("visibility", "updatedAt");

ALTER TABLE "public"."Snippet"
    ADD CONSTRAINT "Snippet_collectionId_fkey"
    FOREIGN KEY ("collectionId") REFERENCES "public"."Collection"("id")
    ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "public"."Snippet"
    ADD CONSTRAINT "Snippet_authorId_fkey"
    FOREIGN KEY ("authorId") REFERENCES "public"."User"("id")
    ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TABLE "public"."SnippetFile" (
    "id" TEXT NOT NULL,
    "snippetId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "language" TEXT NOT NULL DEFAULT 'text',
    "content" TEXT NOT NULL,
    "order" INTEGER NOT NULL DEFAULT 0,
    CONSTRAINT "SnippetFile_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "SnippetFile_snippetId_order_idx" ON "public"."SnippetFile"("snippetId", "order");

ALTER TABLE "public"."SnippetFile"
    ADD CONSTRAINT "SnippetFile_snippetId_fkey"
    FOREIGN KEY ("snippetId") REFERENCES "public"."Snippet"("id")
    ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "public"."SnippetTag" (
    "snippetId" TEXT NOT NULL,
    "tagId" TEXT NOT NULL,
    CONSTRAINT "SnippetTag_pkey" PRIMARY KEY ("snippetId", "tagId")
);

CREATE INDEX "SnippetTag_tagId_idx" ON "public"."SnippetTag"("tagId");

ALTER TABLE "public"."SnippetTag"
    ADD CONSTRAINT "SnippetTag_snippetId_fkey"
    FOREIGN KEY ("snippetId") REFERENCES "public"."Snippet"("id")
    ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "public"."SnippetTag"
    ADD CONSTRAINT "SnippetTag_tagId_fkey"
    FOREIGN KEY ("tagId") REFERENCES "public"."Tag"("id")
    ON DELETE CASCADE ON UPDATE CASCADE;

-- Full-text search vector. Title (A) > description + tags (B) > notes + file names (C) > file contents (D).
CREATE OR REPLACE FUNCTION public.snippet_search_vector(
  snippet_id text,
  title text,
  description text,
  notes text
)
RETURNS tsvector
LANGUAGE sql
STABLE
AS $$
  SELECT
    setweight(to_tsvector('english', coalesce(title, '')), 'A') ||
    setweight(to_tsvector('english', coalesce(description, '')), 'B') ||
    setweight(to_tsvector('english', coalesce((
      SELECT string_agg(t.name, ' ')
      FROM "public"."SnippetTag" st
      JOIN "public"."Tag" t ON t.id = st."tagId"
      WHERE st."snippetId" = snippet_id
    ), '')), 'B') ||
    setweight(to_tsvector('english', coalesce(notes, '')), 'C') ||
    setweight(to_tsvector('english', coalesce((
      SELECT string_agg(f.name, ' ')
      FROM "public"."SnippetFile" f
      WHERE f."snippetId" = snippet_id
    ), '')), 'C') ||
    setweight(to_tsvector('english', coalesce((
      SELECT string_agg(f.content, ' ')
      FROM "public"."SnippetFile" f
      WHERE f."snippetId" = snippet_id
    ), '')), 'D');
$$;

CREATE OR REPLACE FUNCTION public.snippet_search_before()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  NEW."searchVector" := public.snippet_search_vector(NEW.id, NEW.title, NEW.description, NEW.notes);
  RETURN NEW;
END;
$$;

CREATE TRIGGER "Snippet_search_before"
BEFORE INSERT OR UPDATE ON "public"."Snippet"
FOR EACH ROW
EXECUTE FUNCTION public.snippet_search_before();

CREATE OR REPLACE FUNCTION public.refresh_snippet_search_row()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  target text;
BEGIN
  IF TG_TABLE_NAME = 'SnippetFile' THEN
    target := COALESCE(NEW."snippetId", OLD."snippetId");
  ELSIF TG_TABLE_NAME = 'SnippetTag' THEN
    target := COALESCE(NEW."snippetId", OLD."snippetId");
  ELSIF TG_TABLE_NAME = 'Tag' THEN
    UPDATE "public"."Snippet" s
    SET "searchVector" = public.snippet_search_vector(s.id, s.title, s.description, s.notes)
    FROM "public"."SnippetTag" st
    WHERE st."tagId" = NEW.id AND st."snippetId" = s.id;
    RETURN NULL;
  END IF;

  IF target IS NOT NULL THEN
    UPDATE "public"."Snippet" s
    SET "searchVector" = public.snippet_search_vector(s.id, s.title, s.description, s.notes)
    WHERE s.id = target;
  END IF;
  RETURN NULL;
END;
$$;

CREATE TRIGGER "SnippetFile_search_refresh"
AFTER INSERT OR UPDATE OR DELETE ON "public"."SnippetFile"
FOR EACH ROW
EXECUTE FUNCTION public.refresh_snippet_search_row();

CREATE TRIGGER "SnippetTag_search_refresh"
AFTER INSERT OR UPDATE OR DELETE ON "public"."SnippetTag"
FOR EACH ROW
EXECUTE FUNCTION public.refresh_snippet_search_row();

CREATE TRIGGER "Tag_snippet_search_refresh"
AFTER UPDATE OF name ON "public"."Tag"
FOR EACH ROW
EXECUTE FUNCTION public.refresh_snippet_search_row();

CREATE INDEX "Snippet_searchVector_idx" ON "public"."Snippet" USING GIN ("searchVector");
