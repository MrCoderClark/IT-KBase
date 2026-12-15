"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { Plus, Trash2 } from "lucide-react";
import { saveSnippet, type SnippetFileInput } from "@/lib/actions/save-snippet";
import { Button } from "@/components/ui/button";
import type { Snippet, SnippetVisibility } from "@/lib/types/snippet";
import { cn } from "@/lib/utils";

type DraftFile = SnippetFileInput & { key: string };

export type SnippetEditorProps = {
  snippet: Snippet | null;
  collections: { slug: string; name: string }[];
  tags: { slug: string; name: string }[];
  canPublishPublic: boolean;
  /** Pre-selected collection slug when opening /snippets/new from a collection page. */
  defaultCollectionSlug?: string | null;
};

const LANGUAGE_OPTIONS = [
  "text",
  "powershell",
  "bash",
  "sh",
  "python",
  "sql",
  "yaml",
  "json",
  "ini",
  "toml",
  "xml",
  "html",
  "css",
  "javascript",
  "typescript",
  "go",
  "rust",
  "c",
  "cpp",
  "csharp",
  "java",
  "dockerfile",
  "regex",
  "diff",
];

let keyCounter = 0;
function freshKey() {
  keyCounter += 1;
  return `k${Date.now()}-${keyCounter}`;
}

export function SnippetEditor({
  snippet,
  collections,
  tags,
  canPublishPublic,
  defaultCollectionSlug,
}: SnippetEditorProps) {
  const router = useRouter();
  const [title, setTitle] = useState(snippet?.title ?? "");
  const [description, setDescription] = useState(snippet?.description ?? "");
  const [notes, setNotes] = useState(snippet?.notes ?? "");
  const [visibility, setVisibility] = useState<SnippetVisibility>(
    snippet?.visibility ?? "private",
  );
  const [collectionSlug, setCollectionSlug] = useState<string>(
    snippet?.collection?.slug ?? defaultCollectionSlug ?? "",
  );
  const [selectedTags, setSelectedTags] = useState<string[]>(
    snippet?.tags.map((t) => t.slug) ?? [],
  );
  const [files, setFiles] = useState<DraftFile[]>(
    snippet?.files.length
      ? snippet.files.map((f) => ({
          key: freshKey(),
          name: f.name,
          language: f.language,
          content: f.content,
        }))
      : [{ key: freshKey(), name: "snippet.ps1", language: "powershell", content: "" }],
  );
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  function updateFile(key: string, patch: Partial<SnippetFileInput>) {
    setFiles((prev) => prev.map((f) => (f.key === key ? { ...f, ...patch } : f)));
  }

  function addFile() {
    setFiles((prev) => [
      ...prev,
      { key: freshKey(), name: `file-${prev.length + 1}.txt`, language: "text", content: "" },
    ]);
  }

  function removeFile(key: string) {
    setFiles((prev) => (prev.length <= 1 ? prev : prev.filter((f) => f.key !== key)));
  }

  function toggleTag(slug: string) {
    setSelectedTags((prev) =>
      prev.includes(slug) ? prev.filter((s) => s !== slug) : [...prev, slug],
    );
  }

  function submit() {
    setError(null);
    startTransition(async () => {
      const result = await saveSnippet({
        slug: snippet?.slug,
        title,
        description,
        notes,
        visibility,
        collectionSlug: collectionSlug || null,
        tagSlugs: selectedTags,
        files: files.map(({ name, language, content }) => ({ name, language, content })),
      });
      if (result.ok) {
        router.push(`/snippets/${result.slug}`);
        router.refresh();
      } else {
        setError(result.error);
      }
    });
  }

  return (
    <div className="mx-auto w-full max-w-[1024px] px-6 py-5">
      <div className="mb-4">
        <h1 className="text-[22px] leading-7 font-bold tracking-tight text-fg">
          {snippet ? "Edit Snippet" : "New Snippet"}
        </h1>
        <p className="mt-0.5 text-[13px] text-fg-subtle">
          Save a one-liner, a procedure, or a running note. Multi-file snippets keep related
          files together.
        </p>
      </div>

      <form
        onSubmit={(e) => {
          e.preventDefault();
          submit();
        }}
        className="grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,1fr)_300px]"
      >
        <div className="space-y-4">
          <Field label="Title" required>
            <input
              type="text"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Reset local admin password"
              className={inputClass}
              required
              maxLength={160}
            />
          </Field>

          <Field label="Description">
            <input
              type="text"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Short one-line summary. Shows in the list."
              className={inputClass}
            />
          </Field>

          <section className="space-y-2">
            <div className="flex items-end justify-between">
              <label className="text-[12px] font-semibold uppercase tracking-[0.06em] text-fg-subtle">
                Code files
              </label>
              <Button type="button" variant="outline" size="sm" onClick={addFile}>
                <Plus size={13} aria-hidden />
                Add file
              </Button>
            </div>
            {files.map((file, index) => (
              <FileEditor
                key={file.key}
                index={index}
                file={file}
                onChange={(patch) => updateFile(file.key, patch)}
                onRemove={files.length > 1 ? () => removeFile(file.key) : null}
              />
            ))}
          </section>

          <Field
            label="Notes"
            hint="Optional running commentary — context, gotchas, expected output."
          >
            <textarea
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              rows={5}
              placeholder="e.g. Requires elevation. Run after joining the domain. Expected output: SUCCESS."
              className={cn(inputClass, "min-h-[120px] py-2 font-mono text-[12.5px] leading-5")}
            />
          </Field>
        </div>

        <aside className="space-y-4">
          <Field label="Visibility">
            <select
              value={visibility}
              onChange={(e) => setVisibility(e.target.value as SnippetVisibility)}
              className={inputClass}
            >
              <option value="private">Private — only me</option>
              <option value="library">Library — any signed-in user</option>
              {/* Keep "public" visible when it was already set, even if this role cannot change to it. */}
              {canPublishPublic || visibility === "public" ? (
                <option value="public" disabled={!canPublishPublic}>
                  Public — anyone with the link
                </option>
              ) : null}
            </select>
          </Field>

          <Field label="Collection">
            <select
              value={collectionSlug}
              onChange={(e) => setCollectionSlug(e.target.value)}
              className={inputClass}
            >
              <option value="">— No collection —</option>
              {collections.map((c) => (
                <option key={c.slug} value={c.slug}>
                  {c.name}
                </option>
              ))}
            </select>
          </Field>

          <Field label="Tags">
            {tags.length === 0 ? (
              <p className="text-[12px] text-fg-subtle">
                No tags yet. Create tags on the Tags page, then come back.
              </p>
            ) : (
              <div className="flex max-h-[280px] flex-wrap gap-1.5 overflow-y-auto rounded-sm border border-border bg-canvas p-2">
                {tags.map((tag) => {
                  const active = selectedTags.includes(tag.slug);
                  return (
                    <button
                      key={tag.slug}
                      type="button"
                      onClick={() => toggleTag(tag.slug)}
                      className={cn(
                        "inline-flex h-[22px] items-center rounded-full border px-2 text-[11.5px] font-medium transition-colors",
                        active
                          ? "border-[color:var(--accent)] bg-[color-mix(in_oklab,var(--accent)_12%,transparent)] text-[color:var(--accent)]"
                          : "border-border text-fg-subtle hover:border-fg-subtle hover:text-fg",
                      )}
                    >
                      {tag.name}
                    </button>
                  );
                })}
              </div>
            )}
          </Field>
        </aside>

        {error ? (
          <div className="lg:col-span-2 rounded-lg border border-danger/40 bg-danger/10 px-3 py-2 text-[13px] text-danger-fg">
            {error}
          </div>
        ) : null}

        <div className="lg:col-span-2 flex items-center justify-end gap-2">
          <Button
            type="button"
            variant="outline"
            onClick={() => router.back()}
            disabled={pending}
          >
            Cancel
          </Button>
          <Button type="submit" disabled={pending}>
            {pending ? "Saving…" : snippet ? "Save changes" : "Create snippet"}
          </Button>
        </div>
      </form>
    </div>
  );
}

