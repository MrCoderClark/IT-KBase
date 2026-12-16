import type { Role } from "@/lib/auth/policy";
import { cn } from "@/lib/utils";

const ROLE_STYLES: Record<Role, string> = {
  admin: "bg-accent-soft text-accent border-accent/20",
  reviewer: "bg-warning-soft text-warning-fg border-warning/20",
  author: "bg-success-soft text-success-fg border-success/20",
  reader: "bg-surface-muted text-fg-muted border-border-strong",
};

const ROLE_LABEL: Record<Role, string> = {
  admin: "Admin",
  reviewer: "Reviewer",
  author: "Author",
  reader: "Reader",
};

export function RoleChip({ role, className }: { role: Role; className?: string }) {
  return (
    <span
      className={cn(
        "inline-flex items-center rounded-full border px-2 py-0.5 text-[11px] font-semibold",
        ROLE_STYLES[role],
        className,
      )}
    >
      {ROLE_LABEL[role]}
    </span>
  );
}

export function StatusChip({
  signInEnabled,
  hasIdentity,
  className,
}: {
  signInEnabled: boolean;
  hasIdentity: boolean;
  className?: string;
}) {
  if (!hasIdentity) {
    return (
      <span
        className={cn(
          "inline-flex items-center gap-1.5 rounded-full border border-border-strong bg-surface-muted px-2 py-0.5 text-[11px] font-semibold text-fg-muted",
          className,
        )}
      >
        <span className="size-1.5 rounded-full bg-fg-subtle" />
        No sign-in
      </span>
    );
  }
  if (signInEnabled) {
    return (
      <span
        className={cn(
          "inline-flex items-center gap-1.5 rounded-full border border-success/20 bg-success-soft px-2 py-0.5 text-[11px] font-semibold text-success-fg",
          className,
        )}
      >
        <span className="size-1.5 rounded-full bg-success" />
        Active
      </span>
    );
  }
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 rounded-full border border-danger/20 bg-danger-soft px-2 py-0.5 text-[11px] font-semibold text-danger-fg",
        className,
      )}
    >
      <span className="size-1.5 rounded-full bg-danger" />
      Suspended
    </span>
  );
}
