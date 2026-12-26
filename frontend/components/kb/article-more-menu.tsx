"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { MoreHorizontal } from "lucide-react";
import { DeleteArticleDialog } from "@/components/kb/delete-article-button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";

export function ArticleMoreMenu({
  articleId,
  title,
  canCreateChild,
  canDelete,
}: {
  articleId: string;
  title: string;
  canCreateChild: boolean;
  canDelete: boolean;
}) {
  const router = useRouter();
  const [deleting, setDeleting] = useState(false);

  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger
          aria-label="More actions"
          className="inline-flex h-9 w-9 items-center justify-center rounded-sm border border-border-strong bg-surface text-fg transition-colors hover:bg-surface-muted"
        >
          <MoreHorizontal size={16} aria-hidden />
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" sideOffset={8} className="min-w-[200px]">
          {canCreateChild ? (
            <DropdownMenuItem onClick={() => router.push(`/create?parentId=${articleId}`)}>
              Add child page
            </DropdownMenuItem>
          ) : null}
          <DropdownMenuItem onClick={() => window.setTimeout(() => window.print(), 200)}>
            Print or save as PDF
          </DropdownMenuItem>
          {canDelete ? (
            <>
              <DropdownMenuSeparator />
              <DropdownMenuItem className="text-danger-fg" onClick={() => setDeleting(true)}>
                Delete article
              </DropdownMenuItem>
            </>
          ) : null}
        </DropdownMenuContent>
      </DropdownMenu>
      {canDelete ? (
        <DeleteArticleDialog articleId={articleId} title={title} open={deleting} onOpenChange={setDeleting} />
      ) : null}
    </>
  );
}
