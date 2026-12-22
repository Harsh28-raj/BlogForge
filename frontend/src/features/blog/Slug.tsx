import { memo } from "react";
import type { CSSProperties } from "react";
import { BookOpen, Check, Clock, CircleSlash, Flame } from "lucide-react";
import type { Section } from "@/lib/api/types";
import { cx } from "@/lib/cx";
import { countWords, plainText } from "@/lib/markdown";
import type { HotChunk } from "@/lib/run-state";

interface SlugProps {
  section: Section;
  hot: HotChunk[] | undefined;
  target: number | undefined;
  running: boolean;
  onRead: (section: Section) => void;
}

/** Only the end of a long section is visible, so only the end is worth parsing on every frame. */
const TAIL = 1400;
const NONE: HotChunk[] = [];

export const Slug = memo(function Slug({ section, hot = NONE, target, running, onRead }: SlugProps) {
  const { state, markdown, title } = section;
  const heat = state === "done" ? "cool" : !running && markdown ? "dead" : state === "writing" && running ? "hot" : "cold";
  const writing = heat === "hot";
  const label = { cool: "Set", hot: "Writing", cold: running ? "Waiting" : "Not written", dead: "Stopped" }[heat];
  const Icon = { cool: Check, hot: Flame, cold: running ? Clock : CircleSlash, dead: CircleSlash }[heat];

  const hotLength = hot.reduce((sum, chunk) => sum + chunk.text.length, 0);
  const settled = markdown.slice(0, markdown.length - hotLength);
  const visible = writing ? settled.slice(-TAIL) : settled.slice(0, TAIL);
  const words = state === "done" ? section.word_count : countWords(markdown);
  const long = markdown.length > 260;

  return (
    <article
      aria-label={`${title}. ${label}`}
      data-heat={heat}
      className="slug flex min-h-36 flex-col px-4 py-3 pl-5 md:flex-[var(--share)_1_0]"
      style={{ "--share": Math.max(target ?? 200, 120) } as CSSProperties}
    >
      <header className="flex items-start justify-between gap-3">
        <h3 className="font-semibold leading-snug">{title}</h3>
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
        <p key={writing ? "live" : "set"} className={cx("whitespace-pre-line", writing ? "mb-auto" : heat === "cool" && "set-text")}>
          {plainText(visible)}
          {hot.map((chunk) => (
            <span key={chunk.id} className="hot-text">
              {chunk.text.replace(/[*`#]/g, "").replace(/\n{2,}/g, "\n")}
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
    </article>
  );
});
