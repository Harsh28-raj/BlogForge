import { memo, useEffect, useRef } from "react";
import type { CSSProperties } from "react";
import { BookOpen, Check, Clock, CircleSlash, Flame } from "lucide-react";
import * as m from "motion/react-m";
import type { Section } from "@/lib/api/types";
import { cx } from "@/lib/cx";
import { countWords, headingLength, plainText } from "@/lib/markdown";
import { SPRING, STAGGER } from "@/lib/motion";
import type { HotChunk } from "@/lib/run-state";
import { headingName } from "@/lib/view-transition";

interface SlugProps {
  section: Section;
  hot: HotChunk[] | undefined;
  target: number | undefined;
  /** What the plan wants from this section. Shown while the metal is still cold. */
  goal: string | undefined;
  running: boolean;
  index: number;
  /** The plan arrived while we were watching, so the slugs fall into the frame. */
  drop: boolean;
  /** The frame is coming apart: titles take the names that carry them into the article. */
  leaving: boolean;
  onRead: (section: Section) => void;
  /** Called with the element at the moment its section is finished. */
  onSet: (element: HTMLElement) => void;
}

/** Only the end of a long section is visible, so only the end is worth parsing on every frame. */
const TAIL = 1400;
/** Close enough for a number that changes ten times a second. */
const roughWords = (markdown: string) => markdown.split(/\s+/).length - 1;
const NONE: HotChunk[] = [];

export const Slug = memo(function Slug({ section, hot = NONE, target, goal, running, index, drop, leaving, onRead, onSet }: SlugProps) {
  const { state, markdown, title } = section;
  const heat = state === "done" ? "cool" : !running && markdown ? "dead" : state === "writing" && running ? "hot" : "cold";
  const writing = heat === "hot";
  const label = { cool: "Set", hot: "Writing", cold: running ? "Waiting" : "Not written", dead: "Stopped" }[heat];
  const Icon = { cool: Check, hot: Flame, cold: running ? Clock : CircleSlash, dead: CircleSlash }[heat];

  // Heading text can sit in both parts, so it is measured on the whole and cut from each.
  const skip = headingLength(markdown);
  const hotLength = hot.reduce((sum, chunk) => sum + chunk.text.length, 0);
  const hotStart = markdown.length - hotLength;
  const settled = markdown.slice(Math.min(skip, hotStart), hotStart);
  let offset = hotStart;
  const fresh = hot.flatMap((chunk) => {
    const from = Math.max(0, skip - offset);
    offset += chunk.text.length;
    const text = chunk.text.slice(from).replace(/[*`#|]/g, "").replace(/\n{2,}/g, "\n");
    return text ? [{ id: chunk.id, text }] : [];
  });
  const visible = writing ? settled.slice(-TAIL) : settled.slice(0, TAIL);
  const words = state === "done" ? section.word_count : writing ? roughWords(markdown) : countWords(markdown);
  const long = markdown.length > 260;

  const element = useRef<HTMLElement>(null);
  const previous = useRef(heat);
  useEffect(() => {
    if (previous.current === "hot" && heat === "cool" && element.current) onSet(element.current);
    previous.current = heat;
  }, [heat, onSet]);

  const loose = heat === "cold" || heat === "hot";
  return (
    <m.article
      ref={element}
      initial={drop ? { opacity: 0, y: -110, rotate: index % 2 ? 1.6 : -1.6 } : false}
      // An unset slug stands slightly proud of the page and is pushed home when it locks.
      animate={{ opacity: 1, y: 0, rotate: 0, x: loose ? 6 : 0 }}
      transition={{ ...SPRING.drop, delay: drop ? index * STAGGER.slug : 0, opacity: { duration: 0.12, delay: drop ? index * STAGGER.slug : 0 }, x: { ...SPRING.lock, delay: heat === "cool" ? 0.12 : 0 } }}
      aria-label={`${title}. ${label}`}
      data-heat={heat}
      className="slug flex min-h-36 flex-col px-4 py-3 pl-5 md:flex-[var(--share)_1_0]"
      style={{ "--share": Math.max(target ?? 200, 120) } as CSSProperties}
    >
      <span aria-hidden className="slug-heat" />
      <header className="flex items-start justify-between gap-3">
        <h2
          className="w-fit font-semibold leading-snug"
          style={leaving ? { viewTransitionName: headingName(index), viewTransitionClass: "slug-heading" } : undefined}
        >
          {title}
        </h2>
        <span className={cx("mt-0.5 inline-flex shrink-0 items-center gap-1 text-sm font-medium cools", heat === "cool" && "text-cooled")}>
          <Icon aria-hidden className="size-3.5" />
          {label}
        </span>
      </header>
      {/* Reversed so that long text stays pinned to its newest line without scripted scrolling. */}
      <div
        // Token streams are far too fast to read aloud. Stage changes are announced instead.
        aria-hidden={writing || undefined}
        className={cx("mt-1.5 flex h-24 min-h-0 flex-auto overflow-hidden text-[0.9375rem] leading-6 md:h-0", writing ? "flex-col-reverse" : "flex-col")}
        style={long ? { maskImage: `linear-gradient(to ${writing ? "top" : "bottom"}, black calc(100% - 1.75rem), transparent)` } : undefined}
      >
        <p key={writing ? "live" : "set"} className={cx("whitespace-pre-line", writing ? "mb-auto" : heat === "cool" ? "set-text" : heat === "cold" && "text-lead")}>
          {heat === "cold" ? goal : plainText(visible)}
          {fresh.map((chunk) => (
            <span key={chunk.id} className="hot-text">
              {chunk.text}
            </span>
          ))}
        </p>
      </div>
      <footer className="mt-1.5 flex min-h-6 items-center justify-between gap-3 text-sm">
        <span className={cx("cools tabular-nums", heat === "cool" && "text-lead")}>
          {words > 0 ? `${words}${target && state !== "done" ? ` of about ${target}` : ""} words` : target ? `About ${target} words` : ""}
        </span>
        {!writing && markdown && (
          <button
            type="button"
            className="relative -my-1 inline-flex min-h-8 items-center gap-1.5 font-medium underline decoration-control underline-offset-4 after:absolute after:-inset-2 hover:decoration-current"
            aria-label={`Read ${title}`}
            onClick={() => onRead(section)}
          >
            <BookOpen aria-hidden className="size-4" />
            Read
          </button>
        )}
      </footer>
    </m.article>
  );
});
