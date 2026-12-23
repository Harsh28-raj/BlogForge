import { AnimatePresence } from "motion/react";
import * as m from "motion/react-m";
import { Check, CircleAlert, Info, X } from "lucide-react";
import { cx } from "@/lib/cx";
import { DUR, EASE, SPRING } from "@/lib/motion";
import { useStore } from "@/lib/store";
import { dismissToast, toastStore } from "@/lib/toast";

const ICON = { info: Info, success: Check, error: CircleAlert };

export function Toaster() {
  const toasts = useStore(toastStore);
  return (
    <div
      role="status"
      className="stay-toasts no-print pointer-events-none fixed inset-x-3 bottom-[calc(5rem+env(safe-area-inset-bottom))] z-50 flex flex-col items-end gap-2 md:right-6 md:bottom-6 md:left-auto"
    >
      <AnimatePresence mode="popLayout">
        {toasts.map(({ id, tone, message }) => {
          const Icon = ICON[tone];
          return (
            <m.div
              key={id}
              layout="position"
              // A sort slid in from the edge of the tray.
              initial={{ opacity: 0, x: 90 }}
              animate={{ opacity: 1, x: 0, transition: { ...SPRING.slide, opacity: { duration: DUR.micro } } }}
              exit={{ opacity: 0, x: 40, transition: { duration: DUR.exit, ease: EASE.exit } }}
              className="pointer-events-auto flex w-full max-w-sm items-center gap-3 rounded-control border border-line bg-sheet py-1 pr-1 pl-4 shadow-(--shadow)"
            >
              <Icon aria-hidden className={cx("size-5 shrink-0", tone === "error" ? "text-danger" : tone === "success" ? "text-cooled" : "text-lead")} />
              <p className="flex-1 py-2 text-[0.9375rem]">{message}</p>
              <button type="button" aria-label="Dismiss" className="grid size-11 place-items-center rounded-control hover:bg-slug" onClick={() => dismissToast(id)}>
                <X aria-hidden className="size-4" />
              </button>
            </m.div>
          );
        })}
      </AnimatePresence>
    </div>
  );
}
