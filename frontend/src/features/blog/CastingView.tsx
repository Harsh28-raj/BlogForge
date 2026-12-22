import { useCallback, useState } from "react";
import { Dialog } from "@/components/ui/Dialog";
import { resolveAsset } from "@/lib/api/client";
import type { Blog, BlogImage, Section } from "@/lib/api/types";
import { cx } from "@/lib/cx";
import { plural } from "@/lib/format";
import { MODE_LABEL, STAGE_DOING } from "@/lib/labels";
import { splitTitle } from "@/lib/markdown";
import { currentStage } from "@/lib/run-state";
import type { HotChunk, LogEntry } from "@/lib/run-state";
import { Markdown } from "./Markdown";
import { SourceList } from "./Sources";
import { StageRail } from "./StageRail";

import { Slug } from "./Slug";

interface CastingProps {
  blog: Blog;
  hot: Record<number, HotChunk[]>;
  log: LogEntry[];
  running: boolean;
}

/** The page under construction: every section is a slug of metal that heats, cools and locks on its own. */
export function CastingView({ blog, hot, log, running }: CastingProps) {
  const [reading, setReading] = useState<Section | null>(null);
  const read = useCallback((section: Section) => setReading(section), []);
  const stage = currentStage(blog);
  const targets = new Map(blog.plan?.tasks.map((task) => [task.id, task.target_words]));
  const half = Math.ceil(blog.sections.length / 2);
  const columns = [blog.sections.slice(0, half), blog.sections.slice(half)];
  const planned = blog.sections.length > 0;
  const title = blog.plan?.blog_title || blog.title || blog.topic;
  const done = blog.sections.filter((s) => s.state === "done").length;

  return (
    <div className="grid grid-cols-1 gap-x-8 gap-y-6 lg:grid-cols-[11.5rem_minmax(0,1fr)] xl:grid-cols-[11.5rem_minmax(0,1fr)_19rem]">
      <div className="lg:pt-1">
        <StageRail stages={blog.stages} running={running} />
      </div>

      <div className="min-w-0">
        <div className="forme p-3 md:p-6">
          <div className="slug px-5 pt-3 pb-4" data-heat={planned || !running ? "cool" : "hot"}>
            <h1 className={cx("line-clamp-4 font-display leading-[1.12] font-semibold", title.length > 90 ? "text-2xl" : "text-[1.75rem] md:text-4xl")}>
              {title}
            </h1>
          </div>

          {planned ? (
            <div className="mt-4 grid grid-cols-1 gap-3 md:min-h-[32rem] md:grid-cols-2 md:gap-4">
              {columns.map((column, i) => (
                <div key={i} className="flex min-w-0 flex-col gap-3 md:gap-4">
                  {column.map((section) => (
                    <Slug
                      key={section.task_id}
                      section={section}
                      hot={hot[section.task_id]}
                      target={targets.get(section.task_id)}
                      running={running}
                      onRead={read}
                    />
                  ))}
                </div>
              ))}
            </div>
          ) : (
            <div className="relative mt-4 grid grid-cols-1 gap-3 md:min-h-[32rem] md:grid-cols-2 md:gap-4">
              {[0, 1, 2, 3, 4, 5].map((i) => (
                <div key={i} aria-hidden className={cx("slug min-h-20 opacity-45", i > 2 && "max-md:hidden")} />
              ))}
              <p className="absolute inset-x-0 top-1/2 mx-auto w-fit max-w-[90%] -translate-y-1/2 bg-sheet px-5 py-3 text-center font-medium">
                {running ? `${stage ? STAGE_DOING[stage] : "Waiting for a free writer"}. Sections appear here once they are planned.` : "The run stopped before any section was planned."}
              </p>
            </div>
          )}

          {blog.images.length > 0 && (
            <ul className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2 md:gap-4 xl:grid-cols-3" aria-label="Images">
              {blog.images.map((image) => (
                <ImageSlug key={image.id} image={image} running={running} />
              ))}
            </ul>
          )}
        </div>
        {planned && (
          <p className="mt-3 text-[0.9375rem] text-lead">
            {done} of {plural(blog.sections.length, "section")} set
          </p>
        )}
      </div>

      <aside aria-label="Research and activity" className="space-y-8 lg:col-start-2 xl:col-start-3 xl:row-start-1">
        {blog.mode && (
          <section>
            <h2 className="font-semibold">{MODE_LABEL[blog.mode]}</h2>
            {blog.mode_reason && <p className="mt-1 text-[0.9375rem] text-lead">{blog.mode_reason}</p>}
          </section>
        )}
        {(blog.evidence.length > 0 || blog.queries.length > 0) && (
          <section>
            <h2 className="font-semibold">{blog.evidence.length ? plural(blog.evidence.length, "source") : "Searching for"}</h2>
            {blog.evidence.length > 0 ? (
              <SourceList evidence={blog.evidence} compact />
            ) : (
              <ul className="mt-2 divide-y divide-line border-y border-line text-[0.9375rem]">
                {blog.queries.map((query) => (
                  <li key={query} className="py-2">
                    {query}
                  </li>
                ))}
              </ul>
            )}
          </section>
        )}
        {log.length > 0 && <ActivityLog log={log} />}
      </aside>

      <Dialog open={!!reading} onClose={() => setReading(null)} title={reading?.title ?? "Section"} className="max-w-3xl">
        <div className="overflow-y-auto p-5 md:p-8">{reading && <Markdown>{withoutHeading(reading.markdown)}</Markdown>}</div>
      </Dialog>
    </div>
  );
}

/** The dialog already shows the title. */
const withoutHeading = (markdown: string) => splitTitle(markdown.replace(/^\s*##\s/, "# ")).body;

function ActivityLog({ log }: { log: LogEntry[] }) {
  return (
    <section>
      <h2 className="font-semibold">Activity</h2>
      {/* eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex */}
      <ol tabIndex={0} aria-label="Activity log, newest first" className="mt-2 max-h-72 divide-y divide-line overflow-y-auto border-y border-line text-sm">
        {log.toReversed().map((entry) => (
          <li key={entry.id} className="flex gap-3 py-2">
            <time className="shrink-0 text-lead tabular-nums" dateTime={new Date(entry.at).toISOString()}>
              {new Date(entry.at).toLocaleTimeString("en-GB")}
            </time>
            <span>{entry.text}</span>
          </li>
        ))}
      </ol>
    </section>
  );
}

function ImageSlug({ image, running }: { image: BlogImage; running: boolean }) {
  if (image.state === "done" && image.url)
    return (
      <li>
        <img src={resolveAsset(image.url)} alt={image.alt} className="set-text aspect-[16/10] w-full rounded-metal bg-slug object-cover" />
      </li>
    );
  const generating = image.state === "generating" && running;
  return (
    <li className="slug flex aspect-[16/10] flex-col justify-between p-4 pl-5" data-heat={generating ? "hot" : "dead"}>
      <span className="text-sm font-semibold">{generating ? "Drawing image" : "This image was not made"}</span>
      <span className="line-clamp-3 text-sm">{image.alt}</span>
    </li>
  );
}
