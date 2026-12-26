import Link from "next/link";
import { Suspense } from "react";
import { ArticleListShell } from "@/components/kb/article-list-shell";
import { RetryJobButton } from "./_components/retry-button";
import { can } from "@/lib/auth/policy";
import { getSession } from "@/lib/auth/session";
import { prisma } from "@/lib/db";
import {
  INGEST_ACTIVE_STATUSES,
  VIDEO_ACTIVE_STATUSES,
  stuckStatus,
} from "@/lib/inngest/stuck";

/** Inngest dev UI (same box for localhost prod). */
const INNGEST_DEV_URL = "http://localhost:8288";

const WINDOW_MS: Record<"24h" | "7d" | "30d", number> = {
  "24h": 24 * 60 * 60 * 1000,
  "7d": 7 * 24 * 60 * 60 * 1000,
  "30d": 30 * 24 * 60 * 60 * 1000,
};

type Kind = "all" | "ingest" | "video";
type StatusFilter = "issues" | "all";
type Window = "24h" | "7d" | "30d";

type Params = { kind: Kind; status: StatusFilter; window: Window };

export default function InngestAdminPage({
  searchParams,
}: {
  searchParams: Promise<Partial<Record<keyof Params, string>>>;
}) {
  return (
    <Suspense
      fallback={
        <ArticleListShell
          title="Inngest jobs"
          description="Loading ingest and video jobs…"
          showCreate={false}
        >
          <div />
        </ArticleListShell>
      }
    >
      <InngestAdminPanel searchParams={searchParams} />
    </Suspense>
  );
}

