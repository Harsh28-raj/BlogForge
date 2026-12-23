import { describe, expect, it } from "vitest";
import { countWords, headings, joinTitle, locateSection, plainText, replaceSection, sections, splitTitle } from "./markdown";

const ARTICLE = `# Title

Intro.

## Setup

\`\`\`bash
## not a heading
echo hi
\`\`\`

### Detail

More.

~~~md
## Usage
~~~

## Usage

Run it.
`;

describe("sections", () => {
  it("ignores headings inside code fences and keeps sub-headings with their section", () => {
    const found = sections(ARTICLE);
    expect(found.map((s) => s.heading)).toEqual(["Setup", "Usage"]);
    expect(found[0]!.markdown).toContain("### Detail");
    expect(found[0]!.markdown).toContain("## not a heading");
    expect(found[1]!.markdown).toBe("## Usage\n\nRun it.");
  });

  it("gives repeated headings different ids", () => {
    expect(headings("## Same\n\n## Same").map((h) => h.id)).toEqual(["same", "same-1"]);
  });
});

const replace = (markdown: string, index: number, text: string) => replaceSection(markdown, sections(markdown)[index]!, text);

describe("replaceSection", () => {
  it("changes only the chosen section", () => {
    const next = replace(ARTICLE, 1, "## Usage\n\nNew text.");
    expect(next).toBe(ARTICLE.replace("Run it.", "New text."));
    // The fenced "## Usage" must survive.
    expect(next).toContain("~~~md\n## Usage\n~~~");
  });

  it("keeps the next heading separate when replacing in the middle", () => {
    const next = replace(ARTICLE, 0, "## Setup\n\nShort.\n\n");
    expect(next).toBe("# Title\n\nIntro.\n\n## Setup\n\nShort.\n\n## Usage\n\nRun it.\n");
  });

  it("restores a heading that the rewrite left out, with its markup", () => {
    expect(replace("## Use `npm ci` *now* ##\n\nold\n", 0, "new")).toBe("## Use `npm ci` *now*\n\nnew\n");
  });

  it("treats dollar signs as text", () => {
    expect(replace("## A\n\nold\n", 0, "## A\n\nCosts $1 and $& more")).toContain("Costs $1 and $& more");
  });

  it("can target either of two equal headings", () => {
    const twice = "## A\n\none\n\n## A\n\ntwo\n";
    expect(replace(twice, 0, "## A\n\nnew")).toBe("## A\n\nnew\n\n## A\n\ntwo\n");
    expect(replace(twice, 1, "## A\n\nnew")).toBe("## A\n\none\n\n## A\n\nnew\n");
  });
});

describe("naming a section to the server", () => {
  it("sends the heading as written and shows it as read", () => {
    const [section] = sections("## Use `npm ci`, **not** [install](https://x.y)\n\nText");
    expect(section).toMatchObject({ index: 0, heading: "Use `npm ci`, **not** [install](https://x.y)", label: "Use npm ci, not install" });
  });

  it("finds a section that moved, and refuses to guess between equal ones", () => {
    expect(locateSection("## New\n\n## B\n\nx", { index: 0, heading: "B" })?.index).toBe(1);
    expect(locateSection("## New\n\n## A\n\n## A", { index: 0, heading: "A" })).toBeUndefined();
    expect(locateSection("## A\n\n## A", { index: 1, heading: "A" })?.index).toBe(1);
  });
});

describe("title and text helpers", () => {
  it("splits and joins the title line", () => {
    const { title, body } = splitTitle(ARTICLE);
    expect(title).toBe("Title");
    expect(body.startsWith("Intro.")).toBe(true);
    expect(joinTitle("Title", body)).toBe(ARTICLE);
    expect(splitTitle("Intro\n\n# Later")).toEqual({ title: null, body: "Intro\n\n# Later" });
  });

  it("turns half-written Markdown into readable text", () => {
    expect(plainText("## Head\n\nSome **bold** [link](https://x.y) and `code`\n\n```py\nx = 1")).toBe("Some bold link and code\nx = 1");
    expect(countWords("## Head\n\nIt's two words")).toBe(3);
  });
});
