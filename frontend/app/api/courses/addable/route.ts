import { NextResponse } from "next/server";
import { can } from "@/lib/auth/policy";
import { getSession } from "@/lib/auth/session";
import { searchAddableArticles } from "@/lib/courses/queries";

export async function GET(request: Request): Promise<NextResponse> {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Sign in to continue." }, { status: 401 });
  if (!can(session.role, "article.create")) {
    return NextResponse.json({ error: "Forbidden." }, { status: 403 });
  }

  const url = new URL(request.url);
  const courseId = url.searchParams.get("courseId");
  const query = url.searchParams.get("q") ?? "";
  if (!courseId) return NextResponse.json({ error: "Missing courseId." }, { status: 400 });

  const rows = await searchAddableArticles(
    courseId,
    query,
    session.userId,
    can(session.role, "admin.manage"),
  );
  return NextResponse.json(rows);
}
