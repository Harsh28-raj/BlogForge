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
  /** Position among the second-level headings. With `heading` it is how the API names a section. */
  index: number;
  /** The heading as written, markup included, without the leading "## ". */
  heading: string;
  /** The heading as people read it. */
  label: string;
  start: number;
  end: number;
  markdown: string;
}

const FENCE = /^ {0,3}(`{3,}|~{3,})(.*)$/;
const HEADING = /^ {0,3}(#{1,6})[ \t]+(\S.*)$/;

/**
 * Second-level sections: the unit the API can refine. A section runs to the next heading of depth 1 or 2.
 * This reads lines by the same rules as the server, so that both count to the same section.
 */
export function sections(markdown: string): MarkdownSection[] {
  const tops: { depth: number; heading: string; start: number }[] = [];
  let fence = "";
  let start = 0;
  for (const line of markdown.split("\n")) {
    const [, marker = "", rest = ""] = FENCE.exec(line) ?? [];
    if (fence) {
      if (marker[0] === fence[0] && marker.length >= fence.length && !rest.trim()) fence = "";
    } else if (marker && !(marker[0] === "`" && rest.includes("`"))) {
      fence = marker;
    } else {
      const [, hashes = "", text = ""] = HEADING.exec(line) ?? [];
      if (hashes && hashes.length <= 2) tops.push({ depth: hashes.length, heading: text.trimEnd().replace(/[ \t]+#+$/, ""), start });
    }
    start += line.length + 1;
  }
  let index = 0;
  return tops.flatMap(({ depth, heading, start }, i) => {
    if (depth !== 2) return [];
    const end = tops[i + 1]?.start ?? markdown.length;
    return [{ index: index++, heading, label: toString(fromMarkdown(heading)).trim() || heading, start, end, markdown: markdown.slice(start, end).trimEnd() }];
  });
}

/** Finds a section again after the article changed: the same place first, then the only one with that heading. */
export function locateSection(markdown: string, wanted: { index: number; heading: string }): MarkdownSection | undefined {
  const all = sections(markdown);
  if (all[wanted.index]?.heading === wanted.heading) return all[wanted.index];
  const same = all.filter((s) => s.heading === wanted.heading);
  return same.length === 1 ? same[0] : undefined;
}

/** Swaps one section and leaves every other character alone. */
export function replaceSection(markdown: string, section: MarkdownSection, replacement: string): string {
  let text = replacement.trim();
  if (sections(text)[0]?.start !== 0) text = `## ${section.heading}\n\n${text}`;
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
