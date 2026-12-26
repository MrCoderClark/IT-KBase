/**
 * "Download MP4" link in the video actions row. Points at the existing
 * segment proxy — download.mp4 is a build artifact of the transcode pipeline
 * and the proxy already serves it with a `video/mp4` Content-Type.
 *
 * The HTML `download` attribute suggests the filename and bypasses inline
 * video playback. Same-origin, so it works without server header changes.
 */

import { Download } from "lucide-react";

export function VideoDownloadButton({
  videoId,
  originalName,
}: {
  videoId: string;
  originalName: string;
}) {
  const suggestedName = buildDownloadName(originalName);
  return (
    <a
      href={`/api/videos/${videoId}/segment/download.mp4`}
      download={suggestedName}
      className="inline-flex h-9 items-center justify-center gap-2 rounded-sm border border-border-strong bg-surface px-3.5 text-[14px] font-semibold text-fg transition-colors hover:bg-surface-muted"
    >
      <Download size={14} aria-hidden />
      Download
    </a>
  );
}

/**
 * Derive a friendly filename from the uploaded source. Strip any existing
 * extension and append .mp4 so the file plays cleanly on download even if
 * the original was a `.mov` or `.mkv`.
 */
export function buildDownloadName(originalName: string): string {
  const base = originalName.replace(/\.[a-zA-Z0-9]{1,8}$/, "") || "video";
  const safe = base.replace(/[^A-Za-z0-9._-]+/g, "_").slice(0, 80);
  return `${safe || "video"}.mp4`;
}
