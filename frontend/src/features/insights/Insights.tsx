import { useEffect, useId, useRef, useState } from "react";
import type { CSSProperties, KeyboardEvent } from "react";
import { Button, ButtonLink } from "@/components/ui/Button";
import { EmptyState, ErrorState, Skeleton } from "@/components/ui/Status";
import { errorMessage } from "@/lib/api/client";
import { useStats } from "@/lib/api/queries";
import type { Stats } from "@/lib/api/types";
import { cx } from "@/lib/cx";
import { duration, plural, shortDate } from "@/lib/format";
import { STAGGER, isReduced } from "@/lib/motion";
import { usePageTitle } from "@/lib/page";

export function Insights() {
  usePageTitle("Insights");
  const { data, isError, error, refetch } = useStats();
  return (
    <div className="max-w-6xl px-4 pt-8 md:px-8 md:pt-12">
      <h1 className="font-display text-4xl font-semibold md:text-5xl">Insights</h1>
      <div className="mt-8">
        {data ? (
          data.total === 0 ? (
            <EmptyState
              title="No writing to measure yet"
              action={
                <ButtonLink to="/app/new" variant="primary">
                  Write blog
                </ButtonLink>
              }
            >
              <p>After your first blog, this page shows words written, sources used, run times and what you wrote each day.</p>
            </EmptyState>
          ) : (
            <>
              <Totals stats={data} />
              <Activity days={data.by_day} />
            </>
          )
        ) : isError ? (
          <ErrorState title="Insights did not load" message={errorMessage(error)} action={<Button onClick={() => void refetch()}>Try again</Button>} />
        ) : (
          <div role="status">
            <span className="sr-only">Loading insights</span>
            <Skeleton className="h-28" />
            <Skeleton className="mt-10 h-72" />
          </div>
        )}
      </div>
    </div>
  );
}

function Totals({ stats }: { stats: Stats }) {
  const items: [string, string][] = [
    ["Blogs finished", `${stats.completed.toLocaleString("en")}${stats.total !== stats.completed ? ` of ${stats.total.toLocaleString("en")}` : ""}`],
    ["Words written", stats.words.toLocaleString("en")],
    ["Sources used", stats.sources.toLocaleString("en")],
    ["Average SEO score", stats.avg_seo_score === null ? "None yet" : `${Math.round(stats.avg_seo_score)} of 100`],
    ["Average run", stats.avg_duration_ms === null ? "None yet" : duration(stats.avg_duration_ms)],
  ];
  return (
    <dl className="grid grid-cols-2 gap-x-8 border-t border-line sm:grid-cols-3 lg:grid-cols-5">
      {items.map(([label, value]) => (
        <div key={label} className="flex flex-col-reverse justify-end border-b border-line py-4 lg:border-b-0">
          <dt className="text-[0.9375rem] text-lead">{label}</dt>
          <dd className="text-2xl font-semibold tabular-nums">
            <Rolling text={value} />
          </dd>
        </div>
      ))}
    </dl>
  );
}

/** The numbers roll the first time this page is opened, and never again in this tab. */
let rolled = false;

/** Counter wheels: each digit turns to its value. Screen readers get the plain text. */
function Rolling({ text }: { text: string }) {
  const [rolling, setRolling] = useState(() => !rolled && !isReduced() && /\d/.test(text));
  useEffect(() => {
    rolled = true;
    const timer = setTimeout(() => setRolling(false), 1500);
    return () => clearTimeout(timer);
  }, []);
  if (!rolling) return text;
  return (
    <>
      <span className="sr-only">{text}</span>
      <span aria-hidden className="inline-flex whitespace-pre">
        {[...text].map((char, i) =>
          /\d/.test(char) ? (
            <span key={i} className="reel" style={{ "--digit": char, "--n": i } as CSSProperties}>
              <span>
                {"0123456789".split("").map((digit) => (
                  <span key={digit}>{digit}</span>
                ))}
              </span>
            </span>
          ) : (
            <span key={i}>{char}</span>
          ),
        )}
      </span>
    </>
  );
}

type Measure = "count" | "words";
const MEASURE = {
  count: { name: "Blogs", unit: (n: number) => plural(n, "blog") },
  words: { name: "Words", unit: (n: number) => plural(n, "word") },
};

/** Rounds the axis up to a clean number that halves cleanly. */
function niceMax(max: number): number {
  if (max <= 2) return 2;
  const power = 10 ** Math.floor(Math.log10(max));
  const step = [1, 2, 4, 5, 6, 8, 10].find((s) => s * power >= max && (s * power) % 2 === 0) ?? 10;
  return step * power;
}

