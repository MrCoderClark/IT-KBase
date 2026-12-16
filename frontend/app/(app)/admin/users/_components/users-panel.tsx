"use client";

import { useMemo, useState } from "react";
import { Download, Filter, Plus, Search, Users as UsersIcon, UserCheck, ShieldCheck, UserX } from "lucide-react";
import { UserAvatar } from "@/components/kb/user-avatar";
import { Button } from "@/components/ui/button";
import { ROLES, type Role } from "@/lib/auth/policy";
import { cn } from "@/lib/utils";
import { AddUserDialog } from "./add-user-dialog";
import { UserDrawer } from "./user-drawer";
import { RoleChip, StatusChip } from "./chips";
import { relativeTime } from "./time";

export type UserRow = {
  id: string;
  name: string;
  email: string;
  role: Role;
  avatarUrl: string | null;
  identityId: string | null;
  signInEnabled: boolean;
  hasIdentity: boolean;
  createdAt: string;
  lastActiveAt: string | null;
  twoFa: boolean;
  isSelf: boolean;
};

type StatusFilter = "all" | "active" | "suspended";
type RoleFilter = "all" | Role;

const ROLE_LABEL: Record<Role, string> = {
  reader: "Reader",
  author: "Author",
  reviewer: "Reviewer",
  admin: "Admin",
};

