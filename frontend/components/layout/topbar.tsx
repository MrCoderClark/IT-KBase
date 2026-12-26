import Link from "next/link";
import { Plus } from "lucide-react";
import { SearchTrigger } from "@/components/layout/command-palette";
import { NotificationsBell } from "@/components/layout/notifications-bell";
import { ThemeToggle } from "@/components/layout/theme-toggle";
import { UserMenu } from "@/components/layout/user-menu";
import type { NotificationItem } from "@/lib/queries/notifications";

/**
 * Dark top bar spanning the main area, visually seamless with the sidebar
 * (same gradient top value). Height 64px, sticky.
 */
export function Topbar({
  name,
  role,
  email,
  avatarSrc,
  notifications,
  unreadCount,
  canCreate,
}: {
  name: string;
  role: string;
  email: string;
  avatarSrc: string | null;
  notifications: NotificationItem[];
  unreadCount: number;
  canCreate: boolean;
}) {
  return (
    <header
      className="sticky top-0 z-10 flex h-16 items-center gap-4 px-6"
      style={{
        background:
          "linear-gradient(180deg, var(--sidebar-bg-top), #0C1324)",
      }}
    >
      <div className="flex min-w-0 flex-1">
        <SearchTrigger />
      </div>

      <div className="flex items-center gap-1.5">
        {canCreate ? (
          <Link
            href="/create"
            className="mr-1 inline-flex h-9 items-center gap-2 rounded-sm bg-accent px-3.5 text-[14px] font-semibold text-white transition-colors hover:bg-accent-hover"
          >
            <Plus size={16} aria-hidden />
            New
          </Link>
        ) : null}
        <NotificationsBell items={notifications} unreadCount={unreadCount} />
        <ThemeToggle />
        <UserMenu name={name} role={role} email={email} avatarSrc={avatarSrc} />
      </div>
    </header>
  );
}
