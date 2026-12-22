import { useEffect, useRef, useState } from "react";
import type { CSSProperties, RefObject } from "react";
import { RotateCcw } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { Sparks } from "@/components/ui/Sparks";
import { HERO } from "@/lib/motion";
import { useReducedMotion } from "@/lib/preferences";
import type { SparkField } from "@/lib/sparks";

const LINES = ["One topic in,", "a researched", "article out."];
const LETTERS = LINES.map((line, l) => {
  const start = LINES.slice(0, l).join("").length;
  return { line, start, letters: [...line].map((char, i) => ({ char, n: start + i })) };
});
const TOTAL = LINES.join("").length;
/** How far heat from the pointer reaches, in pixels. */
const REACH = 150;

/** The headline is cast in front of you: metal is poured into each letter, sparks fly, and it cools to ink. */
export function Hero() {
  const reduced = useReducedMotion();
  const [cast, setCast] = useState(0);
  const sparks = useRef<SparkField | null>(null);
  const headline = useRef<HTMLSpanElement>(null);
  usePour(sparks, headline, cast, reduced);
  useWarmth(headline, cast, reduced);

  return (
    <div className="relative">
      <h1 className="relative font-display text-[clamp(2.75rem,8.2vw,7.5rem)] leading-none font-semibold tracking-[-0.025em]">
        <span className="sr-only">{LINES.join(" ")}</span>
        <span ref={headline} key={cast} aria-hidden>
          {LETTERS.map(({ line, start, letters }) => (
            <span
              key={line}
              className="slug cast-line mb-[0.09em] block w-fit pt-[0.1em] pr-[0.35em] pb-[0.2em] pl-[0.3em] whitespace-pre"
              style={{ "--n": start, "--count": letters.length } as CSSProperties}
            >
              {letters.map(({ char, n }) => (
                <span key={n} data-n={n} className="letter" style={{ "--n": n } as CSSProperties}>
                  {char}
                  <span className="letter-fill">{char}</span>
                  <span className="letter-warm">{char}</span>
                </span>
              ))}
            </span>
          ))}
        </span>
      </h1>
      <Sparks fieldRef={sparks} className="-inset-x-4 -top-20 h-[calc(100%+7rem)] w-[calc(100%+2rem)]" />
      {!reduced && (
        <Button variant="ghost" className="mt-3 -ml-4 text-lead" onClick={() => setCast((n) => n + 1)}>
          <RotateCcw aria-hidden className="size-4" />
          Cast it again
        </Button>
      )}
    </div>
  );
}

/** The falling stream and its sparks. The letters themselves are CSS, timed by the same tokens. */
function usePour(sparks: RefObject<SparkField | null>, headline: RefObject<HTMLElement | null>, cast: number, reduced: boolean) {
  useEffect(() => {
    const field = sparks.current;
    const root = headline.current;
    const canvas = root?.closest("div")?.querySelector("canvas");
    if (!field || !root || !canvas || reduced) return;
    const letters = [...root.querySelectorAll<HTMLElement>("[data-n]")];
    const styles = getComputedStyle(root);
    const hot = styles.getPropertyValue("--molten");
    const white = styles.getPropertyValue("--molten-high");
    const begin = performance.now() + HERO.wait * 1000;
    let struck = -1;

    field.paint((context, now) => {
      const at = (now - begin) / (HERO.letter * 1000);
      if (at < 0) return true;
      const index = Math.floor(at);
      const letter = letters[index];
      if (!letter || index >= TOTAL) return false;
      if (!letter.textContent?.trim()) return true;
      const box = letter.getBoundingClientRect();
      const origin = canvas.getBoundingClientRect();
      const x = box.left - origin.left + box.width * (at - index);
      const y = box.top - origin.top + box.height * 0.62;
      const top = Math.max(0, y - 260);
      const fall = context.createLinearGradient(0, top, 0, y);
      fall.addColorStop(0, "transparent");
      fall.addColorStop(0.35, hot);
      fall.addColorStop(1, white);
      const width = 5 + Math.sin(now / 24) * 1.2;
      context.fillStyle = fall;
      context.beginPath();
      context.moveTo(x - width * 0.35, top);
      context.lineTo(x + width * 0.35, top);
      context.lineTo(x + width, y);
      context.lineTo(x - width, y);
      context.fill();
      if (struck !== index) {
        struck = index;
        field.burst(x, y, 6, { speed: 340, spread: 1.25, life: 0.6, size: 2.4 });
      }
      return true;
    });
    return () => field.stop();
  }, [sparks, headline, cast, reduced]);
}

/** Letters near the pointer warm up quickly and cool slowly. Only opacity changes. */
function useWarmth(headline: RefObject<HTMLElement | null>, cast: number, reduced: boolean) {
  useEffect(() => {
    const root = headline.current?.parentElement;
    if (!root || reduced) return;
    let letters: { element: HTMLElement; x: number; y: number; heat: number }[] = [];
    let frame = 0;

    const measure = () => {
      letters = [...root.querySelectorAll<HTMLElement>(".letter-warm")].map((element) => {
        const box = element.getBoundingClientRect();
        return { element, x: box.left + box.width / 2 + scrollX, y: box.top + box.height / 2 + scrollY, heat: 0 };
      });
    };
    const apply = (x: number, y: number) => {
      for (const letter of letters) {
        const near = 1 - Math.hypot(letter.x - x, letter.y - y) / REACH;
        const heat = near > 0 ? Math.round(near ** 0.8 * 20) / 20 : 0;
        if (heat === letter.heat) continue;
        letter.element.style.transitionDuration = heat > letter.heat ? "120ms" : "1200ms";
        letter.element.style.opacity = String(heat);
        letter.heat = heat;
      }
    };
    const move = ({ pointerType, pageX, pageY }: PointerEvent) => {
      if (pointerType !== "mouse") return;
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        if (!letters.length) measure();
        apply(pageX, pageY);
      });
    };
    const leave = () => {
      cancelAnimationFrame(frame);
      apply(-9999, -9999);
      letters = [];
    };
    root.addEventListener("pointermove", move);
    root.addEventListener("pointerleave", leave);
    return () => {
      cancelAnimationFrame(frame);
      root.removeEventListener("pointermove", move);
      root.removeEventListener("pointerleave", leave);
    };
  }, [headline, cast, reduced]);
}