export function UsersPanel({
  users,
  banner,
  bannerIsError,
}: {
  users: UserRow[];
  banner: string | null;
  bannerIsError: boolean;
}) {
  const [status, setStatus] = useState<StatusFilter>("all");
  const [role, setRole] = useState<RoleFilter>("all");
  const [q, setQ] = useState("");
  const [addOpen, setAddOpen] = useState(false);
  const [selectedId, setSelectedId] = useState<string | null>(null);

  const stats = useMemo(() => {
    const total = users.length;
    const active = users.filter((u) => u.signInEnabled && u.hasIdentity).length;
    const suspended = users.filter((u) => !u.signInEnabled && u.hasIdentity).length;
    const admins = users.filter((u) => u.role === "admin").length;
    return { total, active, suspended, admins };
  }, [users]);

  const filtered = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return users.filter((u) => {
      if (status === "active" && !(u.signInEnabled && u.hasIdentity)) return false;
      if (status === "suspended" && !(!u.signInEnabled && u.hasIdentity)) return false;
      if (role !== "all" && u.role !== role) return false;
      if (needle && !u.name.toLowerCase().includes(needle) && !u.email.toLowerCase().includes(needle)) return false;
      return true;
    });
  }, [users, status, role, q]);

  const selected = selectedId ? users.find((u) => u.id === selectedId) ?? null : null;

  return (
    <div className="mx-auto w-full max-w-[1280px] px-6 py-6">
      <header className="mb-5 flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0">
          <h1 className="text-[26px] leading-8 font-bold tracking-tight text-fg">User Management</h1>
          <p className="mt-1 text-[13px] text-fg-subtle">
            Manage system users, assign roles, monitor activity, and configure access permissions.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Button
            type="button"
            variant="outline"
            onClick={() => exportCsv(users)}
            className="h-9 gap-1.5 border-border bg-surface text-[13px] text-fg hover:bg-surface-muted"
          >
            <Download size={14} aria-hidden />
            Export
          </Button>
          <button
            type="button"
            onClick={() => setAddOpen(true)}
            className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-accent px-3.5 text-[13px] font-semibold text-white shadow-sm transition-colors hover:bg-accent-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-ring"
          >
            <Plus size={15} aria-hidden />
            Add User
          </button>
        </div>
      </header>

      {banner ? (
        <p
          role="status"
          className={cn(
            "mb-5 rounded-lg border px-4 py-2.5 text-[13px] font-medium",
            bannerIsError
              ? "border-danger/30 bg-danger-soft text-danger-fg"
              : "border-success/30 bg-success-soft text-success-fg",
          )}
        >
          {banner}
        </p>
      ) : null}

      <section className="mb-5 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatTile
          label="Total Users"
          value={stats.total}
          icon={<UsersIcon size={16} aria-hidden />}
          tone="accent"
          footer={<span className="text-[12px] text-fg-subtle">{ROLES.length} roles available</span>}
        />
        <StatTile
          label="Active Today"
          value={stats.active}
          icon={<UserCheck size={16} aria-hidden />}
          tone="success"
          footer={
            <span className="text-[12px] text-fg-subtle">
              {stats.total ? Math.round((stats.active / stats.total) * 100) : 0}% of accounts
            </span>
          }
        />
        <StatTile
          label="Admins"
          value={stats.admins}
          icon={<ShieldCheck size={16} aria-hidden />}
          tone="warning"
          footer={<span className="text-[12px] text-fg-subtle">Can manage all users</span>}
        />
        <StatTile
          label="Suspended"
          value={stats.suspended}
          icon={<UserX size={16} aria-hidden />}
          tone="danger"
          footer={
            stats.suspended === 0 ? (
              <span className="text-[12px] text-fg-subtle">None currently</span>
            ) : (
              <span className="inline-flex items-center gap-1.5 text-[12px] font-medium text-danger-fg">
                <span className="size-1.5 rounded-full bg-danger" />
                Needs review
              </span>
            )
          }
        />
      </section>

      <section className="mb-3 flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex items-center gap-1 rounded-full border border-border bg-surface p-1">
          <FilterPill active={status === "all"} onClick={() => setStatus("all")}>
            All ({users.length})
          </FilterPill>
          <FilterPill active={status === "active"} onClick={() => setStatus("active")}>
            Active ({stats.active})
          </FilterPill>
          <FilterPill active={status === "suspended"} onClick={() => setStatus("suspended")}>
            Suspended ({stats.suspended})
          </FilterPill>
        </div>
        <div className="flex items-center gap-2">
          <label className="relative">
            <span className="sr-only">Search users</span>
            <Search size={14} aria-hidden className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-fg-subtle" />
            <input
              type="search"
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="Search users, emails…"
              className="h-9 w-64 rounded-lg border border-border bg-surface pl-8 pr-3 text-[13px] text-fg outline-none placeholder:text-fg-subtle focus-visible:border-accent focus-visible:ring-2 focus-visible:ring-accent-ring/40"
            />
          </label>
          <div className="relative">
            <Filter size={13} aria-hidden className="pointer-events-none absolute top-1/2 left-2.5 -translate-y-1/2 text-fg-subtle" />
            <select
              value={role}
              onChange={(e) => setRole(e.target.value as RoleFilter)}
              className="h-9 appearance-none rounded-lg border border-border bg-surface pl-7 pr-7 text-[13px] text-fg outline-none focus-visible:border-accent focus-visible:ring-2 focus-visible:ring-accent-ring/40"
              aria-label="Filter by role"
            >
              <option value="all">All Roles</option>
              {ROLES.map((r) => (
                <option key={r} value={r}>
                  {ROLE_LABEL[r]}
                </option>
              ))}
            </select>
            <span aria-hidden className="pointer-events-none absolute top-1/2 right-2.5 -translate-y-1/2 text-fg-subtle">
              ▾
            </span>
          </div>
        </div>
      </section>

      <section className="overflow-hidden rounded-xl border border-border bg-surface shadow-[0_1px_2px_rgba(15,23,42,.04),0_8px_24px_rgba(15,23,42,.04)]">
        <table className="w-full min-w-[840px] border-collapse text-left text-[13px]">
          <thead>
            <tr className="border-b border-border bg-surface-muted/60 text-[11px] font-semibold uppercase tracking-wide text-fg-muted">
              <th scope="col" className="px-5 py-3 font-semibold">Name</th>
              <th scope="col" className="px-5 py-3 font-semibold">Email</th>
              <th scope="col" className="px-5 py-3 font-semibold">Role</th>
              <th scope="col" className="px-5 py-3 font-semibold">Status</th>
              <th scope="col" className="px-5 py-3 font-semibold">Last Active</th>
            </tr>
          </thead>
          <tbody>
            {filtered.length === 0 ? (
              <tr>
                <td colSpan={5} className="px-5 py-10 text-center text-[13px] text-fg-muted">
                  No users match the current filters.
                </td>
              </tr>
            ) : (
              filtered.map((u) => {
                const isSelected = u.id === selectedId;
                return (
                  <tr
                    key={u.id}
                    onClick={() => setSelectedId(u.id)}
                    className={cn(
                      "cursor-pointer border-b border-border last:border-b-0 transition-colors hover:bg-surface-muted/50",
                      isSelected && "bg-accent-soft/40",
                    )}
                    tabIndex={0}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" || e.key === " ") {
                        e.preventDefault();
                        setSelectedId(u.id);
                      }
                    }}
                  >
                    <td className="px-5 py-3 align-middle">
                      <div className="flex items-center gap-3">
                        <UserAvatar name={u.name} src={u.avatarUrl} size={32} />
                        <div className="min-w-0">
                          <div className="truncate font-medium text-fg">
                            {u.name}
                            {u.isSelf ? <span className="ml-2 text-[11px] font-normal text-fg-subtle">(you)</span> : null}
                          </div>
                        </div>
                      </div>
                    </td>
                    <td className="px-5 py-3 align-middle text-fg-muted">
                      <span className="truncate">{u.email}</span>
                    </td>
                    <td className="px-5 py-3 align-middle">
                      <RoleChip role={u.role} />
                    </td>
                    <td className="px-5 py-3 align-middle">
                      <StatusChip signInEnabled={u.signInEnabled} hasIdentity={u.hasIdentity} />
                    </td>
                    <td className="px-5 py-3 align-middle text-fg-muted">
                      {u.lastActiveAt ? relativeTime(u.lastActiveAt) : <span className="text-fg-subtle">Never</span>}
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
        <div className="flex items-center justify-between border-t border-border px-5 py-2.5 text-[12px] text-fg-muted">
          <span>
            Showing {filtered.length} of {users.length} user{users.length === 1 ? "" : "s"}
          </span>
        </div>
      </section>

      <AddUserDialog open={addOpen} onOpenChange={setAddOpen} />
      <UserDrawer user={selected} onClose={() => setSelectedId(null)} />
    </div>
  );
}

function FilterPill({
  active,
  onClick,
  children,
}: {
  active: boolean;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        "rounded-full px-3 py-1 text-[12px] font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-ring/50",
        active ? "bg-accent text-white shadow-sm" : "text-fg-muted hover:bg-surface-muted hover:text-fg",
      )}
    >
      {children}
    </button>
  );
}

