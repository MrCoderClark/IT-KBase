/**
 * Tag chip row under the video player, per the mock. Each chip is a link to
 * the category/tag listing — same shape the article header uses so the two
 * surfaces are visually in sync.
 */

import Link from "next/link";

export function VideoTagRow({
  category,
  tags,
}: {
  category: { name: string; slug: string } | null;
  tags: { name: string; slug: string }[];
}) {
  if (!category && tags.length === 0) return null;
  return (
    <div className="flex flex-wrap gap-1.5">
      {category ? (
        <Link
          href={`/categories/${category.slug}`}
          className="rounded-full border border-border bg-surface px-2.5 py-1 text-[12px] font-medium text-fg hover:bg-surface-muted"
        >
          {category.name}
        </Link>
      ) : null}
      {tags.map((tag) => (
        <Link
          key={tag.slug}
          href={`/tags/${tag.slug}`}
          className="rounded-full border border-border bg-surface px-2.5 py-1 text-[12px] font-medium text-fg-muted hover:text-fg"
        >
          {tag.name}
        </Link>
      ))}
    </div>
  );
}
