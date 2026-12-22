/**
 * Likes + comments reads. Visibility is already handled by the parent view
 * (which won't render for a reader who cannot see the article), so these
 * functions don't re-check per-article permissions.
 */

import { prisma } from "@/lib/db";

export type EngagementSummary = {
  likeCount: number;
  userLiked: boolean;
  commentCount: number;
  /** Average of the latest `positionSeconds` across all watchers, rounded. Null if no one has watched yet. */
  avgWatchSeconds: number | null;
};

export async function getEngagementSummary(
  videoId: string,
  viewerUserId?: string,
): Promise<EngagementSummary> {
  const [video, liked, commentCount, watchAgg] = await Promise.all([
    prisma.video.findUnique({ where: { id: videoId }, select: { likes: true } }),
    viewerUserId
      ? prisma.videoLike.findUnique({
          where: { videoId_userId: { videoId, userId: viewerUserId } },
          select: { videoId: true },
        })
      : Promise.resolve(null),
    prisma.videoComment.count({ where: { videoId, deletedAt: null } }),
    // `VideoWatch` has one row per (videoId, userId) with the latest
    // positionSeconds, so a straight AVG is the mean seconds watched per
    // viewer — exactly what the "Avg Watch Time" card shows in the mock.
    prisma.videoWatch.aggregate({
      where: { videoId },
      _avg: { positionSeconds: true },
    }),
  ]);
  const avgRaw = watchAgg._avg.positionSeconds;
  return {
    likeCount: video?.likes ?? 0,
    userLiked: Boolean(liked),
    commentCount,
    avgWatchSeconds: avgRaw == null ? null : Math.round(avgRaw),
  };
}

export type CommentNode = {
  id: string;
  authorId: string;
  authorName: string;
  authorAvatar: string | null;
  body: string | null; // null when soft-deleted
  createdAt: Date;
  editedAt: Date | null;
  deleted: boolean;
  replies: CommentNode[];
};

export async function getVideoComments(videoId: string): Promise<CommentNode[]> {
  const rows = await prisma.videoComment.findMany({
    where: { videoId },
    orderBy: { createdAt: "asc" },
    select: {
      id: true,
      parentId: true,
      authorId: true,
      body: true,
      createdAt: true,
      updatedAt: true,
      deletedAt: true,
      author: { select: { name: true, avatarUrl: true } },
    },
  });

  const byId = new Map<string, CommentNode>();
  const roots: CommentNode[] = [];
  for (const r of rows) {
    const node: CommentNode = {
      id: r.id,
      authorId: r.authorId,
      authorName: r.author.name,
      authorAvatar: r.author.avatarUrl,
      body: r.deletedAt ? null : r.body,
      createdAt: r.createdAt,
      editedAt: r.updatedAt.getTime() === r.createdAt.getTime() ? null : r.updatedAt,
      deleted: Boolean(r.deletedAt),
      replies: [],
    };
    byId.set(r.id, node);
  }
  for (const r of rows) {
    const node = byId.get(r.id)!;
    if (r.parentId && byId.has(r.parentId)) {
      byId.get(r.parentId)!.replies.push(node);
    } else {
      roots.push(node);
    }
  }
  return roots;
}
