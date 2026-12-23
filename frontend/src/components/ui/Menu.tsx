import { useEffect, useId, useRef, useState } from "react";
import type { KeyboardEvent, ReactNode } from "react";
import { AnimatePresence } from "motion/react";
import * as m from "motion/react-m";
import { DUR, EASE } from "@/lib/motion";
import { Button } from "./Button";

export interface MenuItem {
  label: string;
  detail?: string;
  icon?: ReactNode;
  onSelect: () => void;
}

export function Menu({ label, icon, items, busy }: { label: string; icon?: ReactNode; items: MenuItem[]; busy?: boolean }) {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const id = useId();

  useEffect(() => {
    if (!open) return;
    list.current?.querySelector<HTMLElement>("[role=menuitem]")?.focus();
    const outside = (event: PointerEvent) => !root.current?.contains(event.target as Node) && setOpen(false);
    document.addEventListener("pointerdown", outside);
    return () => document.removeEventListener("pointerdown", outside);
  }, [open]);

  const close = () => {
    setOpen(false);
    root.current?.querySelector<HTMLElement>("[aria-haspopup]")?.focus();
  };

  function onKeyDown(event: KeyboardEvent) {
    const all = [...(list.current?.querySelectorAll<HTMLElement>("[role=menuitem]") ?? [])];
    const index = all.indexOf(document.activeElement as HTMLElement);
    const move = { ArrowDown: (index + 1) % all.length, ArrowUp: (index - 1 + all.length) % all.length, Home: 0, End: all.length - 1 }[event.key];
    if (move !== undefined) {
      event.preventDefault();
      all[move]?.focus();
    } else if (event.key === "Escape") {
      event.preventDefault();
      close();
    } else if (event.key === "Tab") setOpen(false);
  }

  return (
    <div ref={root} className="relative">
      <Button busy={busy} aria-haspopup="menu" aria-expanded={open} aria-controls={open ? id : undefined} onClick={() => setOpen(!open)}>
        {!busy && icon}
        {label}
      </Button>
      <AnimatePresence>
        {open && (
          <m.div
            ref={list}
            id={id}
            role="menu"
            aria-label={label}
            tabIndex={-1}
            onKeyDown={onKeyDown}
            // Poured down from the button. The negative insets leave room for the shadow.
            initial={{ clipPath: "inset(-2rem -2rem 100% -2rem)" }}
            animate={{ clipPath: "inset(-2rem -2rem -2.5rem -2rem)", transition: { duration: DUR.enter, ease: EASE.pour } }}
            exit={{ opacity: 0, transition: { duration: DUR.exit, ease: EASE.exit } }}
            className="absolute right-0 z-30 mt-1.5 w-68 rounded-control border border-line bg-sheet p-1 shadow-(--shadow)"
          >
            {items.map((item) => (
              <button
                key={item.label}
                type="button"
                role="menuitem"
                tabIndex={-1}
                className="flex min-h-11 w-full items-center gap-3 rounded px-3 py-2 text-left hover:bg-slug focus-visible:-outline-offset-2"
                onClick={() => {
                  close();
                  item.onSelect();
                }}
              >
                {item.icon}
                <span>
                  <span className="block font-medium">{item.label}</span>
                  {item.detail && <span className="block text-sm text-lead">{item.detail}</span>}
                </span>
              </button>
            ))}
          </m.div>
        )}
      </AnimatePresence>
    </div>
  );
}
