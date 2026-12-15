"use server";

import { getSession } from "@/lib/auth/session";
import { getSnippet } from "@/lib/queries/snippets";

/**
 * Returns the plain-text payload for a snippet's "copy" affordance.
 * Visibility is enforced in getSnippet — a user who can't see the row gets null.
 *
 * Shape:
 *   • single file, no notes            → the file's content, verbatim
 *   • one or more files, maybe notes   → "# filename\n<content>\n\n# Notes\n<notes>"
 *   • notes only                       → the notes, verbatim
 */
export async function getSnippetCopyText(slug: string): Promise<string | null> {
  const session = await getSession();
  const snippet = await getSnippet(
    slug,
    session?.role ?? null,
    session?.userId ?? null,
  );
  if (!snippet) return null;

  const files = snippet.files.filter((f) => f.content.trim().length > 0);
  const notes = snippet.notes?.trim() ?? "";

  if (files.length === 0) return notes || null;

  if (files.length === 1 && !notes) return files[0].content;

  const parts = files.map((f) => `# ${f.name}\n${f.content}`);
  if (notes) parts.push(`# Notes\n${notes}`);
  return parts.join("\n\n");
}
