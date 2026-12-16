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
import { adminSetUserPassword } from "@/lib/auth/user-actions";

const fieldClass =
  "h-9 w-full rounded-lg border border-border bg-surface px-2.5 text-[13px] text-fg outline-none placeholder:text-fg-subtle focus-visible:border-accent focus-visible:ring-2 focus-visible:ring-accent-ring/40";

export function SetPasswordDialog({
  userId,
  userLabel,
  open,
  onOpenChange,
}: {
  userId: string;
  userLabel: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Set a new password</DialogTitle>
          <DialogDescription>
            This immediately replaces the password for <span className="font-medium text-fg">{userLabel}</span> and signs them out of every device.
          </DialogDescription>
        </DialogHeader>
        <form action={adminSetUserPassword} className="grid gap-3">
          <input type="hidden" name="userId" value={userId} />
          <label className="grid gap-1 text-[12px] font-medium text-fg-muted">
            New password
            <input name="password" type="password" required autoComplete="new-password" className={fieldClass} />
          </label>
          <label className="grid gap-1 text-[12px] font-medium text-fg-muted">
            Confirm password
            <input name="confirmPassword" type="password" required autoComplete="new-password" className={fieldClass} />
          </label>
          <PasswordPolicyHint />
          <DialogFooter>
            <DialogClose render={<Button type="button" variant="ghost" />}>Cancel</DialogClose>
            <Button type="submit" className="bg-accent text-white hover:bg-accent-hover">
              Set password
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
