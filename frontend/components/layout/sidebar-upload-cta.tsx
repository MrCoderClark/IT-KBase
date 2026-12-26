import Link from "next/link";

/** Import card pinned to the bottom of the sidebar. */
export function SidebarUploadCta() {
  return (
    <div className="rounded-lg bg-[#17233F] p-4">
      <div className="text-[14px] leading-5 font-semibold text-white">Import a document</div>
      <p className="mt-1 text-[13px] leading-5 text-sidebar-fg">Turn a Word file or PDF into a draft article.</p>
      <Link
        href="/import"
        className="mt-3 inline-flex h-9 w-full items-center justify-center rounded-sm bg-accent text-[14px] font-semibold text-white transition-colors hover:bg-accent-hover"
      >
        Upload file
      </Link>
    </div>
  );
}
