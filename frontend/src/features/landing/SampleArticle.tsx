import { useLayoutEffect, useRef } from "react";
import type { RefObject } from "react";
import { useInView } from "motion/react";

const PLAN = ["Why wall clocks mislead", "Counting events instead of seconds", "Comparing two histories", "When you need something else"];

/** A short piece written by hand for this page. It is labelled so nobody mistakes it for measured output. */
export function SampleArticle() {
  const page = useRef<HTMLElement>(null);
  useSetting(page);
  return (
    <section aria-labelledby="sample" className="border-t border-line px-4 py-16 md:px-10 md:py-24">
      <h2 id="sample" className="font-display text-3xl font-semibold md:text-[2.75rem] md:leading-tight">
        What comes out
      </h2>
      <p className="mt-4 max-w-[60ch] text-lg text-lead">
        A plan, a list of sources and an article with real structure. This excerpt was written for this page to show the format.
      </p>
      <div className="mt-10 grid grid-cols-1 gap-x-12 gap-y-10 lg:grid-cols-[minmax(0,1fr)_19rem]">
        <article ref={page} className="border border-line bg-sheet px-5 py-8 md:px-14 md:py-14">
          <h3 className="max-w-[20ch] font-display text-3xl leading-tight font-semibold md:text-[2.75rem]">How vector clocks order events across servers</h3>
          <div className="article mt-8">
            <h4 className="!mt-0 !text-[1.5rem]">Counting events instead of seconds</h4>
            <p>
              Two servers never agree on the time. Even with a good time service their clocks drift by milliseconds, and a write can land in less
              than that. So instead of asking when something happened, a vector clock asks what each server had already seen.
            </p>
            <p>
              Every server keeps one counter per server. It adds one to its own counter for each event, and merges the counters it receives with
              each message. The idea builds on Lamport's 1978 paper on{" "}
              <a href="https://lamport.azurewebsites.net/pubs/time-clocks.pdf" target="_blank" rel="noopener noreferrer">
                ordering events in a distributed system
              </a>
              .
            </p>
            {/* The scroll area needs to be reachable by keyboard. */}
            {/* eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex */}
            <pre tabIndex={0} aria-label="Python code">
              <code>
                {`def merge(mine, theirs):\n    return {node: max(mine.get(node, 0), theirs.get(node, 0))\n            for node in mine.keys() | theirs.keys()}`}
              </code>
            </pre>
            <p>If neither clock is ahead of the other in every position, the two events were concurrent, and your application has to decide what that means.</p>
          </div>
        </article>
        <aside className="space-y-8 text-[0.9375rem]" aria-label="What comes with the article">
          <div>
            <h3 className="text-base font-semibold">The plan it followed</h3>
            <ol className="mt-2 border-t border-line">
              {PLAN.map((title) => (
                <li key={title} className="border-b border-line py-2.5">
                  {title}
                </li>
              ))}
            </ol>
          </div>
          <div>
            <h3 className="text-base font-semibold">A source it cites</h3>
            <p className="mt-2 border-t border-line pt-2.5">Time, Clocks, and the Ordering of Events in a Distributed System</p>
            <p className="text-lead">Leslie Lamport, July 1978</p>
          </div>
          <div>
            <h3 className="text-base font-semibold">What the SEO check looks at</h3>
            <p className="mt-2 border-t border-line pt-2.5">Title and description length, heading structure, keywords, links, image alt text and how easy it is to read.</p>
          </div>
        </aside>
      </div>
    </section>
  );
}

/**
 * Sets the article line by line when it comes into view. Each block is uncovered in as many steps as
 * it has lines, one block after the other. Text stays in the document the whole time.
 */
function useSetting(page: RefObject<HTMLElement | null>) {
  const seen = useInView(page, { once: true, amount: 0.25 });
  useLayoutEffect(() => {
    const blocks = page.current?.querySelectorAll<HTMLElement>(":scope > h3, .article > *") ?? [];
    let before = 0;
    for (const block of blocks) {
      const lines = Math.max(1, Math.round(block.offsetHeight / parseFloat(getComputedStyle(block).lineHeight)) || 1);
      block.style.setProperty("--lines", String(lines));
      block.style.setProperty("--before", String(before));
      block.classList.add("setting");
      block.dataset.seen = String(seen);
      before += lines;
    }
  }, [page, seen]);
}
