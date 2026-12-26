const BULLET = /^\s*[-*•]\s+/;
const NUMBERED = /^\s*(\d+)[.)]\s+/;
/** Anything beyond paragraphs and inline marks already has real structure. */
const STRUCTURED = /<(?!\/?(?:p|br|strong|em|b|i|code|a)\b)/i;

function inlineMarks(line: string): string {
  if (/<code\b/i.test(line)) return line;
  return line
    .replace(/`([^`<]+)`/g, "<code>$1</code>")
    .replace(/\*\*([^*<]+)\*\*/g, "<strong>$1</strong>");
}

/**
 * Imported drafts can hold Markdown inside plain paragraphs, which readers saw
 * as literal dashes and backticks. Rewraps those lines as lists and code.
 * Only moves existing markup, so it adds no new HTML from the author's text.
 */
export function proseHtml(html: string): string {
  if (!/`|\*\*|(?:^|>|\n)\s*(?:[-*•]|\d+[.)])\s/.test(html) || STRUCTURED.test(html)) return html;

  const out: string[] = [];
  let list = null as { tag: "ul" | "ol"; start: number; items: string[] } | null;
  const closeList = () => {
    if (!list) return;
    const start = list.tag === "ol" && list.start !== 1 ? ` start="${list.start}"` : "";
    out.push(`<${list.tag}${start}>${list.items.map((item) => `<li>${item}</li>`).join("")}</${list.tag}>`);
    list = null;
  };

  for (const paragraph of html.split(/<\/p>\s*(?:<p>)?|<p>/i)) {
    let text: string[] = [];
    const closeText = () => {
      if (text.length > 0) out.push(`<p>${text.join("<br>")}</p>`);
      text = [];
    };
    for (const line of paragraph.split(/<br\s*\/?>|\n/i)) {
      if (!line.trim()) continue;
      const numbered = NUMBERED.exec(line);
      const tag = BULLET.test(line) ? "ul" : numbered ? "ol" : null;
      if (!tag) {
        closeList();
        text.push(inlineMarks(line.trim()));
        continue;
      }
      closeText();
      if (list?.tag !== tag) closeList();
      list ??= { tag, start: Number(numbered?.[1] ?? 1), items: [] };
      list.items.push(inlineMarks(line.replace(tag === "ul" ? BULLET : NUMBERED, "").trim()));
    }
    closeText();
  }
  closeList();
  return out.join("");
}