function FileEditor({
  index,
  file,
  onChange,
  onRemove,
}: {
  index: number;
  file: DraftFile;
  onChange: (patch: Partial<SnippetFileInput>) => void;
  onRemove: (() => void) | null;
}) {
  return (
    <div className="overflow-hidden rounded-xl border border-border bg-surface">
      <div className="flex items-center gap-2 border-b border-border/70 px-3 py-2">
        <span className="shrink-0 text-[11px] tabular-nums text-fg-subtle">
          #{index + 1}
        </span>
        <input
          type="text"
          value={file.name}
          onChange={(e) => onChange({ name: e.target.value })}
          placeholder="file.ps1"
          aria-label={`File ${index + 1} name`}
          className="h-7 flex-1 min-w-0 rounded-sm border border-border bg-canvas px-2 font-mono text-[12.5px] text-fg placeholder:text-fg-subtle focus:border-accent focus:outline-none focus:ring-2 focus:ring-accent-ring/40"
        />
        <select
          value={file.language}
          onChange={(e) => onChange({ language: e.target.value })}
          aria-label={`File ${index + 1} language`}
          className="h-7 rounded-sm border border-border bg-canvas px-1.5 font-mono text-[12px] text-fg"
        >
          {LANGUAGE_OPTIONS.map((l) => (
            <option key={l} value={l}>
              {l}
            </option>
          ))}
        </select>
        {onRemove ? (
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            onClick={onRemove}
            className="text-fg-subtle hover:text-danger-fg"
            aria-label={`Remove file ${index + 1}`}
          >
            <Trash2 size={13} aria-hidden />
          </Button>
        ) : null}
      </div>
      <textarea
        value={file.content}
        onChange={(e) => onChange({ content: e.target.value })}
        rows={10}
        spellCheck={false}
        placeholder="Paste or type code here…"
        className="block w-full resize-y border-0 bg-[#0B1220] px-4 py-3 font-mono text-[13px] leading-[22px] text-[#E6EDF7] placeholder:text-white/30 focus:outline-none focus:ring-2 focus:ring-inset focus:ring-accent-ring/40"
      />
    </div>
  );
}

function Field({
  label,
  children,
  required,
  hint,
}: {
  label: string;
  children: React.ReactNode;
  required?: boolean;
  hint?: string;
}) {
  return (
    <label className="block">
      <span className="mb-1 flex items-center gap-1 text-[12px] font-semibold uppercase tracking-[0.06em] text-fg-subtle">
        {label}
        {required ? <span className="text-danger-fg">*</span> : null}
      </span>
      {children}
      {hint ? <p className="mt-1 text-[11.5px] text-fg-subtle">{hint}</p> : null}
    </label>
  );
}

const inputClass =
  "block h-9 w-full rounded-sm border border-border bg-canvas px-2.5 text-[13.5px] text-fg placeholder:text-fg-subtle focus:border-accent focus:outline-none focus:ring-2 focus:ring-accent-ring/40";
