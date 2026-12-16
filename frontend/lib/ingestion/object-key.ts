const MAX_BYTES = 25 * 1024 * 1024;
const MAX_VIDEO_BYTES = 5 * 1024 * 1024 * 1024; // 5 GB soft cap, spec 22 §4

export function sourceKindOf(name: string): "docx" | "pdf" | null {
  const lower = name.toLowerCase();
  if (lower.endsWith(".docx")) return "docx";
  if (lower.endsWith(".pdf")) return "pdf";
  return null;
}

const VIDEO_EXTS = [".mp4", ".mov", ".m4v", ".mkv", ".webm", ".mpeg", ".mpg", ".avi"] as const;

export function videoKindOf(name: string): "video" | null {
  const lower = name.toLowerCase();
  return VIDEO_EXTS.some((ext) => lower.endsWith(ext)) ? "video" : null;
}

export function safeFileName(name: string): string {
  const base = name.split(/[/\\]/).pop() ?? "document";
  const cleaned = base.replace(/[^\w.\- ()]+/g, "").trim();
  return (cleaned || "document").slice(0, 180);
}

export function keyOwnedBy(userId: string, key: string): boolean {
  const owner = userId.replace(/[^\w.\- ()]+/g, "") || "user";
  return key.startsWith(`uploads/${owner}/`) && !key.includes("..") && !key.includes("\\");
}

export function withinUploadLimit(size: number): boolean {
  return Number.isFinite(size) && size > 0 && size <= MAX_BYTES;
}

export function withinVideoUploadLimit(size: number): boolean {
  return Number.isFinite(size) && size > 0 && size <= MAX_VIDEO_BYTES;
}

export const VIDEO_MAX_BYTES = MAX_VIDEO_BYTES;
