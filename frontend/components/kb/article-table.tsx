"use client";

import { useEffect, useMemo, useOptimistic, useState, useSyncExternalStore, useTransition } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { ChevronDown, Play, Search } from "lucide-react";
import { ArticleMoreMenu } from "@/components/kb/article-more-menu";
import DensityToggle, { type Density } from "@/components/kb/density-toggle";
import { SearchSnippet } from "@/components/kb/search-snippet";
import { TopicArt } from "@/components/kb/topic-art";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { can, canEditArticle, listableStatuses, type Role } from "@/lib/auth/policy";
import {
  type ArticleFacetFilters,
  type UpdatedWithin,
  articleFacetsQuery,
  articleFacetsToSearchParams,
  EMPTY_ARTICLE_FACETS,
  hasArticleFacets,
} from "@/lib/kb/article-filters";
import {
  ARTICLE_SORTS,
  type ArticleSort,
  UNCATEGORIZED,
  countByStatus,
  filterByTopicAndDate,
  matchesText,
  sortArticles,
  topicTiles,
} from "@/lib/kb/article-list";
import { formatDuration } from "@/lib/kb/home";
import { topicFor } from "@/lib/kb/topic";
import type { SearchHit } from "@/lib/queries/search";
import type { Article, ArticleStatus } from "@/lib/types/article";
import { cn } from "@/lib/utils";

const PERIODS: { value: UpdatedWithin | "any"; label: string }[] = [
  { value: "any", label: "Any time" },
  { value: "7d", label: "Last 7 days" },
  { value: "30d", label: "Last 30 days" },
  { value: "90d", label: "Last 90 days" },
];

const STATUS: Record<ArticleStatus, { tab: string; label: string; text: string; dot: string }> = {
  published: { tab: "Published", label: "Published", text: "text-success-fg", dot: "border-success bg-success" },
  in_review: { tab: "In review", label: "In review", text: "text-warning-fg", dot: "border-warning bg-warning" },
  draft: { tab: "Drafts", label: "Draft", text: "text-fg-muted", dot: "border-fg-subtle" },
  archived: { tab: "Archived", label: "Archived", text: "text-fg-muted", dot: "border-fg-subtle bg-fg-subtle" },
};

const DENSITY_KEY = "tb-list-density";
const DENSITY_EVENT = "tb-list-density";

function subscribeDensity(onChange: () => void) {
  window.addEventListener(DENSITY_EVENT, onChange);
  window.addEventListener("storage", onChange);
  return () => {
    window.removeEventListener(DENSITY_EVENT, onChange);
    window.removeEventListener("storage", onChange);
  };
}

function readDensity(): Density {
  try {
    return localStorage.getItem(DENSITY_KEY) === "compact" ? "compact" : "comfortable";
  } catch {
    return "comfortable";
  }
}

function saveDensity(density: Density) {
  try {
    localStorage.setItem(DENSITY_KEY, density);
  } catch {
    return;
  }
  window.dispatchEvent(new Event(DENSITY_EVENT));
}

interface ArticleTableProps {
  articles: Article[];
  emptyTitle?: string;
  emptyHint?: string;
  actor?: { role: Role; userId: string } | null;
  /** Initial facets (URL on `/kb`). */
  facets?: ArticleFacetFilters;
  /** Rewrite the current path query when a facet changes. */
  syncFacetsToUrl?: boolean;
}

