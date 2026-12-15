"use client";

import { useCallback, useState } from "react";
import { Check, Copy } from "lucide-react";

/** Small client island — keeps the code `<pre>` on the server. */
export function CodeBlockCopy({ code }: { code: string }) {
  const [copied, setCopied] = useState(false);

  const handleCopy = useCallback(async () => {
    try {
      await navigator.clipboard.writeText(code);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      /* clipboard API unavailable in some contexts */
    }
  }, [code]);

  return (
    <button
      type="button"
      aria-label={copied ? "Copied" : "Copy code"}
      onClick={handleCopy}
      className="absolute top-2 right-2 inline-flex h-7 items-center gap-1.5 rounded-md border border-white/15 bg-[#182238] px-2 text-[11px] font-semibold uppercase tracking-[0.04em] text-white/90 shadow-[0_2px_8px_rgba(0,0,0,0.55)] transition-colors hover:border-white/30 hover:bg-[#223052] hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/40"
    >
      {copied ? (
        <>
          <Check size={13} aria-hidden /> Copied
        </>
      ) : (
        <>
          <Copy size={13} aria-hidden /> Copy
        </>
      )}
    </button>
  );
}
