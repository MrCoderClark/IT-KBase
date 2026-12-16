"use client";

import { useEffect, useState } from "react";
import { KeyRound, Mail, Pencil, ShieldAlert, Trash2 } from "lucide-react";
import { UserAvatar } from "@/components/kb/user-avatar";
import { Button } from "@/components/ui/button";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import {
  adminSendPasswordReset,
  deleteUser,
  setSignInEnabled,
  setUserRole,
  updateUserProfile,
} from "@/lib/auth/user-actions";
import { ROLES, type Role } from "@/lib/auth/policy";
import { cn } from "@/lib/utils";
import { RoleChip, StatusChip } from "./chips";
import { SetPasswordDialog } from "./set-password-dialog";
import { formatDate, relativeTime } from "./time";
import type { UserRow } from "./users-panel";

const ROLE_LABEL: Record<Role, string> = {
  admin: "Admin",
  reviewer: "Reviewer",
  author: "Author",
  reader: "Reader",
};

const fieldClass =
  "h-9 w-full rounded-lg border border-border bg-surface px-2.5 text-[13px] text-fg outline-none placeholder:text-fg-subtle focus-visible:border-accent focus-visible:ring-2 focus-visible:ring-accent-ring/40";

export function UserDrawer({ user, onClose }: { user: UserRow | null; onClose: () => void }) {
  const [editing, setEditing] = useState(false);
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const [setPasswordOpen, setSetPasswordOpen] = useState(false);

  useEffect(() => {
    setEditing(false);
    setConfirmingDelete(false);
    setSetPasswordOpen(false);
  }, [user?.id]);

  return (
    <Sheet open={Boolean(user)} onOpenChange={(open) => !open && onClose()}>
      <SheetContent side="right" className="w-full sm:max-w-md">
        {user ? (
          <>
            <SheetHeader>
              <SheetTitle>User Profile</SheetTitle>
              <SheetDescription>Review the account and manage access.</SheetDescription>
            </SheetHeader>

            <div className="flex flex-col gap-5 overflow-y-auto px-5 pb-5">
              <div className="flex items-center gap-4">
                <UserAvatar name={user.name} src={user.avatarUrl} size={56} />
                <div className="min-w-0">
                  <div className="truncate text-[16px] font-semibold text-fg">{user.name}</div>
                  <div className="truncate text-[13px] text-fg-muted">{user.email}</div>
                  <div className="mt-1.5 flex items-center gap-1.5">
                    <RoleChip role={user.role} />
                    <StatusChip signInEnabled={user.signInEnabled} hasIdentity={user.hasIdentity} />
                  </div>
                </div>
              </div>

              {editing ? (
                <form action={updateUserProfile} className="grid gap-3 rounded-lg border border-border bg-surface-muted/60 p-3">
                  <input type="hidden" name="userId" value={user.id} />
                  <label className="grid gap-1 text-[12px] font-medium text-fg-muted">
                    Name
                    <input name="name" defaultValue={user.name} required maxLength={80} className={fieldClass} />
                  </label>
                  <label className="grid gap-1 text-[12px] font-medium text-fg-muted">
                    Email
                    <input name="email" type="email" defaultValue={user.email} required className={fieldClass} />
                  </label>
                  <div className="flex items-center gap-2">
                    <Button type="submit" size="sm" className="bg-accent text-white hover:bg-accent-hover">
                      Save changes
                    </Button>
                    <Button type="button" size="sm" variant="ghost" onClick={() => setEditing(false)}>
                      Cancel
                    </Button>
                  </div>
                </form>
              ) : (
                <div className="flex items-center gap-2">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => setEditing(true)}
                    className="gap-1.5 border-border bg-surface text-fg hover:bg-surface-muted"
                  >
                    <Pencil size={13} aria-hidden />
                    Edit Profile
                  </Button>
                  {user.hasIdentity && !user.isSelf ? (
                    <form action={setSignInEnabled}>
                      <input type="hidden" name="userId" value={user.id} />
                      <input type="hidden" name="enabled" value={user.signInEnabled ? "0" : "1"} />
                      <Button
                        type="submit"
                        variant="outline"
                        size="sm"
                        className={cn(
                          "gap-1.5",
                          user.signInEnabled
                            ? "border-danger/30 bg-danger-soft text-danger-fg hover:bg-danger/15"
                            : "border-success/30 bg-success-soft text-success-fg hover:bg-success/15",
                        )}
                      >
                        <ShieldAlert size={13} aria-hidden />
                        {user.signInEnabled ? "Suspend User" : "Reactivate"}
                      </Button>
                    </form>
                  ) : null}
                </div>
              )}

              <dl className="divide-y divide-border rounded-lg border border-border bg-surface text-[13px]">
                <Row label="User ID" value={<code className="font-mono text-[12px] text-fg-muted">{user.id}</code>} />
                <Row label="Date Joined" value={formatDate(user.createdAt)} />
                <Row
                  label="Last Active"
                  value={user.lastActiveAt ? relativeTime(user.lastActiveAt) : <span className="text-fg-subtle">Never signed in</span>}
                />
                <Row
                  label="2FA Status"
                  value={
                    user.twoFa ? (
                      <span className="inline-flex items-center gap-1.5 rounded-full border border-success/20 bg-success-soft px-2 py-0.5 text-[11px] font-semibold text-success-fg">
                        <KeyRound size={11} aria-hidden /> Enabled
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1.5 rounded-full border border-border-strong bg-surface-muted px-2 py-0.5 text-[11px] font-semibold text-fg-muted">
                        Not set up
                      </span>
                    )
                  }
                />
                <Row
                  label="Sign-in"
                  value={
                    user.hasIdentity
                      ? user.signInEnabled
                        ? "Enabled"
                        : <span className="text-danger-fg">Disabled</span>
                      : <span className="text-fg-subtle">No credentials</span>
                  }
                />
              </dl>

              {!user.isSelf ? (
                <form action={setUserRole} className="grid gap-2 rounded-lg border border-border bg-surface p-3">
                  <input type="hidden" name="userId" value={user.id} />
                  <label className="text-[12px] font-semibold text-fg-muted">Change role</label>
                  <div className="flex items-center gap-2">
                    <select name="role" defaultValue={user.role} className={fieldClass}>
                      {ROLES.map((r) => (
                        <option key={r} value={r}>
                          {ROLE_LABEL[r]}
                        </option>
                      ))}
                    </select>
                    <Button type="submit" size="sm" variant="outline" className="shrink-0">
                      Apply
                    </Button>
                  </div>
                  <p className="text-[11px] text-fg-subtle">
                    Changing a role signs the person out of every device.
                  </p>
                </form>
              ) : null}

              {user.hasIdentity ? (
                <section className="rounded-lg border border-border bg-surface p-3">
                  <div className="flex items-start gap-2">
                    <KeyRound size={14} aria-hidden className="mt-0.5 text-fg-muted" />
                    <div className="flex-1">
                      <h3 className="text-[13px] font-semibold text-fg">Reset password</h3>
                      <p className="mt-0.5 text-[12px] text-fg-muted">
                        Send a one-hour reset link to their email, or set a new password now.
                      </p>
                      <div className="mt-2 flex flex-wrap items-center gap-2">
                        <form action={adminSendPasswordReset}>
                          <input type="hidden" name="userId" value={user.id} />
                          <Button
                            type="submit"
                            variant="outline"
                            size="sm"
                            className="gap-1.5 border-border bg-surface text-fg hover:bg-surface-muted"
                          >
                            <Mail size={13} aria-hidden />
                            Send reset email
                          </Button>
                        </form>
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          onClick={() => setSetPasswordOpen(true)}
                          className="gap-1.5 border-border bg-surface text-fg hover:bg-surface-muted"
                        >
                          <KeyRound size={13} aria-hidden />
                          Set a password
                        </Button>
                      </div>
                    </div>
                  </div>
                </section>
              ) : null}

              {!user.isSelf ? (
                <section className="rounded-lg border border-danger/25 bg-danger-soft/40 p-3">
                  <div className="flex items-start gap-2">
                    <Trash2 size={14} aria-hidden className="mt-0.5 text-danger-fg" />
                    <div className="flex-1">
                      <h3 className="text-[13px] font-semibold text-danger-fg">Delete account</h3>
                      <p className="mt-0.5 text-[12px] text-fg-muted">
                        Reassigns their articles to you and permanently removes the account.
                      </p>
                      {confirmingDelete ? (
                        <form action={deleteUser} className="mt-2 grid gap-2">
                          <input type="hidden" name="userId" value={user.id} />
                          <input
                            name="confirmEmail"
                            type="email"
                            required
                            autoComplete="off"
                            placeholder={`Type ${user.email} to confirm`}
                            className={fieldClass}
                          />
                          <div className="flex items-center gap-2">
                            <Button type="submit" variant="destructive" size="sm">
                              Permanently delete
                            </Button>
                            <Button type="button" variant="ghost" size="sm" onClick={() => setConfirmingDelete(false)}>
                              Cancel
                            </Button>
                          </div>
                        </form>
                      ) : (
                        <Button
                          type="button"
                          variant="destructive"
                          size="sm"
                          className="mt-2"
                          onClick={() => setConfirmingDelete(true)}
                        >
                          Delete User
                        </Button>
                      )}
                    </div>
                  </div>
                </section>
              ) : (
                <p className="rounded-lg border border-border bg-surface-muted/60 p-3 text-[12px] text-fg-muted">
                  You cannot change your own role, suspend yourself, or delete your account from here.
                </p>
              )}
            </div>
            <SetPasswordDialog
              userId={user.id}
              userLabel={user.name}
              open={setPasswordOpen}
              onOpenChange={setSetPasswordOpen}
            />
          </>
        ) : null}
      </SheetContent>
    </Sheet>
  );
}

function Row({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-4 px-3 py-2.5">
      <dt className="text-[12px] font-medium text-fg-muted">{label}</dt>
      <dd className="min-w-0 text-right text-[13px] text-fg">{value}</dd>
    </div>
  );
}