/** Article list: topic tiles, status tabs, search, and one row per article. */
export default function ArticleTable({
  articles,
  emptyTitle = "No articles yet",
  emptyHint = "Create an article and it will show up here.",
  actor = null,
  facets: facetsProp = EMPTY_ARTICLE_FACETS,
  syncFacetsToUrl = false,
}: ArticleTableProps) {
  const router = useRouter();
  const pathname = usePathname();
  const [, startTransition] = useTransition();
  const [now] = useState(() => new Date());
  const [sort, setSort] = useState<ArticleSort>("newest");
  const density = useSyncExternalStore(subscribeDensity, readDensity, () => "comfortable" as const);
  const [search, setSearch] = useState("");
  const [result, setResult] = useState<{ query: string; hits: SearchHit[] } | null>(null);
  const [localFacets, setLocalFacets] = useState(facetsProp);
  const [urlFacets, setUrlFacets] = useOptimistic(facetsProp);
  const facets = syncFacetsToUrl ? urlFacets : localFacets;

  function setFacets(next: ArticleFacetFilters) {
    if (!syncFacetsToUrl) {
      setLocalFacets(next);
      return;
    }
    const query = articleFacetsToSearchParams(next).toString();
    startTransition(() => {
      setUrlFacets(next);
      router.replace(query ? `${pathname}?${query}` : pathname, { scroll: false });
    });
  }

  const trimmed = search.trim();
  // Status is filtered here, so its tabs keep their counts while searching.
  const searchFacets = articleFacetsQuery({
    ...facets,
    status: null,
    category: facets.category === UNCATEGORIZED ? null : facets.category,
  });
  useEffect(() => {
    if (trimmed.length < 2) return;
    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      fetch(`/api/search?q=${encodeURIComponent(trimmed)}&limit=20${searchFacets}`, { signal: controller.signal })
        .then((response) => (response.ok ? response.json() : { hits: [] }))
        .catch(() => ({ hits: [] }))
        .then((body: { hits?: SearchHit[] }) => {
          if (!controller.signal.aborted) setResult({ query: trimmed, hits: body.hits ?? [] });
        });
    }, 200);
    return () => {
      controller.abort();
      window.clearTimeout(timer);
    };
  }, [trimmed, searchFacets]);
  const hits = result?.query === trimmed ? result.hits : null;

  const tiles = useMemo(() => topicTiles(articles), [articles]);
  const matched = useMemo(() => {
    const base = filterByTopicAndDate(articles, facets, now);
    // Full-text hits first in rank order, then plain title, tag, and summary matches.
    const ranked = (hits ?? []).flatMap((hit) => base.find((article) => article.slug === hit.slug) ?? []);
    const seen = new Set(ranked);
    return [...ranked, ...base.filter((article) => !seen.has(article) && matchesText(article, trimmed))];
  }, [articles, facets, hits, now, trimmed]);

  const counts = countByStatus(matched);
  const inTab = facets.status ? matched.filter((article) => article.status === facets.status) : matched;
  const rows = hits?.length && sort === "newest" ? inTab : sortArticles(inTab, sort);
  const snippets = new Map((hits ?? []).map((hit) => [hit.slug, hit.snippet]));
  const statuses = listableStatuses(actor?.role ?? "reader").filter(
    (status) => status !== "archived" || counts.archived > 0 || facets.status === "archived",
  );
  // A list that only ever holds one status (My Drafts) needs no tabs.
  const showTabs = Boolean(facets.status) || new Set(articles.map((article) => article.status)).size > 1;
  const filtering = Boolean(trimmed) || hasArticleFacets(facets);

  if (articles.length === 0) {
    return (
      <div className="border-t border-border py-16 text-center">
        <p className="text-[16px] leading-6 font-semibold text-fg">{emptyTitle}</p>
        <p className="mt-1 text-[14px] text-fg-muted">{emptyHint}</p>
      </div>
    );
  }

  return (
    <div>
      {tiles.length > 1 ? (
        <div role="group" aria-label="Topic" className="-mx-1 mb-6 flex gap-3 overflow-x-auto p-1">
          <TopicButton
            active={!facets.category}
            name="All"
            count={articles.length}
            onClick={() => setFacets({ ...facets, category: null })}
          />
          {tiles.map((tile) => (
            <TopicButton
              key={tile.slug}
              active={facets.category === tile.slug}
              name={tile.name}
              count={tile.count}
              art={<TopicArt topic={topicFor(tile.category)} />}
              onClick={() => setFacets({ ...facets, category: facets.category === tile.slug ? null : tile.slug })}
            />
          ))}
        </div>
      ) : null}

      <div className="mb-3 flex flex-wrap items-center gap-2">
        <div className="relative w-full sm:w-72">
          <Search size={16} className="absolute top-1/2 left-3 -translate-y-1/2 text-fg-subtle" aria-hidden />
          <input
            type="search"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            aria-label="Filter this list"
            placeholder="Filter this list"
            className="h-9 w-full rounded-sm border border-border-strong bg-surface pr-3 pl-9 text-[14px] text-fg placeholder:text-fg-subtle"
          />
        </div>
        <Picker
          label="Updated"
          value={facets.updated ?? "any"}
          options={PERIODS}
          onChange={(value) =>
            setFacets({ ...facets, updated: value === "any" ? null : (value as UpdatedWithin) })
          }
        />
        <Picker label="Sort" value={sort} options={ARTICLE_SORTS} onChange={(value) => setSort(value as ArticleSort)} />
        <DensityToggle value={density} onChange={saveDensity} />

        {showTabs ? (
          <div role="group" aria-label="Status" className="flex flex-wrap gap-5 sm:ml-auto">
            <StatusTab
              active={!facets.status}
              label="All"
              count={matched.length}
              onClick={() => setFacets({ ...facets, status: null })}
            />
            {statuses.map((status) => (
              <StatusTab
                key={status}
                active={facets.status === status}
                label={STATUS[status].tab}
                count={counts[status]}
                onClick={() => setFacets({ ...facets, status })}
              />
            ))}
          </div>
        ) : null}
      </div>

      <p className="sr-only" aria-live="polite">
        {rows.length === 1 ? "1 article" : `${rows.length} articles`}
      </p>

      {rows.length === 0 ? (
        <div className="border-t border-border py-16 text-center">
          <p className="text-[16px] leading-6 font-semibold text-fg">No articles match these filters</p>
          {filtering ? (
            <button
              type="button"
              onClick={() => {
                setSearch("");
                setFacets(EMPTY_ARTICLE_FACETS);
              }}
              className="mt-1 min-h-6 text-[14px] font-medium text-accent hover:underline"
            >
              Clear filters
            </button>
          ) : null}
        </div>
      ) : (
        <ul>
          {rows.map((article) => (
            <ArticleRow
              key={article.id}
              article={article}
              actor={actor}
              compact={density === "compact"}
              snippet={snippets.get(article.slug)}
            />
          ))}
        </ul>
      )}
    </div>
  );
}

