import { useId, useState } from "react";
import type { KeyboardEvent, ReactNode } from "react";
import { Check, CircleAlert, Copy, TriangleAlert } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { resolveAsset } from "@/lib/api/client";
import type { Blog, Seo, SeoCheck } from "@/lib/api/types";
import { cx } from "@/lib/cx";
import { duration, plural, shortDate } from "@/lib/format";
import { LENGTH_LABEL, MODE_LABEL, RESEARCH_LABEL, STAGE_LABEL, TONE_LABEL, kindLabel, sentence } from "@/lib/labels";
import { copyText } from "./copy";
import { SourceList } from "./Sources";

type Tab = "seo" | "sources" | "plan" | "images" | "run";
const TABS: { id: Tab; label: string }[] = [
  { id: "seo", label: "SEO" },
  { id: "sources", label: "Sources" },
  { id: "plan", label: "Plan" },
  { id: "images", label: "Images" },
  { id: "run", label: "Run" },
];

export function SidePanel({ blog }: { blog: Blog }) {
  const [tab, setTab] = useState<Tab>("seo");
  const id = useId();

  function onKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    const index = TABS.findIndex((t) => t.id === tab);
    const to = { ArrowRight: index + 1, ArrowLeft: index - 1, Home: 0, End: TABS.length - 1 }[event.key];
    if (to === undefined) return;
    event.preventDefault();
    const next = TABS[(to + TABS.length) % TABS.length]!;
    setTab(next.id);
    document.getElementById(`${id}-${next.id}`)?.focus();
  }

  return (
    <div>
      {/* eslint-disable-next-line jsx-a11y/interactive-supports-focus */}
      <div role="tablist" aria-label="About this blog" className="flex border-b border-line" onKeyDown={onKeyDown}>
        {TABS.map((t) => (
          <button
            key={t.id}
            id={`${id}-${t.id}`}
            type="button"
            role="tab"
            aria-selected={tab === t.id}
            aria-controls={`${id}-panel`}
            tabIndex={tab === t.id ? 0 : -1}
            className={cx(
              "-mb-px min-h-11 flex-1 border-b-2 px-1 text-[0.9375rem] font-medium transition-colors duration-150",
              tab === t.id ? "border-ink" : "border-transparent text-lead hover:text-ink",
            )}
            onClick={() => setTab(t.id)}
          >
            {t.label}
          </button>
        ))}
      </div>
      <div id={`${id}-panel`} role="tabpanel" aria-labelledby={`${id}-${tab}`} className="pt-5">
        {tab === "seo" && (blog.seo ? <SeoPanel seo={blog.seo} /> : <Nothing>This blog has not been checked yet.</Nothing>)}
        {tab === "sources" &&
          (blog.evidence.length ? (
            <SourceList evidence={blog.evidence} />
          ) : (
            <Nothing>No sources were used. {blog.mode === "closed_book" && "This article comes from the model's general knowledge, so check its facts yourself."}</Nothing>
          ))}
        {tab === "plan" && <PlanPanel blog={blog} />}
        {tab === "images" && <ImagesPanel blog={blog} />}
        {tab === "run" && <RunPanel blog={blog} />}
      </div>
    </div>
  );
}

const Nothing = ({ children }: { children: ReactNode }) => <p className="text-[0.9375rem] text-lead">{children}</p>;

function Facts({ items }: { items: [string, ReactNode][] }) {
  return (
    <dl className="border-t border-line text-[0.9375rem]">
      {items
        .filter(([, value]) => value !== null && value !== undefined && value !== "")
        .map(([term, value]) => (
          <div key={term} className="grid grid-cols-[7rem_minmax(0,1fr)] gap-3 border-b border-line py-2">
            <dt className="text-lead">{term}</dt>
            <dd className="break-words">{value}</dd>
          </div>
        ))}
    </dl>
  );
}

const CHECK = {
  fail: { icon: CircleAlert, tone: "text-danger", word: "Fix" },
  warn: { icon: TriangleAlert, tone: "text-ink", word: "Improve" },
  pass: { icon: Check, tone: "text-cooled", word: "Good" },
} satisfies Record<SeoCheck["status"], unknown>;
const ORDER = { fail: 0, warn: 1, pass: 2 };

function SeoPanel({ seo }: { seo: Seo }) {
  const checks = [...seo.checks].sort((a, b) => ORDER[a.status] - ORDER[b.status]);
  const open = checks.filter((c) => c.status !== "pass").length;
  return (
    <div className="space-y-6">
      <div>
        <p>
          <span className="font-display text-5xl font-semibold">{Math.round(seo.score)}</span> <span className="text-lead">of 100</span>
        </p>
        <div aria-hidden className="mt-2 h-2 overflow-hidden rounded-metal bg-slug">
          <div className="h-full origin-left bg-cooled" style={{ transform: `scaleX(${Math.min(Math.max(seo.score, 0), 100) / 100})` }} />
        </div>
        <p className="mt-2 text-[0.9375rem] text-lead">{open ? `${plural(open, "thing")} to improve` : "Every check passes"}</p>
      </div>
      <ul className="border-t border-line text-[0.9375rem]">
        {checks.map((check) => {
          const { icon: Icon, tone, word } = CHECK[check.status];
          return (
            <li key={check.id} className="flex gap-3 border-b border-line py-2.5">
              <Icon aria-hidden className={cx("mt-1 size-4 shrink-0", tone)} />
              <div>
                <p className="font-medium">
                  <span className="sr-only">{word}: </span>
                  {check.label}
                </p>
                {check.detail && <p className="text-sm text-lead">{check.detail}</p>}
              </div>
            </li>
          );
        })}
      </ul>
      <div className="space-y-4 text-[0.9375rem]">
        <Copyable label="Search title" value={seo.meta_title} />
        <Copyable label="Search description" value={seo.meta_description} />
        <Copyable label="Address ending" value={seo.slug} />
        {seo.keywords.length > 0 && <Copyable label="Keywords" value={seo.keywords.join(", ")} />}
        <div>
          <h3 className="font-semibold">Reading ease</h3>
          <p>
            {seo.readability.label}, Flesch score {Math.round(seo.readability.flesch)}
          </p>
        </div>
      </div>
    </div>
  );
}

