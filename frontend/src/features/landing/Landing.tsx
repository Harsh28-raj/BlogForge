import "@/styles/landing.css";
import { ButtonLink } from "@/components/ui/Button";
import { ServerNotice } from "@/components/layout/ServerNotice";
import { SkipLink } from "@/components/layout/SkipLink";
import { ThemeToggle } from "@/components/layout/ThemeToggle";
import { Wordmark } from "@/components/layout/Wordmark";
import { usePageTitle } from "@/lib/page";
import { Hero } from "./Hero";
import { Pipeline } from "./Pipeline";
import { SampleArticle } from "./SampleArticle";
import { TopicForm } from "./TopicForm";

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
      <SkipLink />
      <header className="flex min-h-16 flex-wrap items-center justify-between px-4 md:px-10">
        <Wordmark />
        <nav aria-label="Main" className="flex items-center gap-1">
          <ThemeToggle />
          <ButtonLink to="/app" variant="ghost">
            Library
          </ButtonLink>
        </nav>
      </header>
      <ServerNotice />
      <main id="main" tabIndex={-1}>
        <section className="grid grid-cols-1 gap-x-14 gap-y-10 px-4 pt-6 pb-16 md:px-10 md:pt-12 md:pb-24 lg:grid-cols-[minmax(0,7fr)_minmax(22rem,5fr)] lg:items-end">
          <Hero />
          <TopicForm />
        </section>

        <Pipeline />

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
        <nav aria-label="Footer" className="flex flex-wrap gap-x-6">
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
