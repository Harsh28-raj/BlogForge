import { useRef, useState, useSyncExternalStore } from "react";
import type { CSSProperties } from "react";
import { Check } from "lucide-react";
import { useInView, useMotionValueEvent, useScroll, useTransform } from "motion/react";
import type { MotionValue } from "motion/react";
import * as m from "motion/react-m";
import { cx } from "@/lib/cx";
import { useReducedMotion } from "@/lib/preferences";
import { SECTIONS, STAGES } from "./stages";

const ROOMY = "(min-width: 1024px) and (min-height: 640px)";
const roomyQuery = typeof matchMedia === "function" ? matchMedia(ROOMY) : null;
const useRoomy = () =>
  useSyncExternalStore(
    (notify) => {
      roomyQuery?.addEventListener("change", notify);
      return () => roomyQuery?.removeEventListener("change", notify);
    },
    () => !!roomyQuery?.matches,
  );

/** Pinned and driven by the scroll position where there is room for it, a plain list everywhere else. */
export function Pipeline() {
  const roomy = useRoomy();
  const reduced = useReducedMotion();
  return roomy && !reduced ? <PinnedPipeline /> : <ListedPipeline />;
}

function Intro() {
  return (
    <>
      <h2 id="how" className="max-w-[20ch] font-display text-3xl font-semibold md:text-[2.75rem] md:leading-tight">
        Seven stages, and you watch every one
      </h2>
      <p className="mt-4 max-w-[48ch] text-lg text-lead">You can stop a run at any point and keep what is already written.</p>
    </>
  );
}

/* ---------- Scroll-driven version ---------- */

/** Where each stage begins, as a share of the scroll. The last value is where the page is finished. */
const AT = [0, 0.11, 0.25, 0.4, 0.68, 0.76, 0.88, 0.97] as const;
type P = MotionValue<number>;

function PinnedPipeline() {
  const track = useRef<HTMLElement>(null);
  const { scrollYProgress: p } = useScroll({ target: track, offset: ["start start", "end end"] });
  const [active, setActive] = useState(0);
  useMotionValueEvent(p, "change", (value) => setActive(Math.max(0, AT.findLastIndex((start, i) => i < 7 && value >= start))));

  return (
    <section ref={track} data-pipeline aria-labelledby="how" className="relative h-[560vh] border-t border-line bg-sheet">
      <div className="sticky top-0 grid h-dvh grid-cols-[minmax(20rem,5fr)_minmax(0,7fr)] items-center gap-14 overflow-hidden px-10">
        <div>
          <Intro />
          <div className="relative mt-8 pl-7">
            <span aria-hidden className="absolute inset-y-1 left-0 w-1.5 overflow-hidden rounded-metal bg-slug">
              <m.span className="absolute inset-0 origin-top bg-molten" style={{ scaleY: p }} />
            </span>
            <ol>
              {STAGES.map(({ id, name, text }, i) => (
                <li key={id}>
                  <h3 className={cx("py-1 font-display text-xl font-semibold transition-colors duration-200", i === active ? "text-ink" : "text-lead")}>
                    {name}
                  </h3>
                  {/* Stacked in one place so the list never changes height. All of it stays readable to screen readers. */}
                  <p
                    className={cx(
                      "absolute top-[calc(100%+1.25rem)] left-7 max-w-[46ch] transition-opacity",
                      i === active ? "opacity-100 delay-100 duration-200" : "opacity-0 duration-100",
                    )}
                  >
                    {text}
                  </p>
                </li>
              ))}
            </ol>
          </div>
          <div aria-hidden className="h-24" />
        </div>
        <Scene p={p} />
      </div>
    </section>
  );
}