function Activity({ days }: { days: Stats["by_day"] }) {
  const [measure, setMeasure] = useState<Measure>("count");
  const [table, setTable] = useState(false);
  const [active, setActive] = useState<number | null>(null);
  const plot = useRef<HTMLDivElement>(null);
  const titleId = useId();
  const top = niceMax(Math.max(...days.map((d) => d[measure]), 0));
  const total = days.reduce((sum, d) => sum + d[measure], 0);
  const { name, unit } = MEASURE[measure];
  const shown = active === null ? null : days[active];

  const described = (day: Stats["by_day"][number] | undefined) => day && `${unit(day[measure])} on ${shortDate(day.date)}`;

  function onKeyDown(event: KeyboardEvent) {
    const at = active ?? days.length - 1;
    const to = { ArrowLeft: at - 1, ArrowRight: at + 1, Home: 0, End: days.length - 1 }[event.key];
    if (to === undefined) return;
    event.preventDefault();
    setActive(Math.min(Math.max(to, 0), days.length - 1));
  }
  function onPointer(clientX: number) {
    const box = plot.current!.getBoundingClientRect();
    setActive(Math.min(days.length - 1, Math.max(0, Math.floor(((clientX - box.left) / box.width) * days.length))));
  }

  return (
    <section aria-labelledby={titleId} className="mt-12">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h2 id={titleId} className="font-display text-2xl font-semibold">
            Last {days.length} days
          </h2>
          <p className="mt-1 text-lead">
            {unit(total)} {measure === "count" ? "started" : "written"} in this period
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <div role="group" aria-label="Measure" className="flex gap-1">
            {(Object.keys(MEASURE) as Measure[]).map((key) => (
              <Button key={key} variant={measure === key ? "solid" : "outline"} aria-pressed={measure === key} onClick={() => setMeasure(key)}>
                {MEASURE[key].name}
              </Button>
            ))}
          </div>
          <Button aria-pressed={table} onClick={() => setTable(!table)}>
            {table ? "Show chart" : "Show table"}
          </Button>
        </div>
      </div>

      {table ? (
        <div className="mt-6 max-w-xl">
          <table className="w-full border-collapse text-left tabular-nums">
            <caption className="sr-only">Blogs and words per day</caption>
            <thead>
              <tr className="border-b border-ink">
                <th scope="col" className="py-2 font-semibold">
                  Day
                </th>
                <th scope="col" className="py-2 text-right font-semibold">
                  Blogs
                </th>
                <th scope="col" className="py-2 text-right font-semibold">
                  Words
                </th>
              </tr>
            </thead>
            <tbody>
              {days.toReversed().map((day) => (
                <tr key={day.date} className={cx("border-b border-line", day.count === 0 && "text-lead")}>
                  <th scope="row" className="py-2 font-normal">
                    {shortDate(day.date)}
                  </th>
                  <td className="py-2 text-right">{day.count}</td>
                  <td className="py-2 text-right">{day.words.toLocaleString("en")}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <div className="mt-6 border border-line bg-sheet p-4 md:p-6">
          <p className="min-h-6 text-[0.9375rem]">
            {shown ? (
              <>
                <strong className="font-semibold">{unit(shown[measure])}</strong> <span className="text-lead">on {shortDate(shown.date)}</span>
              </>
            ) : (
              <span className="text-lead">{name} per day. Point at or tap a bar, or focus the chart and use the arrow keys.</span>
            )}
          </p>
          <div className="mt-4 grid grid-cols-[auto_minmax(0,1fr)] gap-x-3">
            <div aria-hidden className="relative h-56 text-right text-sm text-lead tabular-nums">
              <span className="invisible">{top.toLocaleString("en")}</span>
              {[1, 0.5, 0].map((share) => (
                <span key={share} className="absolute right-0 -translate-y-1/2" style={{ top: `${(1 - share) * 100}%` }}>
                  {(top * share).toLocaleString("en")}
                </span>
              ))}
            </div>
            <div
              ref={plot}
              // A slider over the days: one tab stop, arrow keys, and each value is read out natively.
              role="slider"
              tabIndex={0}
              aria-label={`${name} per day`}
              aria-valuemin={1}
              aria-valuemax={days.length}
              aria-valuenow={(active ?? days.length - 1) + 1}
              aria-valuetext={described(days[active ?? days.length - 1])}
              className="relative h-56 touch-pan-y"
              onKeyDown={onKeyDown}
              onFocus={() => setActive((i) => i ?? days.length - 1)}
              onBlur={() => setActive(null)}
              onPointerMove={(event) => onPointer(event.clientX)}
              onPointerDown={(event) => onPointer(event.clientX)}
              onPointerLeave={() => setActive(null)}
            >
              {[0, 50, 100].map((y) => (
                <div key={y} aria-hidden className={cx("absolute inset-x-0 border-t", y === 100 ? "border-control" : "border-line")} style={{ top: `${y}%` }} />
              ))}
              {/* A new key pours the bars again when the measure changes. */}
              <div key={measure} aria-hidden className="absolute inset-0 flex items-end">
                {days.map((day, i) => (
                  <div key={day.date} className="flex h-full flex-1 items-end justify-center px-px">
                    <div
                      className={cx("bar w-full max-w-6 rounded-t bg-cooled transition-opacity duration-150", active !== null && active !== i && "opacity-45")}
                      style={{ height: day[measure] ? `max(3px, ${(day[measure] / top) * 100}%)` : 0, animationDelay: `${i * STAGGER.bar}s` }}
                    />
                  </div>
                ))}
              </div>
            </div>
            <div aria-hidden className="col-start-2 mt-2 flex justify-between text-sm text-lead">
              {[0, Math.floor(days.length / 2), days.length - 1].map((i) => days[i] && <span key={i}>{shortDate(days[i].date, false)}</span>)}
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
