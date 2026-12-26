/** Page heading for lists and admin pages. New lives in the top bar. */
export function ArticleListShell({
  title,
  description,
  action,
  children,
}: {
  title: string;
  description?: string;
  action?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <div className="mx-auto w-full max-w-[1280px] px-4 py-8 md:px-8">
      <div className="mb-6 flex items-end justify-between gap-4">
        <div>
          <h1 className="text-[28px] leading-9 font-bold tracking-tight text-fg">{title}</h1>
          {description ? <p className="mt-1 text-[14px] leading-5 text-fg-muted">{description}</p> : null}
        </div>
        {action ? <div className="flex items-center gap-2">{action}</div> : null}
      </div>
      {children}
    </div>
  );
}
