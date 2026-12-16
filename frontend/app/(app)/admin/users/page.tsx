import { Suspense } from "react";
import { ArticleListShell } from "@/components/kb/article-list-shell";
import { can, type Role } from "@/lib/auth/policy";
import { getSession } from "@/lib/auth/session";
import { prisma } from "@/lib/db";
import { PASSWORD_POLICY_SUMMARY } from "../../../../../auth/web/src";
import { UsersPanel, type UserRow } from "./_components/users-panel";

export default function UsersPage({
  searchParams,
}: {
  searchParams: Promise<{ e?: string; notice?: string; m?: string }>;
}) {
  return (
    <Suspense
      fallback={
        <ArticleListShell title="User Management" description="Loading accounts…" showCreate={false}>
          <div />
        </ArticleListShell>
      }
    >
      <UsersScreen searchParams={searchParams} />
    </Suspense>
  );
}

function notice(code: string | undefined, error: string | undefined, detail?: string): string | null {
  if (error === "self") return "You cannot change your own access or delete your account.";
  if (error === "last") return "The last admin has to keep that role, and their account has to stay.";
  if (error === "missing") return "That account was not found.";
  if (error === "role") return "That role is not valid.";
  if (error === "name") return "Name must be 2 to 80 characters.";
  if (error === "email") return "Enter an email like ada@contoso.com.";
  if (error === "taken") return "That email is already in use.";
  if (error === "match") return "The passwords do not match.";
  if (error === "password") return detail?.trim() || PASSWORD_POLICY_SUMMARY;
  if (error === "confirm") return "Type that person's current email to delete the account.";
  if (error === "rate") return "Too many reset requests for that account. Try again in a few minutes.";
  if (code === "reset_sent") return "Reset email sent. The link expires in one hour.";
  if (code === "password_set") return "New password set. That person was signed out of every device.";
  if (code === "role") return "Role updated. That person was signed out.";
  if (code === "off") return "Sign-in turned off. Their sessions were ended.";
  if (code === "on") return "Sign-in turned on.";
  if (code === "created") return "Account created. They can sign in with that password.";
  if (code === "name") return "Name saved.";
  if (code === "email") return "Email saved. That person was signed out.";
  if (code === "deleted") return "Account deleted. Their articles now list you as the author.";
  return null;
}

async function UsersScreen({
  searchParams,
}: {
  searchParams: Promise<{ e?: string; notice?: string; m?: string }>;
}) {
  const session = await getSession();
  if (!session || !can(session.role, "admin.manage")) {
    return (
      <ArticleListShell
        title="User Management"
        description="Only an admin can open this page."
        showCreate={false}
      >
        <p className="text-[13px] text-fg-muted">You do not have permission to manage accounts.</p>
      </ArticleListShell>
    );
  }

  const params = await searchParams;
  const message = notice(params.notice, params.e, params.m);
  const isError = Boolean(params.e);

  const users = await prisma.user.findMany({
    orderBy: { name: "asc" },
    select: {
      id: true,
      name: true,
      email: true,
      role: true,
      avatarUrl: true,
      identityId: true,
      createdAt: true,
    },
  });

  const identityIds = users.flatMap((u) => (u.identityId ? [u.identityId] : []));
  const [identities, sessionsAgg, totps] = await Promise.all([
    prisma.identity.findMany({
      where: { id: { in: identityIds } },
      select: { id: true, disabledAt: true },
    }),
    prisma.identitySession.groupBy({
      by: ["identityId"],
      where: { identityId: { in: identityIds } },
      _max: { createdAt: true },
    }),
    prisma.totpCredential.findMany({
      where: { identityId: { in: identityIds }, confirmedAt: { not: null } },
      select: { identityId: true },
    }),
  ]);

  const disabled = new Map(identities.map((row) => [row.id, row.disabledAt !== null]));
  const lastActive = new Map(sessionsAgg.map((row) => [row.identityId, row._max.createdAt ?? null]));
  const twoFa = new Set(totps.map((row) => row.identityId));

  const rows: UserRow[] = users.map((u) => ({
    id: u.id,
    name: u.name,
    email: u.email,
    role: u.role as Role,
    avatarUrl: u.avatarUrl,
    identityId: u.identityId,
    signInEnabled: u.identityId ? disabled.get(u.identityId) === false : true,
    hasIdentity: Boolean(u.identityId),
    createdAt: u.createdAt.toISOString(),
    lastActiveAt: u.identityId ? (lastActive.get(u.identityId) ?? null)?.toISOString() ?? null : null,
    twoFa: u.identityId ? twoFa.has(u.identityId) : false,
    isSelf: u.id === session.userId,
  }));

  return <UsersPanel users={rows} banner={message} bannerIsError={isError} />;
}
