import { cn } from "@/lib/utils";

/**
 * Language label chip. Color-coded by language family so IT pros can scan the
 * list quickly. Values map to the bg shade; falls back to a neutral gray.
 */
const LANGUAGE_FAMILIES: Record<string, string> = {
  powershell: "#1E3A8A",
  ps1: "#1E3A8A",
  bash: "#111827",
  sh: "#111827",
  zsh: "#111827",
  shell: "#111827",
  python: "#3F6212",
  py: "#3F6212",
  sql: "#92400E",
  yaml: "#6B21A8",
  yml: "#6B21A8",
  json: "#6B21A8",
  toml: "#6B21A8",
  ini: "#6B21A8",
  xml: "#7E22CE",
  html: "#B91C1C",
  css: "#0E7490",
  js: "#B45309",
  javascript: "#B45309",
  ts: "#1D4ED8",
  typescript: "#1D4ED8",
  go: "#0369A1",
  rust: "#9A3412",
  c: "#4338CA",
  cpp: "#4338CA",
  csharp: "#5B21B6",
  java: "#9F1239",
  dockerfile: "#0E7490",
  docker: "#0E7490",
  kubectl: "#2563EB",
  regex: "#7C2D12",
  diff: "#374151",
};

export function LanguageBadge({
  language,
  className,
}: {
  language: string | null | undefined;
  className?: string;
}) {
  const key = (language ?? "").toLowerCase();
  const bg = LANGUAGE_FAMILIES[key] ?? "#475569"; // slate-600 fallback
  const label = language && language !== "text" ? language : "text";
  return (
    <span
      className={cn(
        "inline-flex h-[20px] items-center rounded-sm px-1.5 font-mono text-[10.5px] font-semibold tracking-[0.03em] uppercase text-white/95",
        className,
      )}
      style={{ backgroundColor: bg }}
    >
      {label}
    </span>
  );
}
