/**
 * Placeholder content for the Attachments tab. Keeps the tab shape honest
 * until the attachments model + upload UI ship in a follow-up PR.
 */

import { Paperclip } from "lucide-react";

export function VideoAttachmentsEmpty() {
  return (
    <div className="flex flex-col items-center gap-2 rounded-xl border border-dashed border-border bg-surface px-6 py-10 text-center">
      <Paperclip size={18} aria-hidden className="text-fg-subtle" />
      <p className="text-[13px] font-medium text-fg">No attachments yet</p>
      <p className="max-w-md text-[12px] text-fg-muted">
        Attachments let you link files (slides, scripts, screenshots) alongside a video. Upload
        support is part of a separate follow-up.
      </p>
    </div>
  );
}
