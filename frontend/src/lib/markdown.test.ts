import { describe, expect, it } from "vitest";
import { countWords, headings, joinTitle, plainText, replaceSection, sections, splitTitle } from "./markdown";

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

describe("replaceSection", () => {
  it("changes only the chosen section", () => {
    const next = replaceSection(ARTICLE, "usage", "## Usage\n\nNew text.");
    expect(next).toBe(ARTICLE.replace("Run it.", "New text."));
    // The fenced "## Usage" must survive.
    expect(next).toContain("~~~md\n## Usage\n~~~");
  });

  it("keeps the next heading separate when replacing in the middle", () => {
    const next = replaceSection(ARTICLE, "setup", "## Setup\n\nShort.\n\n");
    expect(next).toBe("# Title\n\nIntro.\n\n## Setup\n\nShort.\n\n## Usage\n\nRun it.\n");
  });

  it("restores a heading that the rewrite left out", () => {
    expect(replaceSection("## A\n\nold\n", "a", "new")).toBe("## A\n\nnew\n");
  });

  it("treats dollar signs as text", () => {
    expect(replaceSection("## A\n\nold\n", "a", "## A\n\nCosts $1 and $& more")).toContain("Costs $1 and $& more");
  });

  it("can target the second of two equal headings", () => {
    expect(replaceSection("## A\n\none\n\n## A\n\ntwo\n", "a-1", "## A\n\nthree")).toBe("## A\n\none\n\n## A\n\nthree\n");
  });

  it("throws when the section is gone", () => {
    expect(() => replaceSection(ARTICLE, "nope", "x")).toThrow(/no longer/);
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
