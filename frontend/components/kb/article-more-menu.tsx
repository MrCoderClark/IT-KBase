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
import { cn } from "@/lib/utils";

export function ArticleMoreMenu({
  articleId,
  title,
  label = "More actions",
  editHref,
  canCreateChild = false,
  canPrint = false,
  canDelete,
  quiet = false,
}: {
  articleId: string;
  title: string;
  label?: string;
  editHref?: string;
  canCreateChild?: boolean;
  canPrint?: boolean;
  canDelete: boolean;
  /** No border, for list rows. */
  quiet?: boolean;
}) {
  const router = useRouter();
  const [deleting, setDeleting] = useState(false);

  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger
          aria-label={label}
          className={cn(
            "inline-flex h-9 w-9 items-center justify-center rounded-sm transition-colors hover:bg-surface-muted",
            quiet ? "text-fg-muted hover:text-fg" : "border border-border-strong bg-surface text-fg",
          )}
        >
          <MoreHorizontal size={16} aria-hidden />
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" sideOffset={8} className="min-w-[200px]">
          {editHref ? <DropdownMenuItem onClick={() => router.push(editHref)}>Edit</DropdownMenuItem> : null}
          {canCreateChild ? (
            <DropdownMenuItem onClick={() => router.push(`/create?parentId=${articleId}`)}>
              Add child page
            </DropdownMenuItem>
          ) : null}
          {canPrint ? (
            <DropdownMenuItem onClick={() => window.setTimeout(() => window.print(), 200)}>
              Print or save as PDF
            </DropdownMenuItem>
          ) : null}
          {canDelete ? (
            <>
              {editHref || canCreateChild || canPrint ? <DropdownMenuSeparator /> : null}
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
