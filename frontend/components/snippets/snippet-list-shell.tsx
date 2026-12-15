import Link from "next/link";
import { Plus } from "lucide-react";

export function SnippetListShell({
  title,
  description,
  createHref,
  createLabel = "New Snippet",
  showCreate = true,
  action,
  children,
}: {
  title: string;
  description: string;
  createHref?: string;
  createLabel?: string;
  showCreate?: boolean;
  action?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <div className="mx-auto w-full max-w-[1200px] px-6 py-5">
      <div className="mb-4 flex items-end justify-between gap-4">
        <div>
          <h1 className="text-[22px] leading-7 font-bold tracking-tight text-fg">
            {title}
          </h1>
          <p className="mt-0.5 text-[13px] text-fg-subtle">{description}</p>
        </div>
        {showCreate || action ? (
          <div className="flex items-center gap-2">
            {action}
            {showCreate && createHref ? (
              <Link
                href={createHref}
                className="inline-flex items-center gap-1.5 rounded-lg bg-accent px-3.5 py-2 text-[13px] font-semibold text-white shadow-sm transition-colors hover:bg-accent-hover"
              >
                <Plus size={15} aria-hidden />
                {createLabel}
              </Link>
            ) : null}
          </div>
        ) : null}
      </div>
      {children}
    </div>
  );
}
