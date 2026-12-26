"use client";

import { useMemo, useState, useSyncExternalStore, type ReactNode } from "react";
import { Check, ChevronDown } from "lucide-react";
import { ASK_ARTICLE_EVENT } from "@/components/layout/keyboard-shortcuts";
import type { GuideStep } from "@/lib/assistant/troubleshooting";
import { cn } from "@/lib/utils";

export type GuidedStep = { id: string; guide: GuideStep; body: ReactNode };

const STEPS_EVENT = "tb-steps";

function subscribe(onChange: () => void) {
  window.addEventListener("storage", onChange);
  window.addEventListener(STEPS_EVENT, onChange);
  return () => {
    window.removeEventListener("storage", onChange);
    window.removeEventListener(STEPS_EVENT, onChange);
  };
}

function read(key: string): string {
  try {
    return localStorage.getItem(key) ?? "[]";
  } catch {
    return "[]";
  }
}

function parse(raw: string): Set<string> {
  try {
    const ids: unknown = JSON.parse(raw);
    return new Set(Array.isArray(ids) ? ids.map(String) : []);
  } catch {
    return new Set();
  }
}

/**
 * Steps as a checklist: the next unfinished step is open, the rest collapse to
 * their titles. Progress stays in this browser, per article version, so a
 * reboot halfway through a fix does not lose the place. Print shows every step.
 */
export function GuidedSteps({ storageKey, steps }: { storageKey: string; steps: GuidedStep[] }) {
  const key = `tb-steps:${storageKey}`;
  const raw = useSyncExternalStore(subscribe, () => read(key), () => "[]");
  const done = useMemo(() => parse(raw), [raw]);
  const [toggled, setToggled] = useState<Record<string, boolean>>({});
  const [showAll, setShowAll] = useState(false);

  const doneCount = steps.filter((step) => done.has(step.id)).length;
  const currentId = steps.find((step) => !done.has(step.id))?.id;

  function save(next: Set<string>) {
    try {
      localStorage.setItem(key, JSON.stringify([...next]));
    } catch {
      return;
    }
    window.dispatchEvent(new Event(STEPS_EVENT));
    setToggled({});
  }

  function toggleDone(id: string) {
    const next = new Set(done);
    if (!next.delete(id)) next.add(id);
    save(next);
    const following = steps.find((step) => !next.has(step.id));
    if (following) document.getElementById(`step-${following.id}`)?.focus();
  }

  return (
    <div>
      <div className="mb-4 flex min-h-6 items-center gap-4 text-[13px] leading-5 text-fg-muted print:hidden">
        <p aria-live="polite" className="tabular-nums">
          {doneCount === steps.length ? "All steps done" : `${doneCount} of ${steps.length} steps done`}
        </p>
        <button
          type="button"
          onClick={() => setShowAll((value) => !value)}
          aria-pressed={showAll}
          className="ml-auto min-h-6 font-medium text-accent hover:underline"
        >
          {showAll ? "Show one at a time" : "Show all steps"}
        </button>
        {doneCount > 0 ? (
          <button
            type="button"
            onClick={() => save(new Set())}
            className="min-h-6 font-medium text-accent hover:underline"
          >
            Start over
          </button>
        ) : null}
      </div>

      <ol>
        {steps.map((step, index) => {
          const isDone = done.has(step.id);
          const isCurrent = step.id === currentId;
          const open = showAll || (toggled[step.id] ?? isCurrent);
          const title = step.guide.title || `Step ${step.guide.stepNumber}`;
          return (
            <li key={step.id} className="relative grid grid-cols-[32px_minmax(0,1fr)] gap-4 pb-6 last:pb-0">
              {index < steps.length - 1 ? (
                <span
                  aria-hidden
                  className={cn("absolute top-8 bottom-0 left-[15px] w-0.5", isDone ? "bg-success" : "bg-border-strong")}
                />
              ) : null}
              <span
                aria-hidden
                className={cn(
                  "inline-flex size-8 items-center justify-center rounded-full border-2 text-[14px] font-semibold tabular-nums",
                  isDone
                    ? "border-[#047857] bg-[#047857] text-white"
                    : isCurrent
                      ? "border-accent bg-accent text-white"
                      : "border-border-strong bg-surface text-fg-muted",
                )}
              >
                {isDone ? <Check size={16} /> : step.guide.stepNumber}
              </span>

              <div
                className={cn(
                  "min-w-0",
                  open && "-mt-2 rounded-lg border border-border-strong bg-surface p-5 shadow-md print:border-0 print:p-0 print:shadow-none",
                )}
              >
                <h3 className="text-[16px] leading-6 font-semibold text-fg">
                  <button
                    id={`step-${step.id}`}
                    type="button"
                    aria-expanded={open}
                    aria-controls={`step-body-${step.id}`}
                    onClick={() => setToggled((value) => ({ ...value, [step.id]: !open }))}
                    disabled={showAll}
                    className="flex min-h-8 w-full items-center justify-between gap-3 text-left"
                  >
                    <span>
                      {title}
                      {isDone ? <span className="sr-only"> (done)</span> : null}
                    </span>
                    {showAll ? null : (
                      <ChevronDown
                        size={16}
                        aria-hidden
                        className={cn("shrink-0 text-fg-subtle transition-transform print:hidden", open && "rotate-180")}
                      />
                    )}
                  </button>
                </h3>
                <div id={`step-body-${step.id}`} className={cn(!open && "hidden print:block")}>
                  <div className="mt-2 flex flex-col gap-4">{step.body}</div>
                  <div className="mt-5 flex flex-wrap gap-2 print:hidden">
                    <button
                      type="button"
                      onClick={() => toggleDone(step.id)}
                      className={cn(
                        "inline-flex h-9 items-center rounded-sm px-3.5 text-[14px] font-semibold transition-colors",
                        isDone
                          ? "border border-border-strong bg-surface text-fg hover:bg-surface-muted"
                          : "bg-accent text-white hover:bg-accent-hover",
                      )}
                    >
                      {isDone ? "Mark not done" : "Mark done"}
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        window.dispatchEvent(new CustomEvent<GuideStep>(ASK_ARTICLE_EVENT, { detail: step.guide }))
                      }
                      className="inline-flex h-9 items-center rounded-sm border border-border-strong bg-surface px-3.5 text-[14px] font-semibold text-fg transition-colors hover:bg-surface-muted"
                    >
                      It didn&rsquo;t work
                    </button>
                  </div>
                </div>
              </div>
            </li>
          );
        })}
      </ol>
    </div>
  );
}
