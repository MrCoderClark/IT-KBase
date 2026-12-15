/**
 * Snippet access rules. Simpler than articles: no publish workflow, no per-page
 * gates. Visibility is a single three-way enum.
 *
 * - private: only the author (and admins) see it
 * - library: any signed-in user sees it
 * - public:  anyone (anonymous included) sees it — only reviewer/admin may set this
 */

import { can, type Role } from "@/lib/auth/policy";
import type { SnippetVisibility } from "@/lib/types/snippet";

export function canCreateSnippet(role: Role): boolean {
  return can(role, "article.create");
}

export function canMakeSnippetPublic(role: Role): boolean {
  return can(role, "article.makePublic");
}

export function canReadSnippet(
  role: Role | null,
  userId: string | null,
  snippet: { authorId: string; visibility: SnippetVisibility },
): boolean {
  if (snippet.visibility === "public") return true;
  if (!role || !userId) return false;
  if (snippet.visibility === "library") return true;
  // private
  if (snippet.authorId === userId) return true;
  return can(role, "admin.manage");
}

export function canEditSnippet(
  role: Role,
  userId: string,
  snippet: { authorId: string },
): boolean {
  if (snippet.authorId === userId && can(role, "article.editOwn")) return true;
  return can(role, "article.editAny");
}

export function canDeleteSnippet(
  role: Role,
  userId: string,
  snippet: { authorId: string },
): boolean {
  if (snippet.authorId === userId && can(role, "article.editOwn")) return true;
  return can(role, "article.delete");
}
