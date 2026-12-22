import GithubSlugger from "github-slugger";
import { fromMarkdown } from "mdast-util-from-markdown";
import { toString } from "mdast-util-to-string";

export interface Heading {
  depth: number;
  text: string;
  id: string;
  /** Character offsets of the heading line itself. */
  start: number;
  end: number;
}

/**
 * Headings as a Markdown parser sees them, so a "## comment" inside a code fence is never mistaken
 * for one. Ids match those that `rehypeHeadingIds` puts on the rendered article.
 */
export function headings(markdown: string): Heading[] {
  const slugger = new GithubSlugger();
  return fromMarkdown(markdown).children.flatMap((node) => {
    if (node.type !== "heading") return [];
    const text = toString(node).trim();
    return [{ depth: node.depth, text, id: slugger.slug(text), start: node.position!.start.offset!, end: node.position!.end.offset! }];
  });
}

export interface MarkdownSection {
  heading: string;
  id: string;
  start: number;
  end: number;
  markdown: string;
}

/** Second-level sections: the unit the API can refine. A section runs to the next heading of depth 1 or 2. */
export function sections(markdown: string): MarkdownSection[] {
  const tops = headings(markdown).filter((h) => h.depth <= 2);
  return tops.flatMap((h, i) => {
    if (h.depth !== 2) return [];
    const end = tops[i + 1]?.start ?? markdown.length;
    return [{ heading: h.text, id: h.id, start: h.start, end, markdown: markdown.slice(h.start, end).trimEnd() }];
  });
}

/** Swaps one section and leaves every other character alone. Throws if that section no longer exists. */
export function replaceSection(markdown: string, id: string, replacement: string): string {
  const section = sections(markdown).find((s) => s.id === id);
  if (!section) throw new Error("That section is no longer in the article.");
  let text = replacement.trim();
  if (headings(text)[0]?.start !== 0) text = `## ${section.heading}\n\n${text}`;
  const tail = markdown.slice(section.end);
  return markdown.slice(0, section.start) + text + (tail ? `\n\n${tail}` : "\n");
}

/** The article's own title line, which the reader shows as the page title instead. */
export function splitTitle(markdown: string): { title: string | null; body: string } {
  const first = headings(markdown)[0];
  if (!first || first.depth !== 1 || markdown.slice(0, first.start).trim()) return { title: null, body: markdown };
  return { title: first.text, body: markdown.slice(first.end).replace(/^\s*\n/, "") };
}
export const joinTitle = (title: string, body: string) => `# ${title.trim()}\n\n${body.replace(/^\s+/, "")}`;

/** Length of the heading line a section starts with, if any. The slug already shows that title. */
export const headingLength = (markdown: string) => /^\s*#{1,6}[^\n]*\n*/.exec(markdown)?.[0].length ?? 0;

/** Readable text for a half-written section, where a real parse would flicker with every token. */
export function plainText(markdown: string): string {
  return markdown
    .replace(/^\s*#{1,6}[^\n]*\n+/, "")
    .replace(/^[ \t]*(```|~~~)[^\n]*$/gm, "")
    .replace(/^[ \t]*\|[-:| \t]*$/gm, "")
    .replace(/^[ \t]*\|.*$/gm, (row) => row.replace(/\|/g, " ").trim())
    .replace(/^#{1,6}[ \t]+/gm, "")
    .replace(/^[ \t]*>[ \t]?/gm, "")
    .replace(/!\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
    .replace(/(\*\*|__|`)/g, "")
    .replace(/\n{2,}/g, "\n");
}

export const countWords = (markdown: string) => plainText(markdown).match(/[\p{L}\p{N}][\p{L}\p{N}'’-]*/gu)?.length ?? 0;
