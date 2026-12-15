"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState, useTransition } from "react";
import { FolderPlus, Pencil, Trash2 } from "lucide-react";
import {
  deleteCollection,
  saveCollection,
} from "@/lib/actions/save-collection";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import type { Collection } from "@/lib/types/snippet";

type EditTarget = { slug: string; name: string; description: string | null; color: string | null };

export function CollectionList({
  collections,
  canManage,
}: {
  collections: Collection[];
  canManage: boolean;
}) {
  const router = useRouter();
  const [editing, setEditing] = useState<EditTarget | null>(null);
  const [creating, setCreating] = useState(false);

  return (
    <div className="space-y-4">
      {canManage ? (
        <div className="flex justify-end">
          <Button type="button" onClick={() => setCreating(true)}>
            <FolderPlus size={14} aria-hidden />
            New collection
          </Button>
        </div>
      ) : null}

      {collections.length === 0 ? (
        <div className="rounded-xl border border-dashed border-border bg-surface px-6 py-14 text-center">
          <p className="text-[14px] font-semibold text-fg">No collections yet.</p>
          <p className="mt-1 text-[12.5px] text-fg-subtle">
            Group related snippets — PowerShell cmdlets, break-glass procedures, SQL queries.
          </p>
        </div>
      ) : (
        <ul className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {collections.map((c) => (
            <li
              key={c.id}
              className="group relative overflow-hidden rounded-xl border border-border bg-surface p-4 transition-colors hover:border-fg-subtle/40"
            >
              <span
                className="absolute inset-x-0 top-0 h-1"
                style={{ backgroundColor: c.color ?? "var(--accent)" }}
                aria-hidden
              />
              <Link href={`/collections/${c.slug}`} className="block">
                <h2 className="pr-16 text-[15px] font-semibold text-fg group-hover:text-accent">
                  {c.name}
                </h2>
                {c.description ? (
                  <p className="mt-1 line-clamp-2 text-[12.5px] text-fg-subtle">
                    {c.description}
                  </p>
                ) : null}
                <p className="mt-3 text-[11.5px] text-fg-subtle">
                  {c.snippetCount} {c.snippetCount === 1 ? "snippet" : "snippets"}
                </p>
              </Link>
              {canManage ? (
                <div className="absolute top-3 right-3 flex gap-1 opacity-0 transition-opacity group-hover:opacity-100">
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon-sm"
                    onClick={() =>
                      setEditing({
                        slug: c.slug,
                        name: c.name,
                        description: c.description,
                        color: c.color,
                      })
                    }
                    aria-label={`Edit ${c.name}`}
                  >
                    <Pencil size={13} aria-hidden />
                  </Button>
                  <CollectionDeleteButton slug={c.slug} name={c.name} />
                </div>
              ) : null}
            </li>
          ))}
        </ul>
      )}

      <CollectionDialog
        open={creating}
        onOpenChange={setCreating}
        onSaved={() => router.refresh()}
      />
      <CollectionDialog
        open={Boolean(editing)}
        onOpenChange={(v) => !v && setEditing(null)}
        target={editing ?? undefined}
        onSaved={() => {
          setEditing(null);
          router.refresh();
        }}
      />
    </div>
  );
}

function CollectionDialog({
  open,
  onOpenChange,
  target,
  onSaved,
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  target?: EditTarget;
  onSaved: () => void;
}) {
  const [name, setName] = useState(target?.name ?? "");
  const [description, setDescription] = useState(target?.description ?? "");
  const [color, setColor] = useState(target?.color ?? "#1A5AE0");
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  // Reset form when the dialog opens or the edit target changes.
  useEffect(() => {
    if (!open) return;
    setName(target?.name ?? "");
    setDescription(target?.description ?? "");
    setColor(target?.color ?? "#1A5AE0");
    setError(null);
  }, [open, target?.slug, target?.name, target?.description, target?.color]);

  function submit() {
    setError(null);
    startTransition(async () => {
      const result = await saveCollection({
        slug: target?.slug,
        name,
        description,
        color,
      });
      if (result.ok) {
        onSaved();
      } else {
        setError(result.error);
      }
    });
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>
            {target ? "Edit collection" : "New collection"}
          </DialogTitle>
          <DialogDescription>
            A folder for organizing your snippets. Only you can see your collections.
          </DialogDescription>
        </DialogHeader>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            submit();
          }}
          className="space-y-3"
        >
          <label className="block">
            <span className="mb-1 block text-[12px] font-semibold uppercase tracking-[0.06em] text-fg-subtle">
              Name
            </span>
            <input
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="PowerShell cmdlets"
              required
              maxLength={80}
              className="h-9 w-full rounded-sm border border-border bg-canvas px-2.5 text-[13.5px] text-fg focus:border-accent focus:outline-none focus:ring-2 focus:ring-accent-ring/40"
            />
          </label>
          <label className="block">
            <span className="mb-1 block text-[12px] font-semibold uppercase tracking-[0.06em] text-fg-subtle">
              Description
            </span>
            <input
              type="text"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Short summary"
              className="h-9 w-full rounded-sm border border-border bg-canvas px-2.5 text-[13.5px] text-fg focus:border-accent focus:outline-none focus:ring-2 focus:ring-accent-ring/40"
            />
          </label>
          <label className="block">
            <span className="mb-1 block text-[12px] font-semibold uppercase tracking-[0.06em] text-fg-subtle">
              Color
            </span>
            <input
              type="color"
              value={color}
              onChange={(e) => setColor(e.target.value)}
              className="h-9 w-16 rounded-sm border border-border bg-canvas px-1"
            />
          </label>
          {error ? <p className="text-[13px] text-danger">{error}</p> : null}
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => onOpenChange(false)}
              disabled={pending}
            >
              Cancel
            </Button>
            <Button type="submit" disabled={pending || !name.trim()}>
              {pending ? "Saving…" : target ? "Save changes" : "Create collection"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function CollectionDeleteButton({ slug, name }: { slug: string; name: string }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);

  function confirm() {
    setError(null);
    startTransition(async () => {
      const result = await deleteCollection(slug);
      if (result.ok) {
        setOpen(false);
        router.refresh();
      } else {
        setError(result.error);
      }
    });
  }

  return (
    <>
      <Button
        type="button"
        variant="ghost"
        size="icon-sm"
        onClick={() => setOpen(true)}
        className="text-fg-subtle hover:text-danger-fg"
        aria-label={`Delete ${name}`}
      >
        <Trash2 size={13} aria-hidden />
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Delete this collection?</DialogTitle>
            <DialogDescription>
              {name} is removed. Snippets inside it stay — they just lose their collection
              label.
            </DialogDescription>
          </DialogHeader>
          {error ? <p className="text-[13px] text-danger">{error}</p> : null}
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => setOpen(false)}
              disabled={pending}
            >
              Cancel
            </Button>
            <Button
              type="button"
              variant="destructive"
              onClick={confirm}
              disabled={pending}
            >
              {pending ? "Deleting…" : "Delete collection"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}

