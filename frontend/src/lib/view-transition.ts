import { flushSync } from "react-dom";
import { isReduced } from "./motion";
import { looksDifferent, setTheme } from "./preferences";
import type { ThemePreference } from "./preferences";

/** Named elements that carry from one screen to the next. One name means one element per page. */
export const CARRY = { title: "blog-title", cover: "blog-cover", sheet: "blog-sheet" } as const;
export const headingName = (index: number) => `heading-${index}`;
export const imageName = (id: string) => `image-${id.replace(/[^\w-]/g, "")}`;

export const canTransition = () => typeof document.startViewTransition === "function" && !isReduced();

/**
 * Applies a state change as a view transition, or at once when the browser or the person prefers
 * that. `kind` is set on the root while it runs, so CSS can choreograph each kind differently.
 * Returns a function that finishes the animation immediately.
 */
export function transition(kind: string, update: () => void): () => void {
  if (!canTransition()) {
    update();
    return () => {};
  }
  const root = document.documentElement;
  root.dataset.transition = kind;
  const running = document.startViewTransition(() => flushSync(update));
  const clear = () => {
    if (root.dataset.transition === kind) delete root.dataset.transition;
  };
  // A hidden tab or a newer transition skips this one. The state change has still been applied.
  running.ready.catch(() => {});
  running.updateCallbackDone.catch(() => {});
  running.finished.then(clear, clear);
  return () => running.skipTransition();
}

/** The new theme spreads from the control that was used, like heat through metal. */
export function changeTheme(theme: ThemePreference, from?: Element | null) {
  if (!looksDifferent(theme)) return setTheme(theme);
  const box = from?.getBoundingClientRect();
  const root = document.documentElement.style;
  root.setProperty("--from-x", box ? `${box.left + box.width / 2}px` : "50%");
  root.setProperty("--from-y", box ? `${box.top + box.height / 2}px` : "0px");
  transition("theme", () => setTheme(theme));
}