/** Lengths are shares of the scene (cqw, cqh), so one timeline fits every screen. */
function Scene({ p }: { p: P }) {
  const topicY = useTransform(p, [0, AT[1], AT[1] + 0.07], ["30cqh", "30cqh", "0cqh"]);
  const topicScale = useTransform(p, [0, 0.03, AT[1], AT[1] + 0.07], [1.12, 1.06, 1.06, 1]);
  const topicHeat = useTransform(p, [AT[2] + 0.03, AT[3]], [1, 0]);
  const verdict = useTransform(p, [0.045, 0.065, AT[1], AT[1] + 0.03], [0, 1, 1, 0]);
  const verdictScale = useTransform(p, [0.045, 0.07], [1.5, 1]);
  const plate = useTransform(p, [AT[5], AT[5] + 0.03], ["inset(100% 0% 0% 0%)", "inset(0% 0% 0% 0%)"]);
  const picture = useTransform(p, [AT[5] + 0.055, AT[5] + 0.1], ["inset(0% 0% 100% 0%)", "inset(0% 0% 0% 0%)"]);
  const plateHeat = useTransform(p, [AT[5] + 0.095, AT[5] + 0.105], [1, 0]);
  const score = useTransform(p, [0.905, 0.925], [0, 1]);
  const scoreScale = useTransform(p, [0.905, 0.93], [1.5, 1]);
  const open = useTransform(p, [0.93, AT[7]], [1, 0]);
  const up = useTransform(open, (v) => `${v * -4}cqh`);
  const down = useTransform(open, (v) => `${v * 4}cqh`);
  const left = useTransform(open, (v) => `${v * -4}cqw`);
  const right = useTransform(open, (v) => `${v * 4}cqw`);
  const frame = useTransform(p, [0.93, 0.95], [0.4, 1]);

  return (
    <div
      role="img"
      aria-label="A topic is heated, sources slide in beside it, it splits into six sections that are written two at a time, and everything locks into one finished page."
      className="relative h-[min(78dvh,46rem)] [container-type:size]"
    >
      <div className="absolute inset-[5%_6%]">
        <m.span className="forme-bar !transition-none" data-side="top" style={{ y: up, opacity: frame }} />
        <m.span className="forme-bar !transition-none" data-side="bottom" style={{ y: down, opacity: frame }} />
        <m.span className="forme-bar !transition-none" data-side="left" style={{ x: left, opacity: frame }} />
        <m.span className="forme-bar !transition-none" data-side="right" style={{ x: right, opacity: frame }} />
        <div className="absolute inset-[10px] bg-sheet shadow-[0_0_0_1px_var(--line)]">
          <div className="absolute inset-[4%_5%] grid grid-cols-1 grid-rows-[15fr_8fr_52fr_21fr] gap-[2.2cqh]">
            <m.div className="slug z-10 flex items-center !bg-sheet pl-[2.5cqw] before:hidden" style={{ y: topicY, scale: topicScale }}>
              <Layer opacity={topicHeat} className="bg-molten shadow-[0_0_36px_4px_var(--molten)]" />
              <SceneText heat={topicHeat} className="font-display text-[clamp(1.1rem,3.4cqw,2rem)] leading-tight font-semibold">
                How vector clocks order events across servers
              </SceneText>
              <m.p
                className="absolute top-[calc(100%+1.2rem)] left-0 rounded-metal border-2 border-ink bg-sheet px-3 py-1 font-semibold"
                style={{ opacity: verdict, scale: verdictScale }}
              >
                Needs some sources
              </m.p>
            </m.div>
            <div className="grid grid-cols-3 gap-[1.5cqw]">
              {["Clock drift, measured", "Pruning old entries", "Two clocks compared"].map((source, i) => (
                <Sort key={source} p={p} i={i} label={source} />
              ))}
            </div>
            <div className="grid grid-cols-2 grid-rows-3 gap-[1.6cqh_2cqw]">
              {SECTIONS.map((title, i) => (
                <SceneSlug key={title} p={p} i={i} title={title} />
              ))}
            </div>
            <div className="grid grid-cols-[3fr_2fr] gap-[2cqw]">
              <div className="relative">
                <m.div className="absolute inset-0 rounded-metal bg-molten" style={{ clipPath: plate, opacity: plateHeat }} />
                <m.svg
                  viewBox="0 0 300 100"
                  preserveAspectRatio="xMidYMid slice"
                  className="absolute inset-0 h-full w-full rounded-metal bg-slug"
                  style={{ clipPath: picture }}
                >
                  {[25, 50, 75].map((y, row) => (
                    <g key={y}>
                      <path d={`M10 ${y}H290`} stroke="var(--ink)" strokeWidth="1.5" />
                      {[40, 105, 170, 235].map((x, i) => (
                        <circle key={x} cx={x + row * 13} cy={y} r={i % 2 ? 6 : 4} fill={(i + row) % 2 ? "var(--cooled)" : "var(--ink)"} />
                      ))}
                    </g>
                  ))}
                  <path d="M118 50L183 25M131 75L183 50" stroke="var(--cooled)" strokeWidth="2.5" />
                </m.svg>
              </div>
              <m.div className="self-end justify-self-end" style={{ opacity: score, scale: scoreScale }}>
                <p className="flex items-center gap-2 rounded-metal border-2 border-cooled px-3 py-1.5 font-semibold text-cooled">
                  <Check className="size-5" />
                  Checks done
                </p>
              </m.div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

const Layer = ({ opacity, className }: { opacity: P; className: string }) => (
  <m.span className={cx("absolute inset-0 -z-10 rounded-metal", className)} style={{ opacity }} />
);

/** Ink that stays readable on hot metal in both themes: the molten ink fades out over the page ink. */
function SceneText({ heat, className, children }: { heat: P; className: string; children: string }) {
  const page = useTransform(heat, (v) => 1 - v);
  return (
    <p className={cx("relative", className)}>
      <m.span className="block" style={{ opacity: page }}>
        {children}
      </m.span>
      <m.span className="absolute inset-0 text-molten-ink" style={{ opacity: heat }}>
        {children}
      </m.span>
    </p>
  );
}

function Sort({ p, i, label }: { p: P; i: number; label: string }) {
  const start = AT[1] + 0.03 + i * 0.028;
  const x = useTransform(p, [start, start + 0.05], [`${70 - i * 12}cqw`, "0cqw"]);
  const opacity = useTransform(p, [start, start + 0.015], [0, 1]);
  return (
    <m.div
      className="slug flex items-center overflow-hidden px-[1.4cqw] text-[clamp(0.75rem,1.7cqw,0.95rem)] font-medium whitespace-nowrap"
      style={{ x, opacity }}
    >
      {label}
    </m.div>
  );
}

function SceneSlug({ p, i, title }: { p: P; i: number; title: string }) {
  const row = Math.floor(i / 2);
  const side = i % 2 ? 1 : -1;
  const split = AT[2] + 0.03 + i * 0.012;
  // Two writers: a pair is hot while the rest of the metal waits. The second of each pair finishes later.
  const hot = AT[3] + row * 0.085 + (i % 2) * 0.012;
  const cooled = hot + 0.075;
  const y = useTransform(p, [split, split + 0.06], [`${-18 - row * 17}cqh`, "0cqh"]);
  // Out of the topic towards its own column, then, in editing, the last step against its neighbours.
  const x = useTransform(p, [split, split + 0.06, AT[4], AT[4] + 0.06], [`${side * -12}cqw`, `${side * 1.2}cqw`, `${side * 1.2}cqw`, "0cqw"]);
  const opacity = useTransform(p, [split, split + 0.02], [0, 1]);
  const fill = useTransform(p, [hot, hot + 0.018], ["inset(100% 0% 0% 0%)", "inset(0% 0% 0% 0%)"]);
  const heat = useTransform(p, [cooled, cooled + 0.035], [1, 0]);
  const inkHeat = useTransform(p, [hot + 0.006, hot + 0.014, cooled, cooled + 0.03], [0, 1, 1, 0]);
  const metal = useTransform(p, [cooled, cooled + 0.01], [1, 0]);
  const text = useTransform(p, [hot + 0.01, cooled], ["inset(0% 0% 100% 0%)", "inset(0% 0% 0% 0%)"]);
  return (
    <m.div className="slug flex flex-col !bg-sheet px-[1.6cqw] py-[1.2cqh] before:hidden" style={{ x, y, opacity }}>
      <Layer opacity={metal} className="bg-slug shadow-[inset_0_1px_0_var(--slug-high),inset_0_-2px_0_var(--slug-low)]" />
      <m.span className="absolute inset-0 -z-10 rounded-metal bg-molten" style={{ clipPath: fill, opacity: heat }} />
      <SceneText heat={inkHeat} className="text-[clamp(0.75rem,1.9cqw,1.05rem)] leading-tight font-semibold">
        {title}
      </SceneText>
      <m.div className="mt-[0.9cqh] flex flex-1 flex-col justify-evenly" style={{ clipPath: text }}>
        {[94, 100, i % 2 ? 72 : 58].map((width, line) => (
          <span key={line} className="h-[max(3px,0.55cqh)] rounded-full bg-lead" style={{ width: `${width}%` }} />
        ))}
      </m.div>
    </m.div>
  );
}

/* ---------- List version ---------- */

function ListedPipeline() {
  return (
    <section aria-labelledby="how" className="border-t border-line bg-sheet px-4 py-16 md:px-10 md:py-24">
      <Intro />
      <ol className="mt-10 border-t border-line">
        {STAGES.map(({ id, name, text }) => (
          <li key={id} className="grid grid-cols-1 gap-x-10 gap-y-1 border-b border-line py-5 md:grid-cols-[14rem_minmax(0,1fr)]">
            <h3 className="font-display text-2xl font-semibold">{name}</h3>
            <div className="md:pt-1">
              <p className="max-w-[60ch]">{text}</p>
              {id === "writing" && <Lanes />}
            </div>
          </li>
        ))}
      </ol>
    </section>
  );
}

/** Two bars run hot at a time, then cool. Plays once, when it comes into view. */
function Lanes() {
  const figure = useRef<HTMLElement>(null);
  const seen = useInView(figure, { once: true, amount: 0.6 });
  return (
    <figure ref={figure} className="mt-5 max-w-2xl">
      <div className="space-y-1.5" role="img" aria-label="Six sections. Two are written at a time while the others wait.">
        {SECTIONS.map((title, i) => (
          <div
            key={title}
            className="slug flex min-h-10 items-center py-1.5 pl-5 text-[0.9375rem] font-medium"
            style={{ "--row": Math.floor(i / 2), "--late": i % 2 } as CSSProperties}
          >
            <span className={cx("slug-heat", seen && "lane")} />
            {title}
          </div>
        ))}
      </div>
      <figcaption className="mt-3 text-sm text-lead">Two at a time in this example. The server decides how many.</figcaption>
    </figure>
  );
}