async function InngestAdminPanel({
  searchParams,
}: {
  searchParams: Promise<Partial<Record<keyof Params, string>>>;
}) {
  const session = await getSession();
  if (!session || !can(session.role, "article.publish")) {
    return (
      <ArticleListShell
        title="Inngest jobs"
        description="Only a reviewer or admin can read this page."
        showCreate={false}
      >
        <p className="text-[13px] text-fg-muted">
          You do not have permission to open the jobs admin.
        </p>
      </ArticleListShell>
    );
  }

  const raw = await searchParams;
  const filters: Params = {
    kind: (raw.kind as Kind) ?? "all",
    status: (raw.status as StatusFilter) ?? "issues",
    window: (raw.window as Window) ?? "7d",
  };
  const isAdmin = can(session.role, "admin.manage");
  const now = new Date();
  const since = new Date(now.getTime() - WINDOW_MS[filters.window]);

  const [ingest, video] = await Promise.all([
    filters.kind === "video"
      ? []
      : prisma.ingestionJob.findMany({
          where: { createdAt: { gte: since } },
          orderBy: { createdAt: "desc" },
          take: 200,
          select: {
            id: true,
            status: true,
            sourceFileName: true,
            sourceKind: true,
            errorMessage: true,
            startedAt: true,
            finishedAt: true,
            updatedAt: true,
            createdAt: true,
            lastInngestEventId: true,
            createdById: true,
          },
        }),
    filters.kind === "ingest"
      ? []
      : prisma.video.findMany({
          where: { createdAt: { gte: since } },
          orderBy: { createdAt: "desc" },
          take: 200,
          select: {
            id: true,
            status: true,
            originalName: true,
            errorMessage: true,
            createdAt: true,
            updatedAt: true,
            lastInngestEventId: true,
            article: {
              select: { title: true, slug: true, author: { select: { name: true } } },
            },
          },
        }),
  ]);

  const createdByIds = [...new Set(ingest.map((row) => row.createdById))];
  const creators = createdByIds.length
    ? await prisma.user.findMany({
        where: { id: { in: createdByIds } },
        select: { id: true, name: true },
      })
    : [];
  const nameById = new Map(creators.map((row) => [row.id, row.name]));

  type Row = {
    id: string;
    kind: "ingest" | "video";
    subject: string;
    subjectHref: string | null;
    who: string;
    derivedStatus: string;
    isRetryEligible: boolean;
    startedAt: Date | null;
    finishedAt: Date | null;
    durationMs: number | null;
    errorMessage: string | null;
    eventId: string | null;
  };

  const rows: Row[] = [
    ...ingest.map((row): Row => {
      const stuck = stuckStatus(
        { status: row.status, startedAt: row.startedAt, updatedAt: row.updatedAt },
        INGEST_ACTIVE_STATUSES,
        now,
      );
      const derivedStatus =
        stuck ?? (row.status === "succeeded_with_warnings" ? "ok with warnings" : row.status);
      return {
        id: row.id,
        kind: "ingest",
        subject: row.sourceFileName,
        subjectHref: null,
        who: nameById.get(row.createdById) ?? row.createdById,
        derivedStatus,
        isRetryEligible:
          row.status === "failed" || row.status === "cancelled" || stuck === "stuck",
        startedAt: row.startedAt,
        finishedAt: row.finishedAt,
        durationMs: elapsed(row.startedAt, row.finishedAt, now),
        errorMessage: row.errorMessage,
        eventId: row.lastInngestEventId,
      };
    }),
    ...video
      .filter((row) => row.status !== "ready")
      .map((row): Row => {
        const stuck = stuckStatus(
          { status: row.status, startedAt: row.createdAt, updatedAt: row.updatedAt },
          VIDEO_ACTIVE_STATUSES,
          now,
        );
        return {
          id: row.id,
          kind: "video",
          subject: row.article?.title ?? row.originalName,
          subjectHref: row.article ? `/kb/${row.article.slug}` : null,
          who: row.article?.author?.name ?? "—",
          derivedStatus: stuck ?? row.status,
          isRetryEligible: row.status === "failed" || stuck === "stuck",
          startedAt: row.createdAt,
          finishedAt: null,
          durationMs: elapsed(row.createdAt, null, now),
          errorMessage: row.errorMessage,
          eventId: row.lastInngestEventId,
        };
      }),
  ].sort((a, b) => (b.startedAt?.getTime() ?? 0) - (a.startedAt?.getTime() ?? 0));

  const filtered =
    filters.status === "issues"
      ? rows.filter((row) => row.isRetryEligible)
      : rows;

  return (
    <ArticleListShell
      title="Inngest jobs"
      description="Ingest + video jobs from the last window. Retry a failed or stuck row — defaults hide healthy ones."
      showCreate={false}
      action={
        <Link
          href="/admin/inngest"
          className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-surface px-3.5 py-2 text-[13px] font-semibold text-fg hover:bg-surface-muted"
        >
          Refresh
        </Link>
      }
    >
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <FilterGroup
          label="Showing"
          options={[
            { value: "issues", label: "Only failed / stuck" },
            { value: "all", label: "All" },
          ]}
          current={filters.status}
          param="status"
          filters={filters}
        />
        <FilterGroup
          label="Kind"
          options={[
            { value: "all", label: "Both" },
            { value: "ingest", label: "Ingest" },
            { value: "video", label: "Video" },
          ]}
          current={filters.kind}
          param="kind"
          filters={filters}
        />
        <FilterGroup
          label="Window"
          options={[
            { value: "24h", label: "24 h" },
            { value: "7d", label: "7 d" },
            { value: "30d", label: "30 d" },
          ]}
          current={filters.window}
          param="window"
          filters={filters}
        />
      </div>

      <p className="mb-3 text-[12px] text-fg-muted">
        {filtered.length === 0
          ? filters.status === "issues"
            ? "Nothing failed or stuck in this window."
            : "No jobs in this window."
          : `Showing ${filtered.length} of ${rows.length} job${rows.length === 1 ? "" : "s"} in the window.`}
      </p>

      <div className="overflow-x-auto rounded-xl border border-border bg-surface">
        <table className="w-full min-w-[960px] border-collapse text-left text-[13px]">
          <thead>
            <tr className="border-b border-border text-[11px] font-semibold tracking-wide text-fg-muted uppercase">
              <th className="px-4 py-2 font-semibold">Kind</th>
              <th className="px-4 py-2 font-semibold">Subject</th>
              <th className="px-4 py-2 font-semibold">Who</th>
              <th className="px-4 py-2 font-semibold">Status</th>
              <th className="px-4 py-2 font-semibold">Started</th>
              <th className="px-4 py-2 font-semibold">Duration</th>
              <th className="px-4 py-2 font-semibold">Error</th>
              <th className="px-4 py-2 font-semibold text-right">Actions</th>
            </tr>
          </thead>
          <tbody>
            {filtered.length === 0 ? (
              <tr>
                <td colSpan={8} className="px-4 py-6 text-fg-muted">
                  No rows match the current filter.
                </td>
              </tr>
            ) : (
              filtered.map((row) => (
                <tr key={`${row.kind}:${row.id}`} className="border-b border-border last:border-b-0 align-top">
                  <td className="px-4 py-2.5 whitespace-nowrap text-fg">
                    <span className="rounded-full bg-surface-muted px-2 py-0.5 text-[11px] font-semibold uppercase text-fg-muted">
                      {row.kind}
                    </span>
                  </td>
                  <td className="max-w-[280px] truncate px-4 py-2.5 text-fg" title={row.subject}>
                    {row.subjectHref ? (
                      <Link href={row.subjectHref} className="hover:underline">
                        {row.subject}
                      </Link>
                    ) : (
                      row.subject
                    )}
                  </td>
                  <td className="px-4 py-2.5 whitespace-nowrap text-fg">{row.who}</td>
                  <td className="px-4 py-2.5 whitespace-nowrap text-fg">
                    <StatusBadge value={row.derivedStatus} />
                  </td>
                  <td className="px-4 py-2.5 whitespace-nowrap text-fg-muted tabular-nums">
                    {row.startedAt ? <time dateTime={row.startedAt.toISOString()}>{formatWhen(row.startedAt)}</time> : "—"}
                  </td>
                  <td className="px-4 py-2.5 whitespace-nowrap text-fg-muted tabular-nums">
                    {row.durationMs !== null ? formatDuration(row.durationMs) : "—"}
                  </td>
                  <td className="max-w-[220px] truncate px-4 py-2.5 text-[12px] text-fg-muted" title={row.errorMessage ?? undefined}>
                    {row.errorMessage ? firstLine(row.errorMessage) : "—"}
                  </td>
                  <td className="px-4 py-2.5 whitespace-nowrap text-right">
                    <div className="inline-flex items-center gap-2">
                      {row.eventId ? (
                        <a
                          href={`${INNGEST_DEV_URL}/events?query=${encodeURIComponent(row.eventId)}`}
                          target="_blank"
                          rel="noreferrer"
                          className="text-[12px] font-semibold text-accent hover:underline"
                        >
                          Open
                        </a>
                      ) : null}
                      {isAdmin ? (
                        <RetryJobButton
                          kind={row.kind}
                          jobId={row.id}
                          disabled={!row.isRetryEligible}
                        />
                      ) : null}
                    </div>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </ArticleListShell>
  );
}

function FilterGroup({
  label,
  options,
  current,
  param,
  filters,
}: {
  label: string;
  options: readonly { value: string; label: string }[];
  current: string;
  param: keyof Params;
  filters: Params;
}) {
  return (
    <div className="flex items-center gap-1 text-[12px] text-fg-muted">
      <span className="mr-1 font-semibold">{label}:</span>
      {options.map((opt) => {
        const next = { ...filters, [param]: opt.value };
        const search = new URLSearchParams(next as Record<string, string>).toString();
        const active = current === opt.value;
        return (
          <Link
            key={opt.value}
            href={`/admin/inngest?${search}`}
            className={
              active
                ? "rounded-full bg-fg px-2.5 py-0.5 font-semibold text-surface"
                : "rounded-full border border-border px-2.5 py-0.5 hover:bg-surface-muted"
            }
          >
            {opt.label}
          </Link>
        );
      })}
    </div>
  );
}

function StatusBadge({ value }: { value: string }) {
  const tone =
    value === "failed" || value === "stuck" || value === "cancelled"
      ? "bg-red-500/10 text-red-600 dark:text-red-400"
      : value === "running" ||
          value === "parsing" ||
          value === "extracting" ||
          value === "structuring" ||
          value === "validating" ||
          value === "queued" ||
          value === "processing" ||
          value === "uploading"
        ? "bg-amber-500/10 text-amber-600 dark:text-amber-400"
        : "bg-emerald-500/10 text-emerald-600 dark:text-emerald-400";
  return (
    <span className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${tone}`}>
      {value}
    </span>
  );
}

function elapsed(start: Date | null, end: Date | null, now: Date): number | null {
  if (!start) return null;
  const until = end ?? now;
  return Math.max(0, until.getTime() - start.getTime());
}

function formatWhen(at: Date): string {
  return (
    new Intl.DateTimeFormat("en-US", {
      dateStyle: "medium",
      timeStyle: "short",
      timeZone: "UTC",
    }).format(at) + " UTC"
  );
}

function formatDuration(ms: number): string {
  if (ms < 1_000) return `${ms} ms`;
  if (ms < 60_000) return `${Math.round(ms / 1000)} s`;
  const minutes = Math.floor(ms / 60_000);
  const seconds = Math.round((ms % 60_000) / 1000);
  return seconds ? `${minutes}m ${seconds}s` : `${minutes}m`;
}

function firstLine(message: string): string {
  const line = message.split("\n", 1)[0] ?? message;
  return line.length > 80 ? `${line.slice(0, 77)}…` : line;
}
