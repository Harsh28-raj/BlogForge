import { useEffect, useRef } from "react";

/** Puts keyboard and screen reader users at the start of what is on screen now. */
export function focusStart(selector = "main h1") {
  const target = document.querySelector<HTMLElement>(selector) ?? document.querySelector<HTMLElement>("main");
  if (!target) return;
  if (!target.matches("a, button, input, textarea, select, [tabindex]")) target.tabIndex = -1;
  target.focus({ preventScroll: true });
}

/**
 * When `view` changes and the focused element went away with the old view, focus moves to `selector`
 * instead of falling to the top of the document. Focus that is still somewhere is never taken.
 */
export function useKeepFocus(view: string, selector?: string) {
  const last = useRef<Element | null>(null);
  useEffect(() => {
    const remember = (event: FocusEvent) => (last.current = event.target as Element);
    last.current = document.activeElement;
    document.addEventListener("focusin", remember);
    return () => document.removeEventListener("focusin", remember);
  }, []);
  useEffect(() => {
    const active = document.activeElement;
    if ((!active || active === document.body) && last.current && !last.current.isConnected) focusStart(selector);
    // Only a new view can take the focused element away.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [view]);
}
