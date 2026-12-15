import { Globe, Lock, Users } from "lucide-react";
import type { SnippetVisibility } from "@/lib/types/snippet";
import { cn } from "@/lib/utils";

const MAP: Record<
  SnippetVisibility,
  { label: string; icon: typeof Lock; className: string }
> = {
  private: {
    label: "Private",
    icon: Lock,
    className:
      "border-border bg-surface text-fg-subtle",
  },
  library: {
    label: "Library",
    icon: Users,
    className:
      "border-[color-mix(in_oklab,var(--accent)_30%,transparent)] bg-[color-mix(in_oklab,var(--accent)_8%,transparent)] text-[color:var(--accent)]",
  },
  public: {
    label: "Public",
    icon: Globe,
    className:
      "border-emerald-300/50 bg-emerald-50 text-emerald-700 dark:border-emerald-800/60 dark:bg-emerald-950/40 dark:text-emerald-300",
  },
};

export function VisibilityChip({
  visibility,
  className,
}: {
  visibility: SnippetVisibility;
  className?: string;
}) {
  const { label, icon: Icon, className: tone } = MAP[visibility];
  return (
    <span
      className={cn(
        "inline-flex h-[22px] items-center gap-1 rounded-full border px-2 text-[11px] font-medium",
        tone,
        className,
      )}
    >
      <Icon size={11} aria-hidden />
      {label}
    </span>
  );
}
