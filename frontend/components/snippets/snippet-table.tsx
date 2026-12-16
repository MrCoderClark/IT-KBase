"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useMemo, useState } from "react";
import { FileCode, FileText, Search } from "lucide-react";
import type { SnippetListItem } from "@/lib/types/snippet";
import { cn } from "@/lib/utils";
import { CopySnippetButton } from "./copy-snippet-button";
import { LanguageBadge } from "./language-badge";
import { VisibilityChip } from "./visibility-chip";

function formatDate(date: Date): string {
  return new Date(date).toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
  });
}

function pluralize(n: number, one: string, many: string): string {
  return `${n} ${n === 1 ? one : many}`;
}

export function SnippetTable({
  snippets,
  languages,
  tags,
  collections,
  facets,
  showAuthor = true,
}: {
  snippets: SnippetListItem[];
  languages: string[];
  tags: { name: string; slug: string }[];
  collections: { name: string; slug: string }[];
  facets: {
    q?: string;
    language?: string;
    tag?: string;
    collection?: string;
    visibility?: string;
    mine?: boolean;
  };
  showAuthor?: boolean;
}) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const [q, setQ] = useState(facets.q ?? "");

  const setParam = (key: string, value: string | null) => {
    const next = new URLSearchParams(searchParams?.toString() ?? "");
    if (value === null || value === "") next.delete(key);
    else next.set(key, value);
    router.push(`?${next.toString()}`);
  };

  const onSearchKey = (event: React.KeyboardEvent<HTMLInputElement>) => {
    if (event.key === "Enter") setParam("q", q.trim() || null);
  };

  const anyFilter = useMemo(
    () =>
      Boolean(
        facets.q ||
          facets.language ||
          facets.tag ||
          facets.collection ||
          facets.visibility ||
          facets.mine,
      ),
    [facets],
  );

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2 rounded-xl border border-border bg-surface px-3 py-2.5">
        <div className="relative flex-1 min-w-[220px]">
          <Search
            size={14}
            className="pointer-events-none absolute top-1/2 left-2.5 -translate-y-1/2 text-fg-subtle"
            aria-hidden
          />
          <input
            type="search"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            onKeyDown={onSearchKey}
            onBlur={() => setParam("q", q.trim() || null)}
            placeholder="Search title, description, code, notes…"
            aria-label="Search snippets"
            className="h-8 w-full rounded-sm border border-border bg-canvas pl-7 pr-2.5 text-[13px] text-fg placeholder:text-fg-subtle focus:border-accent focus:outline-none focus:ring-2 focus:ring-accent-ring/40"
          />
        </div>
        <FacetSelect
          label="Language"
          value={facets.language ?? ""}
          onChange={(v) => setParam("language", v || null)}
          options={[
            { value: "", label: "Any language" },
            ...languages.map((l) => ({ value: l, label: l })),
          ]}
        />
        <FacetSelect
          label="Tag"
          value={facets.tag ?? ""}
          onChange={(v) => setParam("tag", v || null)}
          options={[
            { value: "", label: "Any tag" },
            ...tags.map((t) => ({ value: t.slug, label: t.name })),
          ]}
        />
        {collections.length > 0 ? (
          <FacetSelect
            label="Collection"
            value={facets.collection ?? ""}
            onChange={(v) => setParam("collection", v || null)}
            options={[
              { value: "", label: "Any collection" },
              ...collections.map((c) => ({ value: c.slug, label: c.name })),
            ]}
          />
        ) : null}
        <FacetSelect
          label="Visibility"
          value={facets.visibility ?? ""}
          onChange={(v) => setParam("visibility", v || null)}
          options={[
            { value: "", label: "Any visibility" },
            { value: "private", label: "Private" },
            { value: "library", label: "Library" },
            { value: "public", label: "Public" },
          ]}
        />
        <label className="ml-auto flex items-center gap-1.5 text-[12px] text-fg-subtle select-none">
          <input
            type="checkbox"
            checked={Boolean(facets.mine)}
            onChange={(e) => setParam("mine", e.target.checked ? "1" : null)}
            className="h-3.5 w-3.5 accent-[color:var(--accent)]"
          />
          Only mine
        </label>
        {anyFilter ? (
          <button
            type="button"
            onClick={() => router.push("?")}
            className="rounded-sm px-2 py-1 text-[12px] font-medium text-fg-subtle hover:bg-surface-muted hover:text-fg"
          >
            Clear
          </button>
        ) : null}
      </div>

      {snippets.length === 0 ? (
        <EmptyState anyFilter={anyFilter} />
      ) : (
        <div className="overflow-hidden rounded-xl border border-border bg-surface">
          <table className="w-full table-fixed border-collapse text-left text-[13px]">
            <thead className="border-b border-border bg-canvas/50">
              <tr className="text-[11px] font-semibold uppercase tracking-[0.06em] text-fg-subtle">
                <th className="w-[36px] px-3 py-2.5" aria-label="Kind" />
                <th className="px-3 py-2.5">Title</th>
                <th className="w-[90px] px-3 py-2.5">Language</th>
                <th className="w-[160px] px-3 py-2.5">Tags</th>
                {showAuthor ? <th className="w-[140px] px-3 py-2.5">Author</th> : null}
                <th className="w-[96px] px-3 py-2.5">Visibility</th>
                <th className="w-[120px] px-3 py-2.5">Updated</th>
                <th className="w-[44px] px-2 py-2.5" aria-label="Actions" />
              </tr>
            </thead>
            <tbody>
              {snippets.map((s) => (
                <tr
                  key={s.id}
                  className="border-b border-border/80 last:border-b-0 hover:bg-surface-muted/60"
                >
                  <td className="px-3 py-2 text-fg-subtle">
                    {s.fileCount > 0 ? (
                      <span title="Code snippet" className="inline-flex">
                        <FileCode size={15} aria-hidden />
                      </span>
                    ) : (
                      <span title="Note" className="inline-flex">
                        <FileText size={15} aria-hidden />
                      </span>
                    )}
                  </td>
                  <td className="px-3 py-2">
                    <Link
                      href={`/snippets/${s.slug}`}
                      className="line-clamp-1 font-semibold text-fg hover:underline"
                    >
                      {s.title}
                    </Link>
                    {s.description ? (
                      <div className="mt-0.5 line-clamp-1 text-[12px] text-fg-subtle">
                        {s.description}
                      </div>
                    ) : null}
                    <div className="mt-1 flex items-center gap-2 text-[11px] text-fg-subtle">
                      {s.fileCount > 0 ? <span>{pluralize(s.fileCount, "file", "files")}</span> : null}
                      {s.hasNotes ? <span>Has notes</span> : null}
                      {s.collection ? (
                        <Link
                          href={`/collections/${s.collection.slug}`}
                          className="text-[11px] text-fg-subtle hover:text-fg hover:underline"
                        >
                          {s.collection.name}
                        </Link>
                      ) : null}
                    </div>
                  </td>
                  <td className="px-3 py-2">
                    {s.primaryLanguage ? <LanguageBadge language={s.primaryLanguage} /> : <span className="text-[12px] text-fg-subtle">—</span>}
                  </td>
                  <td className="px-3 py-2">
                    <div className="flex flex-wrap gap-1">
                      {s.tags.slice(0, 3).map((t) => (
                        <span
                          key={t.slug}
                          className="inline-flex h-[20px] items-center rounded-full border border-border px-1.5 text-[11px] text-fg-subtle"
                        >
                          {t.name}
                        </span>
                      ))}
                      {s.tags.length > 3 ? (
                        <span className="text-[11px] text-fg-subtle">
                          +{s.tags.length - 3}
                        </span>
                      ) : null}
                    </div>
                  </td>
                  {showAuthor ? (
                    <td className="truncate px-3 py-2 text-[12px] text-fg-subtle">
                      {s.author.name}
                    </td>
                  ) : null}
                  <td className="px-3 py-2">
                    <VisibilityChip visibility={s.visibility} />
                  </td>
                  <td className="px-3 py-2 text-[12px] text-fg-subtle">
                    {formatDate(s.updatedAt)}
                  </td>
                  <td className="px-2 py-2 text-right">
                    <CopySnippetButton slug={s.slug} title={s.title} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

function FacetSelect({
  label,
  value,
  onChange,
  options,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  options: { value: string; label: string }[];
}) {
  const id = `facet-${label.toLowerCase()}`;
  return (
    <label htmlFor={id} className="flex items-center gap-1.5">
      <span className="sr-only">{label}</span>
      <select
        id={id}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className={cn(
          "h-8 rounded-sm border border-border bg-canvas px-2 text-[12.5px] text-fg",
          "focus:border-accent focus:outline-none focus:ring-2 focus:ring-accent-ring/40",
        )}
      >
        {options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
    </label>
  );
}

function EmptyState({ anyFilter }: { anyFilter: boolean }) {
  return (
    <div className="rounded-xl border border-dashed border-border bg-surface px-6 py-14 text-center">
      <p className="text-[14px] font-semibold text-fg">
        {anyFilter ? "No snippets match these filters." : "No snippets yet."}
      </p>
      <p className="mt-1 text-[12.5px] text-fg-subtle">
        {anyFilter
          ? "Clear a filter or broaden the search."
          : "Save a one-liner, a PowerShell cmdlet, or a troubleshooting note."}
      </p>
    </div>
  );
}
