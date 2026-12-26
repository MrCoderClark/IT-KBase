import Link from "next/link";
import { Pencil } from "lucide-react";
import type { Article } from "@/lib/types/article";
import type { GuideStep, TroubleItem } from "@/lib/assistant/troubleshooting";
import { AskArticlePanel } from "@/components/assistant/ask-article-panel";
import { ArticleMoreMenu } from "@/components/kb/article-more-menu";
import { ShareLinkButton } from "@/components/kb/share-link-button";
import { StatusChip } from "@/components/kb/status-chip";
import { TopicCover } from "@/components/kb/topic-art";
import { UserAvatar } from "@/components/kb/user-avatar";
import { topicFor } from "@/lib/kb/topic";

/**
 * Article title block on a topic cover: category, h1, summary, metadata row,
 * and action buttons. Layout from Docs/mocks/techbase-v2-article.png.
 */
export function ArticleHeader({
  article,
  canEdit = false,
  canCreateChild = false,
  canDelete = false,
  canDraft = false,
  showActions = true,
}: {
  article: Article;
  canEdit?: boolean;
  canCreateChild?: boolean;
  canDelete?: boolean;
  /** Can create an article — enables the panel's "Draft this article" gap CTA. */
  canDraft?: boolean;
  /** Hide Edit / Share / overflow — used by the editor reader preview. */
  showActions?: boolean;
}) {
  const formattedDate = new Date(article.updatedAt).toLocaleDateString(
    "en-US",
    { month: "short", day: "numeric", year: "numeric" },
  );

  // Guided-troubleshooting source (A6): the steps section and troubleshooting callouts.
  const steps: GuideStep[] = [];
  for (const block of article.sections.find((s) => s.kind === "steps")?.blocks ?? []) {
    if (block.kind === "step") {
      steps.push({ stepNumber: block.stepNumber, title: block.title, content: block.content });
    }
  }
  const troubleshooting: TroubleItem[] = [];
  for (const block of article.sections.find((s) => s.kind === "troubleshooting")?.blocks ?? []) {
    if (block.kind === "callout") {
      troubleshooting.push({
        id: block.id,
        variant: block.variant,
        title: block.title,
        content: block.content,
      });
    }
  }

  return (
    <TopicCover topic={topicFor(article.category, article.title)} className="flex min-h-[264px] flex-col p-6 md:p-8">
      <div className="flex flex-wrap items-start justify-between gap-4">
        {article.category ? (
          <Link
            href={`/categories/${article.category.slug}`}
            className="min-h-6 text-[14px] leading-6 font-medium hover:underline"
          >
            {article.category.name}
          </Link>
        ) : (
          <span />
        )}
        {showActions ? (
          <div className="flex flex-wrap items-center gap-2 print:hidden">
            <AskArticlePanel
              articleId={article.id}
              articleTitle={article.title}
              canDraft={canDraft}
              steps={steps}
              troubleshooting={troubleshooting}
            />
            <ShareLinkButton />
            {canEdit ? (
              <Link
                href={`/kb/${article.slug}/edit`}
                className="inline-flex h-9 items-center gap-2 rounded-sm border border-border-strong bg-surface px-3.5 text-[14px] font-semibold text-fg transition-colors hover:bg-surface-muted"
              >
                <Pencil size={14} aria-hidden />
                Edit
              </Link>
            ) : null}
            <ArticleMoreMenu
              articleId={article.id}
              title={article.title}
              canCreateChild={canCreateChild}
              canPrint
              canDelete={canDelete}
            />
          </div>
        ) : null}
      </div>

      <div className="mt-auto pt-10 md:max-w-[min(560px,50%)]">
        <h1 className="text-[36px] leading-[42px] font-bold tracking-tight text-balance">{article.title}</h1>
        {article.summary ? <p className="mt-3 text-[15px] leading-6">{article.summary}</p> : null}
        <div className="mt-4 flex flex-wrap items-center gap-x-4 gap-y-2 text-[13px] leading-5">
          <span className="flex items-center gap-2">
            <UserAvatar name={article.author.name} src={article.author.avatarUrl} size={24} />
            {article.author.name}
          </span>
          <span>Updated {formattedDate}</span>
          <span>{article.readingTimeMinutes} min read</span>
          {steps.length > 0 ? <span>{steps.length === 1 ? "1 step" : `${steps.length} steps`}</span> : null}
          {article.status === "published" ? null : <StatusChip status={article.status} className="bg-surface text-fg" />}
        </div>
      </div>
    </TopicCover>
  );
}