type Tone = "accent" | "success" | "warning" | "danger";

function StatTile({
  label,
  value,
  icon,
  tone,
  footer,
}: {
  label: string;
  value: number;
  icon: React.ReactNode;
  tone: Tone;
  footer: React.ReactNode;
}) {
  const toneBg: Record<Tone, string> = {
    accent: "bg-accent-soft text-accent",
    success: "bg-success-soft text-success-fg",
    warning: "bg-warning-soft text-warning-fg",
    danger: "bg-danger-soft text-danger-fg",
  };
  return (
    <div className="rounded-xl border border-border bg-surface p-4 shadow-[0_1px_2px_rgba(15,23,42,.04)]">
      <div className="flex items-start justify-between">
        <div>
          <div className="text-[11px] font-semibold uppercase tracking-wide text-fg-subtle">{label}</div>
          <div className="mt-2 text-[28px] leading-none font-bold tracking-tight text-fg tabular-nums">
            {value.toLocaleString()}
          </div>
        </div>
        <span className={cn("inline-flex size-8 shrink-0 items-center justify-center rounded-lg", toneBg[tone])}>
          {icon}
        </span>
      </div>
      <div className="mt-3">{footer}</div>
    </div>
  );
}

function exportCsv(users: UserRow[]) {
  const header = ["Name", "Email", "Role", "Status", "Last Active", "Date Joined", "2FA"];
  const rows = users.map((u) => [
    u.name,
    u.email,
    u.role,
    !u.hasIdentity ? "No identity" : u.signInEnabled ? "Active" : "Suspended",
    u.lastActiveAt ?? "",
    u.createdAt,
    u.twoFa ? "Enabled" : "Disabled",
  ]);
  const csv = [header, ...rows]
    .map((row) => row.map((cell) => `"${String(cell).replaceAll('"', '""')}"`).join(","))
    .join("\n");
  const blob = new Blob([csv], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `users-${new Date().toISOString().slice(0, 10)}.csv`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}
