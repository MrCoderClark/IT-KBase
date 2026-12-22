/**
 * Author byline for the Overview tab of a video article. Mirrors the mock:
 * avatar + name + role, stacked under the description.
 *
 * Role is derived from the user's primary role chip (admin / reviewer /
 * author / reader); if a richer "title" field ever lands on the User model
 * we can swap that in without a schema migration in the meantime.
 */

import { UserAvatar } from "@/components/kb/user-avatar";

export function VideoAuthorCard({
  name,
  avatarUrl,
  role,
}: {
  name: string;
  avatarUrl: string | null;
  role: string | null;
}) {
  return (
    <div className="mt-4 flex items-center gap-3">
      <UserAvatar name={name} src={avatarUrl} size={36} />
      <div className="flex min-w-0 flex-col">
        <span className="truncate text-[13px] font-semibold text-fg">{name}</span>
        {role ? (
          <span className="truncate text-[12px] text-fg-muted">{role}</span>
        ) : null}
      </div>
    </div>
  );
}
