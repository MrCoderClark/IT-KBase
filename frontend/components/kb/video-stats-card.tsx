/**
 * Right-rail stats panel for a video article view. Mirrors the mock: three
 * columns — Views / Likes / Avg Watch Time — stacked under the playlist.
 *
 * Numbers are formatted compactly (1.2k, 18.4k). Avg Watch Time falls back
 * to "—" when no one has watched yet, so the panel still looks balanced on
 * a fresh upload.
 */

export function VideoStatsCard({
  views,
  likes,
  avgWatchSeconds,
}: {
  views: number;
  likes: number;
  avgWatchSeconds: number | null;
}) {
  return (
    <div className="rounded-xl border border-border bg-surface p-4">
      <dl className="grid grid-cols-3 gap-3 text-[12px]">
        <Stat label="Views" value={compact(views)} />
        <Stat label="Likes" value={compact(likes)} />
        <Stat
          label="Avg Watch Time"
          value={avgWatchSeconds == null ? "—" : formatDuration(avgWatchSeconds)}
        />
      </dl>
    </div>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex flex-col gap-0.5">
      <dt className="text-fg-muted">{label}:</dt>
      <dd className="text-[18px] font-bold leading-6 text-fg tabular-nums">{value}</dd>
    </div>
  );
}

export function compact(n: number): string {
  if (!Number.isFinite(n) || n <= 0) return "0";
  if (n < 1000) return String(n);
  if (n < 10_000) return `${(n / 1000).toFixed(1)}k`;
  if (n < 1_000_000) return `${Math.round(n / 1000)}k`;
  return `${(n / 1_000_000).toFixed(1)}M`;
}

export function formatDuration(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return "0:00";
  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  const s = Math.floor(seconds % 60);
  if (h) return `${h}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
  return `${m}:${String(s).padStart(2, "0")}`;
}
