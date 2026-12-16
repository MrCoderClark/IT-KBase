"use client";

import { PasswordPolicyHint } from "@/components/auth/password-policy-hint";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { createUser } from "@/lib/auth/user-actions";
import { ROLES, type Role } from "@/lib/auth/policy";

const ROLE_LABEL: Record<Role, string> = {
  admin: "Admin",
  reviewer: "Reviewer",
  author: "Author",
  reader: "Reader",
};

const fieldClass =
  "h-9 w-full rounded-lg border border-border bg-surface px-2.5 text-[13px] text-fg outline-none placeholder:text-fg-subtle focus-visible:border-accent focus-visible:ring-2 focus-visible:ring-accent-ring/40";

export function AddUserDialog({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Add User</DialogTitle>
          <DialogDescription>
            Create an account the person can sign in with immediately.
          </DialogDescription>
        </DialogHeader>
        <form action={createUser} className="grid gap-3">
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="grid gap-1 text-[12px] font-medium text-fg-muted">
              Name
              <input name="name" required maxLength={80} autoComplete="off" className={fieldClass} />
            </label>
            <label className="grid gap-1 text-[12px] font-medium text-fg-muted">
              Email
              <input name="email" type="email" required autoComplete="off" className={fieldClass} />
            </label>
          </div>
          <label className="grid gap-1 text-[12px] font-medium text-fg-muted">
            Role
            <select name="role" defaultValue="author" className={fieldClass}>
              {ROLES.map((r) => (
                <option key={r} value={r}>
                  {ROLE_LABEL[r]}
                </option>
              ))}
            </select>
          </label>
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="grid gap-1 text-[12px] font-medium text-fg-muted">
              Password
              <input name="password" type="password" required autoComplete="new-password" className={fieldClass} />
            </label>
            <label className="grid gap-1 text-[12px] font-medium text-fg-muted">
              Confirm password
              <input name="confirmPassword" type="password" required autoComplete="new-password" className={fieldClass} />
            </label>
          </div>
          <PasswordPolicyHint />
          <DialogFooter>
            <DialogClose render={<Button type="button" variant="ghost" />}>Cancel</DialogClose>
            <Button type="submit" className="bg-accent text-white hover:bg-accent-hover">
              Create account
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