function ArticleRow({
  article,
  actor,
  compact,
  snippet,
}: {
  article: Article;
  actor: ArticleTableProps["actor"];
  compact: boolean;
  snippet?: string;
}) {
  const video = article.kind === "video";
  const status = STATUS[article.status];
  const editHref =
    actor &&
    article.author.id &&
    canEditArticle(actor.role, actor.userId, { authorId: article.author.id, status: article.status })
      ? `/kb/${article.slug}/edit`
      : undefined;
  const canDelete = Boolean(actor && can(actor.role, "article.delete"));

  return (
    <li
      className={cn(
        "grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-5 border-t border-border px-2 transition-colors hover:bg-surface lg:grid-cols-[minmax(0,1fr)_170px_100px_80px_36px]",
        compact ? "py-1" : "py-3",
      )}
    >
      <div className="flex min-w-0 items-center gap-4">
        {compact ? null : (
          <span className="relative h-16 w-24 shrink-0 overflow-hidden rounded-sm">
            <TopicArt topic={topicFor(article.category, article.title, video ? "video" : "general")} />
            {video ? (
              <span className="absolute bottom-1.5 left-1.5 inline-flex items-center gap-1 rounded-xs bg-[#0B1220] px-1.5 py-0.5 text-[12px] leading-4 font-medium text-white tabular-nums">
                <Play size={10} aria-hidden />
                {article.durationSeconds ? formatDuration(article.durationSeconds) : "Video"}
              </span>
            ) : null}
          </span>
        )}
        <div className="min-w-0">
          <Link
            href={`/kb/${article.slug}`}
            className={cn(
              "block truncate font-semibold text-fg hover:text-accent",
              compact ? "text-[14px] leading-6" : "text-[16px] leading-6",
            )}
          >
            {article.title}
          </Link>
          {snippet ? (
            <SearchSnippet snippet={snippet} />
          ) : compact ? null : (
            <p className="truncate text-[14px] leading-5 text-fg-muted">
              {article.summary || (video ? "Video, no summary yet" : "No summary yet")}
            </p>
          )}
          {/* Narrow screens drop the columns, so the facts move here. */}
          <p className="truncate text-[13px] leading-5 text-fg-subtle lg:hidden">
            {status.label}, {article.category?.name ?? "no category"}, {shortDate(article.updatedAt)}
          </p>
        </div>
      </div>

      <div className="hidden min-w-0 text-[14px] leading-5 lg:block">
        {article.category ? (
          <Link href={`/categories/${article.category.slug}`} className="block truncate text-fg hover:underline">
            {article.category.name}
          </Link>
        ) : editHref ? (
          <Link href={editHref} className="block font-medium text-accent hover:underline">
            Add category
          </Link>
        ) : (
          <span className="block text-fg-muted">No category</span>
        )}
        {compact ? null : (
          <p className="truncate text-[13px] text-fg-subtle">
            {article.author.name}, {shortDate(article.updatedAt)}
          </p>
        )}
      </div>

      <span className={cn("hidden items-center gap-2 text-[14px] font-medium lg:inline-flex", status.text)}>
        <span aria-hidden className={cn("size-2 shrink-0 rounded-full border-2", status.dot)} />
        {status.label}
      </span>
      <span className="hidden text-[13px] text-fg-subtle tabular-nums lg:block">
        {article.views === 0 ? "No views" : article.views === 1 ? "1 view" : `${article.views.toLocaleString("en-US")} views`}
      </span>
      {editHref || canDelete ? (
        <ArticleMoreMenu
          articleId={article.id}
          title={article.title}
          label={`Actions for ${article.title}`}
          editHref={editHref}
          canDelete={canDelete}
          quiet
        />
      ) : (
        <span />
      )}
    </li>
  );
}

