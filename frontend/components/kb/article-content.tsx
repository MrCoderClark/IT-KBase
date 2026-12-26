import type { Article, Block, Section, StepBlock } from "@/lib/types/article";
import { SectionIcon } from "@/components/kb/section-icon";
import { Callout } from "@/components/kb/callout";
import { CodeBlock } from "@/components/kb/code-block";
import { cn } from "@/lib/utils";
import { StepBadge } from "@/components/kb/step-badge";
import { Checklist } from "@/components/kb/checklist";
import { GuidedSteps, type GuidedStep } from "@/components/kb/guided-steps";
import { proseHtml } from "@/lib/kb/prose-html";

/**
 * Main content column — renders every section and its blocks in order.
 *
 * Each section heading gets an `id` matching the TOC anchors and a
 * `scroll-margin-top` so the sticky top bar doesn't cover it.
 */
export function ArticleContent({
  article,
  guided = false,
}: {
  article: Article;
  /** Steps become a checklist with saved progress. Live article pages only. */
  guided?: boolean;
}) {
  return (
    <div className="min-w-0 flex-1" data-article-sections>
      {article.sections.filter((section) => section.blocks.length > 0).map((section) => (
        <SectionRenderer
          key={section.id}
          section={section}
          guidedKey={guided && section.kind === "steps" ? `${article.id}:${article.version}` : undefined}
        />
      ))}
    </div>
  );
}

/** Each step owns the code, images, and notes that follow it. */
function groupSteps(blocks: Block[]): { intro: Block[]; steps: GuidedStep[] } {
  const intro: Block[] = [];
  const groups: { step: StepBlock; rest: Block[] }[] = [];
  for (const block of blocks) {
    if (block.kind === "step") groups.push({ step: block, rest: [] });
    else (groups.at(-1)?.rest ?? intro).push(block);
  }
  return {
    intro,
    steps: groups.map(({ step, rest }) => ({
      id: step.id,
      guide: { stepNumber: step.stepNumber, title: step.title, content: step.content },
      body: (
        <>
          {step.content ? <Prose html={step.content} /> : null}
          {rest.map((block) => (
            <BlockRenderer key={block.id} block={block} />
          ))}
        </>
      ),
    })),
  };
}

function Prose({ html, className }: { html: string; className?: string }) {
  return (
    <div
      className={cn("article-prose text-[15px] leading-6 text-fg", className)}
      dangerouslySetInnerHTML={{ __html: proseHtml(html) }}
    />
  );
}

function SectionRenderer({ section, guidedKey }: { section: Section; guidedKey?: string }) {
  const isSteps = section.kind === "steps";
  const guided = guidedKey ? groupSteps(section.blocks) : null;
  const blocks = guided && guided.steps.length > 0 ? guided.intro : section.blocks;

  return (
    <section className="mb-10" aria-labelledby={`heading-${section.id}`}>
      {/* Section heading with icon tile */}
      <div
        id={section.id}
        className="mb-5 flex items-center gap-3"
        style={{ scrollMarginTop: 96 }}
      >
        <SectionIcon kind={section.kind} />
        <h2
          id={`heading-${section.id}`}
          className="text-[20px] leading-7 font-semibold text-fg"
        >
          {section.title}
        </h2>
      </div>

      {/* Blocks */}
      <div className="flex flex-col gap-4">
        {blocks.map((block) => (
          <BlockRenderer
            key={block.id}
            block={block}
            indentNonStep={isSteps && !guided}
          />
        ))}
        {guidedKey && guided && guided.steps.length > 0 ? (
          <GuidedSteps storageKey={guidedKey} steps={guided.steps} />
        ) : null}
      </div>
    </section>
  );
}

/**
 * @param indentNonStep — when true, non-step blocks (code, prose) are
 *   left-indented by the step badge width (28 + 16 gap = 44px) so they
 *   visually align under step body text rather than the badge.
 */
function BlockRenderer({
  block,
  indentNonStep = false,
}: {
  block: Block;
  indentNonStep?: boolean;
}) {
  const indent = indentNonStep && block.kind !== "step";

  const wrapIndent = (node: React.ReactNode) =>
    indent ? <div className="pl-[44px]">{node}</div> : node;

  switch (block.kind) {
    case "prose":
      return wrapIndent(
        <Prose html={block.content} />,
      );

    case "step":
      return (
        <div className="flex gap-4">
          <StepBadge number={block.stepNumber} className="mt-0.5" />
          <div className="min-w-0 flex-1">
            <h3 className="text-[16px] leading-6 font-semibold text-fg">
              {block.title}
            </h3>
            {block.content && <Prose html={block.content} className="mt-2" />}
          </div>
        </div>
      );

    case "callout":
      return wrapIndent(
        <Callout variant={block.variant} title={block.title}>
          <div className="article-prose" dangerouslySetInnerHTML={{ __html: proseHtml(block.content) }} />
        </Callout>,
      );

    case "code":
      return wrapIndent(
        <CodeBlock code={block.code} language={block.language} />,
      );

    case "checklist":
      return wrapIndent(<Checklist items={block.items} />);

    case "image":
      return wrapIndent(
        <figure>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={block.imageUrl}
            alt={block.imageAlt}
            className="rounded-lg"
          />
        </figure>,
      );

    default:
      return null;
  }
}
