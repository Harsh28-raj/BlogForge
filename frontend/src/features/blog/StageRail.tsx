import { useEffect, useState } from "react";
import { Check, Minus, X } from "lucide-react";
import type { Stage, StageInfo } from "@/lib/api/types";
import { cx } from "@/lib/cx";
import { duration } from "@/lib/format";
import { STAGE_LABEL } from "@/lib/labels";

function useNow(enabled: boolean) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!enabled) return;
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [enabled]);
  return now;
}

export function Elapsed({ since }: { since: string }) {
  const now = useNow(true);
  return <span className="tabular-nums">{duration(now - Date.parse(since))}</span>;
}

/** Long silences are normal on a rate-limited model. Say so before anyone starts to worry. */
const QUIET_MS = 30_000;
export function Quiet({ since }: { since: number }) {
  const quiet = useNow(true) - since > QUIET_MS;
  return (
    <div role="status">
      {quiet && (
        <p className="mb-5 border-l-4 border-control bg-sheet px-4 py-3">
          Still working. The model limits how much it writes per minute, so pauses of a few minutes are normal. You can leave this page and
          come back later.
        </p>
      )}
    </div>
  );
}

/** The seven stages in order. A column beside the page on wide screens, a compact strip on narrow ones. */
export function StageRail({ stages, running, at }: { stages: StageInfo[]; running: boolean; /** The current stage, or the one a run stopped in. */ at: Stage | null }) {
  return (
    <ol aria-label="Stages" className="grid grid-cols-7 gap-1 lg:flex lg:flex-col lg:gap-0">
      {stages.map(({ stage, state, started_at, finished_at }, i) => {
        // A stopped stage goes back to "pending" on the server, so its place comes from the blog.
        const stopped = !running && stage === at && state !== "done" && state !== "skipped";
        const words = stopped ? "stopped" : { pending: "waiting", active: "in progress", done: "finished", skipped: "skipped" }[state];
        const took = state === "done" && started_at && finished_at ? Date.parse(finished_at) - Date.parse(started_at) : null;
        return (
          <li
            key={stage}
            aria-current={state === "active" && running ? "step" : undefined}
            className="relative flex flex-col gap-1.5 lg:min-h-11 lg:flex-row lg:items-center lg:gap-3"
          >
            {i < stages.length - 1 && (
              <span
                aria-hidden
                className="channel top-8.5 left-2.5 h-5 w-1 max-lg:hidden"
                data-flow={state === "done" || state === "skipped" ? "full" : state === "active" && running ? "part" : "none"}
              >
                <span />
              </span>
            )}
            <span
              aria-hidden
              className={cx(
                "slug slug-small grid h-6 w-full place-items-center overflow-hidden lg:size-6",
                state === "pending" && !stopped && "opacity-60",
                state === "skipped" && "opacity-60",
                stopped && "text-danger",
              )}
              data-heat={state === "active" && running ? "hot" : state === "done" ? "cool" : "cold"}
            >
              <span className="slug-heat" />
              {state === "done" && <Check className="size-4 text-cooled" />}
              {state === "skipped" && <Minus className="size-4" />}
              {stopped && <X className="size-4" />}
            </span>
            <span className={cx("text-[0.9375rem] max-lg:sr-only", state === "active" || stopped ? "font-semibold" : "text-lead")}>{STAGE_LABEL[stage]}</span>
            <span className={cx("ml-auto text-sm text-lead tabular-nums max-lg:sr-only", took === null && state !== "skipped" && !stopped && "sr-only")}>
              {took !== null ? duration(took) : words}
            </span>
          </li>
        );
      })}
    </ol>
  );
}