function TopicButton({
  active,
  name,
  count,
  art,
  onClick,
}: {
  active: boolean;
  name: string;
  count: number;
  art?: React.ReactNode;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      aria-pressed={active}
      onClick={onClick}
      className={cn(
        "flex h-16 shrink-0 items-center gap-3 rounded-md border pr-5 text-left transition-colors",
        art ? "pl-2" : "pl-5",
        active ? "border-accent bg-accent-soft" : "border-border bg-surface hover:border-border-strong",
      )}
    >
      {art ? <span className="h-12 w-16 overflow-hidden rounded-sm">{art}</span> : null}
      <span>
        <span className="block text-[14px] leading-5 font-semibold text-fg">{name}</span>
        <span className="block text-[13px] leading-5 text-fg-muted tabular-nums">
          {count === 1 ? "1 article" : `${count} articles`}
        </span>
      </span>
    </button>
  );
}

function StatusTab({
  active,
  label,
  count,
  onClick,
}: {
  active: boolean;
  label: string;
  count: number;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      aria-pressed={active}
      onClick={onClick}
      className={cn(
        "h-9 border-b-2 text-[14px] font-medium tabular-nums transition-colors",
        active ? "border-accent text-fg" : "border-transparent text-fg-muted hover:text-fg",
      )}
    >
      {label} {count}
    </button>
  );
}

function Picker({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: string;
  options: { value: string; label: string }[];
  onChange: (value: string) => void;
}) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger className="inline-flex h-9 items-center gap-2 rounded-sm border border-border-strong bg-surface px-3 text-[14px] font-medium text-fg transition-colors hover:bg-surface-muted">
        <span className="sr-only">{label}: </span>
        {options.find((option) => option.value === value)?.label}
        <ChevronDown size={14} className="text-fg-subtle" aria-hidden />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="min-w-[180px]">
        <DropdownMenuRadioGroup value={value} onValueChange={(next) => onChange(String(next))}>
          {options.map((option) => (
            <DropdownMenuRadioItem key={option.value} value={option.value} closeOnClick>
              {option.label}
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function shortDate(iso: string): string {
  return new Date(iso).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
}
