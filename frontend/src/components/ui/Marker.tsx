import * as m from "motion/react-m";
import { cx } from "@/lib/cx";
import { SPRING } from "@/lib/motion";

/**
 * Shows which of several neighbours is chosen, and slides when the choice moves. Render it inside the
 * chosen one, which needs `relative isolate z-10`. One id per group on a page.
 */
export const Marker = ({ id, className }: { id: string; className?: string }) => (
  <m.span layoutId={id} aria-hidden transition={SPRING.shift} className={cx("absolute", className)} />
);
