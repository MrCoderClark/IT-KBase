import { can } from "@/lib/auth/policy";
import { getSession } from "@/lib/auth/session";
import { presignUpload } from "@/lib/ingestion/parse-docx";
import {
  safeFileName,
  sourceKindOf,
  videoKindOf,
  VIDEO_MAX_BYTES,
  withinUploadLimit,
  withinVideoUploadLimit,
} from "@/lib/ingestion/object-key";
import { forbidBadOrigin } from "@/lib/security/request-origin";

export async function POST(request: Request): Promise<Response> {
  const blocked = forbidBadOrigin(request);
  if (blocked) return blocked;
  const session = await getSession();
  if (!session) return Response.json({ error: "Sign in to continue." }, { status: 401 });
  if (!can(session.role, "article.create")) {
    return Response.json({ error: "Your role can read articles. An author, reviewer, or admin can import one." }, { status: 403 });
  }

  const url = new URL(request.url);
  const kind = url.searchParams.get("kind") === "video" ? "video" : "document";

  const body = (await request.json().catch(() => null)) as {
    fileName?: unknown;
    contentType?: unknown;
    sizeBytes?: unknown;
  } | null;
  const fileName = typeof body?.fileName === "string" ? safeFileName(body.fileName) : "";
  const sizeBytes = typeof body?.sizeBytes === "number" ? body.sizeBytes : 0;

  if (kind === "video") {
    if (!videoKindOf(fileName)) {
      return Response.json(
        { error: "Only .mp4, .mov, .m4v, .mkv, .webm, .mpeg, .mpg, or .avi videos can be uploaded." },
        { status: 415 },
      );
    }
    if (!withinVideoUploadLimit(sizeBytes)) {
      return Response.json({ error: "That video is larger than 5 GB." }, { status: 413 });
    }
  } else {
    if (!sourceKindOf(fileName)) {
      return Response.json({ error: "Only a .docx or .pdf file can be imported." }, { status: 415 });
    }
    if (!withinUploadLimit(sizeBytes)) {
      return Response.json({ error: "That file is larger than 25 MB." }, { status: 413 });
    }
  }

  const signed = await presignUpload(session, {
    fileName,
    contentType: typeof body?.contentType === "string" ? body.contentType : "application/octet-stream",
    sizeBytes,
  });
  if (!signed.ok) return Response.json({ error: signed.error }, { status: 503 });

  return Response.json({
    key: signed.key,
    url: signed.url,
    headers: signed.headers,
    maxBytes: kind === "video" ? VIDEO_MAX_BYTES : 25 * 1024 * 1024,
  });
}
