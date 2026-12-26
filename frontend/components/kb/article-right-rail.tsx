import Link from "next/link";
import { ArticleFeedback } from "@/components/kb/article-feedback";
import { PageAccessControl } from "@/components/kb/page-access-control";
import { ViewTrendCard } from "@/components/kb/view-trend-card";
import type { TrendPoint } from "@/lib/kb/view-trend";
import type { EffectivePageAccess } from "@/lib/kb/page-access";
import type { AccessRoleFloor, Article, ArticleAccessMode } from "@/lib/types/article";
import { TagChip } from "@/components/kb/tag-chip";
import { CategoryChip } from "@/components/kb/category-chip";
import { ArticleToc } from "@/components/kb/article-toc";
import { TopicArt } from "@/components/kb/topic-art";
import { topicFor } from "@/lib/kb/topic";

export type PageAccessProps = {
  canManage: boolean;
  mode: ArticleAccessMode;
  roleFloor: AccessRoleFloor | null;
  effective: EffectivePageAccess;
};

/**
 * Right-rail meta column (320px, stacks under the article on small screens).
 *
 * On this page, Details, view trend, Related, Was this helpful?
 */
export function ArticleRightRail({
  article,
  related,
  historyHref,
  feedbackNotice = null,
  trend = null,
  pageAccess = null,
}: {
  article: Article;
  related: { title: string; slug: string }[];
  historyHref?: string;
  feedbackNotice?: string | null;
  trend?: TrendPoint[] | null;
  pageAccess?: PageAccessProps | null;
}) {
  return (
    <aside className="flex w-full shrink-0 flex-col gap-6 wide:w-[300px] print:hidden">
      <ArticleToc sections={article.sections} className="static hidden w-full wide:block" />
      <ArticleDetailsCard article={article} historyHref={historyHref} pageAccess={pageAccess} />
      {trend ? (
        <ViewTrendCard points={trend} helpful={article.helpful} notHelpful={article.notHelpful} />
      ) : null}
      <RelatedArticlesCard article={article} related={related} />
      <ArticleFeedback
        articleId={article.id}
        slug={article.slug}
        helpful={article.helpful}
        notHelpful={article.notHelpful}
        notice={feedbackNotice}
      />
    </aside>
  );
}

/* ──────────────────────────────────────────────────────────────────────── */

function ArticleDetailsCard({
  article,
  historyHref,
  pageAccess = null,
}: {
  article: Article;
  historyHref?: string;
  pageAccess?: PageAccessProps | null;
}) {
  const updatedDate = new Date(article.updatedAt).toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });

  const initials = article.author.name
    .split(" ")
    .map((n) => n[0])
    .join("")
    .toUpperCase()
    .slice(0, 2);

  return (
    <div className="rounded-xl border border-border bg-surface p-5 shadow-sm">
      <h2 className="text-[16px] leading-6 font-semibold text-fg">Details</h2>

      <dl className="mt-4 flex flex-col gap-3.5 text-[13px] leading-5">
        <DetailRow label="Article ID">
          <span className="font-mono text-[12px] tabular-nums break-all text-fg">{article.id}</span>
        </DetailRow>

        <DetailRow label="Category">
          {article.category ? (
            <CategoryChip
              name={article.category.name}
              slug={article.category.slug}
              color={article.category.color}
            />
          ) : (
            <span className="text-fg-subtle">None</span>
          )}
        </DetailRow>

        <DetailRow label="Tags">
          <div className="flex flex-wrap justify-end gap-1.5">
            {article.tags.length === 0 ? <span className="text-fg-subtle">None</span> : null}
            {article.tags.map((tag) => (
              <TagChip key={tag.slug} name={tag.name} slug={tag.slug} />
            ))}
          </div>
        </DetailRow>

        <DetailRow label="Last Updated">
          <span className="text-fg">{updatedDate}</span>
        </DetailRow>

        <DetailRow label="Created By">
          <span className="flex items-center gap-1.5">
            <span className="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-accent text-[9px] font-semibold text-white">
              {initials}
            </span>
            <span className="text-fg">{article.author.name}</span>
          </span>
        </DetailRow>

        <DetailRow label="Views">
          <span className="tabular-nums text-fg">{article.views.toLocaleString("en-US")}</span>
        </DetailRow>

        <DetailRow label="Version">
          {historyHref ? (
            <Link href={historyHref} className="tabular-nums font-semibold text-accent hover:underline">
              {article.version}
            </Link>
          ) : (
            <span className="tabular-nums text-fg">{article.version}</span>
          )}
        </DetailRow>
      </dl>

      {pageAccess ? (
        <div className="mt-3.5 border-t border-border/60 pt-3.5">
          <PageAccessControl
            articleId={article.id}
            mode={pageAccess.mode}
            roleFloor={pageAccess.roleFloor}
            effective={pageAccess.effective}
            canManage={pageAccess.canManage}
          />
        </div>
      ) : null}
    </div>
  );
}

function DetailRow({
  label,
  children,
}: {
  label: string;
  children: React.ReactNode;
}) {
  return (
    <div className="flex items-start justify-between gap-4">
      <dt className="shrink-0 text-fg-subtle">{label}</dt>
      <dd className="text-right">{children}</dd>
    </div>
  );
}

/* ──────────────────────────────────────────────────────────────────────── */

function RelatedArticlesCard({
  article,
  related,
}: {
  article: Article;
  related: { title: string; slug: string }[];
}) {
  const viewAllHref = article.category
    ? `/categories/${article.category.slug}`
    : "/kb";

  return (
    <div className="rounded-xl border border-border bg-surface p-5 shadow-sm">
      <div className="flex items-center justify-between">
        <h2 className="text-[16px] leading-6 font-semibold text-fg">Related</h2>
        <Link
          href={viewAllHref}
          className="text-[13px] font-medium text-accent transition-colors hover:text-accent-hover hover:underline"
        >
          View all
        </Link>
      </div>

      {related.length === 0 ? (
        <p className="mt-3 text-[13px] leading-5 text-fg-subtle">
          No other published articles yet.
        </p>
      ) : (
        <ul className="mt-3 flex flex-col gap-0.5">
          {related.map((item) => (
            <li key={item.slug}>
              <Link
                href={`/kb/${item.slug}`}
                className="flex items-center gap-3 rounded-sm px-1 py-2 text-[13px] leading-5 font-medium text-fg transition-colors hover:bg-surface-muted"
              >
                <span className="h-9 w-12 shrink-0 overflow-hidden rounded-xs">
                  <TopicArt topic={topicFor(null, item.title)} />
                </span>
                <span>{item.title}</span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
