import type { CSSProperties } from "react";
import { ButtonLink } from "@/components/ui/Button";
import { ServerNotice } from "@/components/layout/ServerNotice";
import { ThemeToggle } from "@/components/layout/ThemeToggle";
import { Wordmark } from "@/components/layout/Wordmark";
import { usePageTitle } from "@/lib/page";
import { SampleArticle } from "./SampleArticle";
import { TopicForm } from "./TopicForm";

const HEADLINE = ["One topic in,", "a researched", "article out."];

const BEFORE = [
  { name: "Routing", text: "Decides whether the topic needs current sources, some sources, or none at all, and says why." },
  { name: "Research", text: "Searches the web when it is needed and keeps the title, date and link of each source it will use." },
  { name: "Planning", text: "Sets the title, the reader and the tone, then splits the article into sections with a goal and a length for each." },
];
const AFTER = [
  { name: "Editing", text: "Joins the sections in order and works out where an image would help." },
  { name: "Images", text: "Draws those images and places them with a caption and alt text." },
  { name: "SEO check", text: "Scores the finished article with fixed rules, not a model, and lists what to fix." },
];
const EXPORTS = [
  { name: "Markdown", text: "For a static site or a Git repository" },
  { name: "HTML", text: "One file, ready to open or upload" },
  { name: "Word", text: "For editors who review in documents" },
  { name: "ZIP", text: "The Markdown with every image beside it" },
  { name: "PDF", text: "Through your browser's print dialog" },
  { name: "Clipboard", text: "As Markdown, or as rich text for a CMS" },
];

export function Landing() {
  usePageTitle("Turn a topic into a researched article");
  return (
    <>
      <header className="flex h-16 items-center justify-between px-4 md:px-10">
        <Wordmark />
        <nav aria-label="Main" className="flex items-center gap-1">
          <ThemeToggle />
          <ButtonLink to="/app" variant="ghost">
            Library
          </ButtonLink>
        </nav>
      </header>
      <ServerNotice />
      <main id="main">
        <section className="grid grid-cols-1 gap-x-14 gap-y-10 px-4 pt-6 pb-16 md:px-10 md:pt-12 md:pb-24 lg:grid-cols-[minmax(0,7fr)_minmax(22rem,5fr)] lg:items-end">
          <h1 className="font-display text-[clamp(2.75rem,8.2vw,7.5rem)] leading-none font-semibold tracking-[-0.025em]">
            {HEADLINE.map((line, i) => (
              <span
                key={line}
                className="slug cast-line mb-[0.09em] block w-fit pt-[0.1em] pr-[0.35em] pb-[0.2em] pl-[0.3em]"
                style={{ "--i": i } as CSSProperties}
              >
                {line}{" "}
              </span>
            ))}
          </h1>
          <TopicForm />
        </section>

        <section aria-labelledby="how" className="border-t border-line bg-sheet px-4 py-16 md:px-10 md:py-24">
          <h2 id="how" className="max-w-[22ch] font-display text-3xl font-semibold md:text-[2.75rem] md:leading-tight">
            Sections are written side by side
          </h2>
          <p className="mt-4 max-w-[60ch] text-lg text-lead">
            A run has seven stages. You watch all of them, and you can stop at any point and keep what is already written.
          </p>
          <ol className="mt-10 border-t border-line">
            {BEFORE.map((stage) => (
              <StageRow key={stage.name} {...stage} />
            ))}
            <li className="grid grid-cols-1 gap-x-10 gap-y-4 border-b border-line py-8 md:grid-cols-[14rem_minmax(0,1fr)]">
              <h3 className="font-display text-2xl font-semibold">Writing</h3>
              <div>
                <p className="max-w-[60ch]">
                  Gives each section to its own agent. Several write at once and finish in any order, which is much faster than writing from top to
                  bottom.
                </p>
                <ParallelDiagram />
              </div>
            </li>
            {AFTER.map((stage) => (
              <StageRow key={stage.name} {...stage} />
            ))}
          </ol>
        </section>

        <SampleArticle />

        <section aria-labelledby="export" className="border-t border-line bg-sheet px-4 py-16 md:px-10 md:py-24">
          <div className="grid grid-cols-1 gap-x-14 gap-y-8 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]">
            <div>
              <h2 id="export" className="font-display text-3xl font-semibold md:text-[2.75rem] md:leading-tight">
                Take it anywhere
              </h2>
              <p className="mt-4 max-w-[46ch] text-lg text-lead">
                Edit the article in place, ask for one section to be rewritten, compare the two versions, then export.
              </p>
            </div>
            <dl className="border-t border-line">
              {EXPORTS.map(({ name, text }) => (
                <div key={name} className="grid grid-cols-1 gap-x-6 border-b border-line py-3.5 sm:grid-cols-[10rem_1fr]">
                  <dt className="font-semibold">{name}</dt>
                  <dd className="text-lead">{text}</dd>
                </div>
              ))}
            </dl>
          </div>
        </section>

        <section className="px-4 py-16 md:px-10 md:py-24">
          <h2 className="max-w-[18ch] font-display text-4xl font-semibold md:text-6xl">Bring a topic you would have to research anyway</h2>
          <p className="mt-4 max-w-[56ch] text-lg text-lead">Read the result as you would read a colleague's draft. Check the sources, then publish.</p>
          <ButtonLink to="/app/new" variant="primary" className="mt-8 px-6">
            Write blog
          </ButtonLink>
        </section>
      </main>
      <footer className="flex flex-wrap items-center justify-between gap-x-8 gap-y-2 border-t border-line px-4 py-6 text-[0.9375rem] text-lead md:px-10">
        <p>BlogForge writes drafts. Check facts before you publish them.</p>
        <nav aria-label="Footer" className="flex gap-6">
          {[
            ["/app", "Library"],
            ["/app/insights", "Insights"],
            ["/app/settings", "Settings"],
          ].map(([to, label]) => (
            <ButtonLink key={to} to={to!} variant="ghost" className="px-0 font-medium">
              {label}
            </ButtonLink>
          ))}
        </nav>
      </footer>
    </>
  );
}

function StageRow({ name, text }: { name: string; text: string }) {
  return (
    <li className="grid grid-cols-1 gap-x-10 gap-y-1 border-b border-line py-5 md:grid-cols-[14rem_minmax(0,1fr)]">
      <h3 className="font-display text-2xl font-semibold">{name}</h3>
      <p className="max-w-[60ch] md:pt-1">{text}</p>
    </li>
  );
}

/* Start and end of each bar as a share of the stage. Illustrative, and captioned as such. */
const LANES = [
  { name: "Introduction", width: 52 },
  { name: "How it works", width: 88 },
  { name: "A worked example", width: 100 },
  { name: "Trade-offs", width: 74 },
  { name: "What to do next", width: 61 },
];

function ParallelDiagram() {
  return (
    <figure className="mt-6 max-w-3xl">
      <div className="space-y-1.5" role="img" aria-label="Five sections drawn as bars that all start at the same moment and end at different times.">
        {LANES.map(({ name, width }) => (
          <div key={name} className="slug flex h-9 items-center pl-5 text-[0.9375rem] font-medium" style={{ width: `${width}%` }}>
            {name}
          </div>
        ))}
      </div>
      <figcaption className="mt-3 text-sm text-lead">An example of five sections. The next stage starts when the longest one is done.</figcaption>
    </figure>
  );
}
