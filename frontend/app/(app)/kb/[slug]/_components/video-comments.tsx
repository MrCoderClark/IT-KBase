import { MessageSquare } from "lucide-react";
import { UserAvatar } from "@/components/kb/user-avatar";
import { getVideoComments, type CommentNode } from "@/lib/videos/engagement-queries";
import { VideoCommentCompose, VideoCommentReply, VideoCommentDelete } from "./video-comments-client";

/**
 * Server-rendered comments panel for a video. One top-level compose box, then
 * a chronological list of threads. Each node owns a client Reply box and (for
 * the author or an admin) a Delete control.
 */
export async function VideoComments({
  videoId,
  viewerId,
  viewerIsAdmin,
  commentCount,
}: {
  videoId: string;
  viewerId: string | null;
  viewerIsAdmin: boolean;
  commentCount: number;
}) {
  const threads = await getVideoComments(videoId);

  return (
    <section
      id="comments"
      className="rounded-xl border border-border bg-surface p-5"
    >
      <h2 className="flex items-center gap-2 text-[13px] font-semibold uppercase tracking-wide text-fg-muted">
        <MessageSquare size={14} aria-hidden /> Comments
        <span className="font-mono text-[11px] font-normal tabular-nums text-fg-subtle">
          {commentCount}
        </span>
      </h2>

      {viewerId ? (
        <div className="mt-3">
          <VideoCommentCompose videoId={videoId} />
        </div>
      ) : (
        <p className="mt-3 text-[13px] text-fg-muted">Sign in to comment.</p>
      )}

      {threads.length === 0 ? (
        <p className="mt-6 text-center text-[13px] text-fg-muted">
          No comments yet. Be the first to post.
        </p>
      ) : (
        <ol className="mt-5 flex flex-col gap-5">
          {threads.map((node) => (
            <li key={node.id}>
              <CommentThread
                node={node}
                videoId={videoId}
                viewerId={viewerId}
                viewerIsAdmin={viewerIsAdmin}
                depth={0}
              />
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}

function CommentThread({
  node,
  videoId,
  viewerId,
  viewerIsAdmin,
  depth,
}: {
  node: CommentNode;
  videoId: string;
  viewerId: string | null;
  viewerIsAdmin: boolean;
  depth: number;
}) {
  const canDelete = !node.deleted && viewerId !== null && (viewerId === node.authorId || viewerIsAdmin);
  // Top-level comments can accept replies. Second-level replies append to the
  // same parent (no deeper nesting) so threads stay readable.
  const replyParentId = depth === 0 ? node.id : null;

  return (
    <div id={`comment-${node.id}`} className="flex gap-3">
      <div className="shrink-0">
        <UserAvatar name={node.authorName} src={node.authorAvatar ?? undefined} size={32} />
      </div>
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-baseline gap-2 text-[12px] text-fg-muted">
          <span className="font-semibold text-fg">{node.authorName}</span>
          <span>·</span>
          <time dateTime={node.createdAt.toISOString()}>{formatTime(node.createdAt)}</time>
          {node.editedAt ? <span className="text-fg-subtle">(edited)</span> : null}
        </div>
        <div
          className={`mt-1 whitespace-pre-wrap text-[14px] leading-6 ${
            node.deleted ? "italic text-fg-subtle" : "text-fg"
          }`}
        >
          {node.deleted ? "[deleted]" : node.body}
        </div>
        <div className="mt-1 flex items-center gap-3 text-[12px] text-fg-subtle">
          {replyParentId && viewerId ? (
            <VideoCommentReply videoId={videoId} parentId={replyParentId} />
          ) : null}
          {canDelete ? <VideoCommentDelete commentId={node.id} /> : null}
        </div>

        {node.replies.length > 0 ? (
          <ol className="mt-4 flex flex-col gap-4 border-l border-border pl-4">
            {node.replies.map((child) => (
              <li key={child.id}>
                <CommentThread
                  node={child}
                  videoId={videoId}
                  viewerId={viewerId}
                  viewerIsAdmin={viewerIsAdmin}
                  depth={depth + 1}
                />
              </li>
            ))}
          </ol>
        ) : null}
      </div>
    </div>
  );
}

function formatTime(date: Date): string {
  const diff = Date.now() - date.getTime();
  const sec = Math.floor(diff / 1000);
  if (sec < 60) return "just now";
  const min = Math.floor(sec / 60);
  if (min < 60) return `${min} min ago`;
  const hr = Math.floor(min / 60);
  if (hr < 24) return `${hr} hr ago`;
  const day = Math.floor(hr / 24);
  if (day < 30) return `${day} day${day === 1 ? "" : "s"} ago`;
  return date.toLocaleDateString();
}