function Copyable({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-start justify-between gap-2">
      <div className="min-w-0">
        <h3 className="font-semibold">{label}</h3>
        <p className="break-words">{value}</p>
      </div>
      <Button variant="ghost" icon aria-label={`Copy ${label.toLowerCase()}`} className="-mt-2 -mr-2" onClick={() => void copyText(value, `${label} copied`)}>
        <Copy aria-hidden className="size-4" />
      </Button>
    </div>
  );
}

function PlanPanel({ blog }: { blog: Blog }) {
  const { plan } = blog;
  if (!plan) return <Nothing>This blog has no saved plan.</Nothing>;
  return (
    <div className="space-y-6">
      <Facts
        items={[
          ["Reader", plan.audience],
          ["Tone", sentence(plan.tone)],
          ["Format", kindLabel(plan.blog_kind)],
          ["Constraints", plan.constraints.length ? plan.constraints.join(". ") : null],
        ]}
      />
      <ol className="border-t border-line text-[0.9375rem]">
        {plan.tasks.map((task) => {
          const needs = [task.requires_research && "research", task.requires_citations && "citations", task.requires_code && "code"].filter(Boolean);
          return (
            <li key={task.id} className="border-b border-line">
              <details className="group">
                <summary className="flex min-h-11 list-none items-center justify-between gap-3 py-2.5 [&::-webkit-details-marker]:hidden">
                  <span className="font-medium underline decoration-control underline-offset-4 group-open:no-underline">{task.title}</span>
                  <span className="shrink-0 text-sm text-lead tabular-nums">{plural(task.target_words, "word")}</span>
                </summary>
                <div className="space-y-2 pb-4">
                  <p>{task.goal}</p>
                  <ul className="list-disc space-y-1 pl-5 text-lead">
                    {task.bullets.map((bullet) => (
                      <li key={bullet}>{bullet}</li>
                    ))}
                  </ul>
                  {needs.length > 0 && <p className="text-sm text-lead">Needs {needs.join(", ")}</p>}
                  {task.tags.length > 0 && <p className="text-sm text-lead">Tags: {task.tags.join(", ")}</p>}
                </div>
              </details>
            </li>
          );
        })}
      </ol>
    </div>
  );
}

function ImagesPanel({ blog }: { blog: Blog }) {
  if (!blog.images.length) return <Nothing>{blog.input.include_images ? "No images were made for this blog." : "Images were turned off for this blog."}</Nothing>;
  return (
    <ul className="space-y-6">
      {blog.images.map((image) => (
        <li key={image.id} className="text-[0.9375rem]">
          {image.state === "done" && image.url ? (
            <a href={resolveAsset(image.url)} target="_blank" rel="noopener noreferrer" aria-label={`Open image in a new tab: ${image.alt}`}>
              <img src={resolveAsset(image.url)} alt={image.alt} loading="lazy" className="w-full rounded-metal bg-slug" />
            </a>
          ) : (
            <p className="slug px-5 py-6">This image was not made.</p>
          )}
          <p className="mt-2">{image.caption || image.alt}</p>
        </li>
      ))}
    </ul>
  );
}

function RunPanel({ blog }: { blog: Blog }) {
  const { input } = blog;
  return (
    <div className="space-y-6">
      <Facts
        items={[
          ["Topic", blog.topic],
          ["Total time", blog.duration_ms === null ? null : duration(blog.duration_ms)],
          ["Written from", blog.mode && MODE_LABEL[blog.mode]],
          ["Reason", blog.mode_reason],
          ["Created", shortDate(blog.created_at)],
          ["Last change", shortDate(blog.updated_at)],
        ]}
      />
      {blog.queries.length > 0 && (
        <div className="text-[0.9375rem]">
          <h3 className="font-semibold">Searches</h3>
          <ul className="mt-1.5 list-disc space-y-1 pl-5">
            {blog.queries.map((query) => (
              <li key={query}>{query}</li>
            ))}
          </ul>
        </div>
      )}
      <div>
        <h3 className="mb-1.5 text-[0.9375rem] font-semibold">Time per stage</h3>
        <Facts
          items={blog.stages.map(({ stage, state, started_at, finished_at }) => [
            STAGE_LABEL[stage],
            state === "done" && started_at && finished_at ? duration(Date.parse(finished_at) - Date.parse(started_at)) : state === "skipped" ? "Skipped" : "Did not run",
          ])}
        />
      </div>
      <div>
        <h3 className="mb-1.5 text-[0.9375rem] font-semibold">What you asked for</h3>
        <Facts
          items={[
            ["Length", LENGTH_LABEL[input.length]?.name],
            ["Tone", TONE_LABEL[input.tone]],
            ["Research", RESEARCH_LABEL[input.research]?.name],
            ["Reader", input.audience],
            ["Language", input.language],
            ["As of", input.as_of && shortDate(input.as_of)],
            ["Images", input.include_images ? "Yes" : "No"],
          ]}
        />
      </div>
    </div>
  );
}
