import Link from "next/link";
import { CalendarDays, Pencil, Share2, User2 } from "lucide-react";
import { CodeBlock } from "@/components/kb/code-block";
import { Breadcrumbs } from "@/components/kb/breadcrumbs";
import type { Snippet } from "@/lib/types/snippet";
import { LanguageBadge } from "./language-badge";
import { VisibilityChip } from "./visibility-chip";
import { CopyFileButton } from "./copy-file-button";
import { CopySnippetButton } from "./copy-snippet-button";
import { DeleteSnippetButton } from "./delete-snippet-button";

function formatDateTime(d: Date): string {
  return new Date(d).toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
  });
}

export function SnippetView({
  snippet,
  canEdit,
  canDelete,
}: {
  snippet: Snippet;
  canEdit: boolean;
  canDelete: boolean;
}) {
  return (
    <div className="mx-auto w-full max-w-[1024px] px-6 py-5">
      <Breadcrumbs
        segments={[
          { label: "Snippets", href: "/snippets" },
          { label: snippet.title },
        ]}
      />

      <div className="mt-3 flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="mb-2 flex flex-wrap items-center gap-2">
            {snippet.collection ? (
              <Link
                href={`/collections/${snippet.collection.slug}`}
                className="inline-flex h-[22px] items-center rounded-full border border-border px-2 text-[11px] font-medium text-fg-subtle hover:border-fg-subtle hover:text-fg"
                style={
                  snippet.collection.color
                    ? { borderColor: snippet.collection.color + "66" }
                    : undefined
                }
              >
                {snippet.collection.name}
              </Link>
            ) : null}
            <VisibilityChip visibility={snippet.visibility} />
          </div>
          <h1 className="text-[26px] leading-8 font-bold tracking-tight text-fg">
            {snippet.title}
          </h1>
          {snippet.description ? (
            <p className="mt-1 max-w-[70ch] text-[14px] leading-6 text-fg-subtle">
              {snippet.description}
            </p>
          ) : null}
          <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-[12px] text-fg-subtle">
            <span className="inline-flex items-center gap-1">
              <User2 size={12} aria-hidden />
              {snippet.author.name}
            </span>
            <span aria-hidden>·</span>
            <span className="inline-flex items-center gap-1">
              <CalendarDays size={12} aria-hidden />
              Updated {formatDateTime(snippet.updatedAt)}
            </span>
            {snippet.tags.length > 0 ? (
              <>
                <span aria-hidden>·</span>
                <div className="flex flex-wrap items-center gap-1">
                  {snippet.tags.map((t) => (
                    <Link
                      key={t.slug}
                      href={`/snippets?tag=${t.slug}`}
                      className="inline-flex h-[20px] items-center rounded-full border border-border px-1.5 text-[11px] hover:border-fg-subtle hover:text-fg"
                    >
                      {t.name}
                    </Link>
                  ))}
                </div>
              </>
            ) : null}
          </div>
        </div>
        <div className="flex items-center gap-2">
          {canEdit ? (
            <Link
              href={`/snippets/${snippet.slug}/edit`}
              className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-surface px-3 py-1.5 text-[12.5px] font-semibold text-fg hover:bg-surface-muted"
            >
              <Pencil size={14} aria-hidden />
              Edit
            </Link>
          ) : null}
          <CopySnippetButton slug={snippet.slug} title={snippet.title} variant="button" />
          <ShareLinkButton slug={snippet.slug} />
          {canDelete ? <DeleteSnippetButton slug={snippet.slug} /> : null}
        </div>
      </div>

      <div className="mt-6 space-y-5">
        {snippet.files.map((file) => (
          <section
            key={file.id}
            className="overflow-hidden rounded-xl border border-border bg-surface"
          >
            <header className="flex items-center justify-between gap-3 border-b border-border/70 px-4 py-2.5">
              <div className="flex items-center gap-2 min-w-0">
                <LanguageBadge language={file.language} />
                <span className="truncate font-mono text-[12.5px] font-medium text-fg">
                  {file.name}
                </span>
              </div>
              <div className="flex shrink-0 items-center gap-2">
                <span className="text-[11px] tabular-nums text-fg-subtle">
                  {file.content.split("\n").length} lines
                </span>
                <CopyFileButton text={file.content} label={file.name} />
              </div>
            </header>
            <CodeBlock
              code={file.content}
              language={file.language}
              className="rounded-none"
              showCopy={false}
            />
          </section>
        ))}

        {snippet.notes ? (
          <section className="rounded-xl border border-border bg-surface px-5 py-4">
            <h2 className="mb-2 text-[13px] font-semibold uppercase tracking-[0.06em] text-fg-subtle">
              Notes
            </h2>
            <div className="whitespace-pre-wrap text-[14px] leading-6 text-fg">
              {snippet.notes}
            </div>
          </section>
        ) : null}
      </div>
    </div>
  );
}

function ShareLinkButton({ slug }: { slug: string }) {
  return (
    <a
      href={`/snippets/${slug}`}
      className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-surface px-3 py-1.5 text-[12.5px] font-semibold text-fg hover:bg-surface-muted"
    >
      <Share2 size={14} aria-hidden />
      Share
    </a>
  );
}
