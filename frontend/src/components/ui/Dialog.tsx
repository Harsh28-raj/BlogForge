import { useEffect, useId, useRef, useState } from "react";
import type { ReactNode } from "react";
import { X } from "lucide-react";
import { cx } from "@/lib/cx";
import { focusStart } from "@/lib/focus";
import { Button } from "./Button";

interface DialogProps {
  open: boolean;
  onClose: () => void;
  title: string;
  /** Keeps the title for screen readers only. */
  hideTitle?: boolean;
  side?: "center" | "right";
  className?: string;
  children: ReactNode;
}

export function Dialog({ open, onClose, title, hideTitle, side = "center", className, children }: DialogProps) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  // Content outlives `open` by the length of the exit transition, so the dialog never closes empty.
  const [mounted, setMounted] = useState(open);
  if (open && !mounted) setMounted(true);

  useEffect(() => {
    if (open) return;
    const timer = setTimeout(() => setMounted(false), 200);
    return () => clearTimeout(timer);
  }, [open]);

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog || !open) return;
    const opener = document.activeElement;
    dialog.showModal();
    return () => {
      dialog.close();
      if (opener instanceof HTMLElement && opener.isConnected) opener.focus({ preventScroll: true });
      // The page moved on while the dialog was open.
      else focusStart();
    };
  }, [open]);

  return (
    // A click on the backdrop reaches the dialog element itself. Escape is the keyboard equivalent.
    // eslint-disable-next-line jsx-a11y/click-events-have-key-events, jsx-a11y/no-noninteractive-element-interactions
    <dialog
      ref={ref}
      data-side={side}
      aria-labelledby={titleId}
      className={cx("sheet", className)}
      onCancel={(event) => {
        if (event.target !== event.currentTarget) return;
        event.preventDefault();
        onClose();
      }}
      onClick={(event) => event.target === event.currentTarget && onClose()}
    >
      {mounted && (
        <div className={cx("flex max-h-[inherit] flex-col", side === "right" && "h-full")}>
          <header className={cx(hideTitle ? "sr-only" : "flex items-center justify-between gap-4 border-b border-line py-2 pr-2 pl-5")}>
            <h2 id={titleId} className="font-display text-xl font-semibold">
              {title}
            </h2>
            {!hideTitle && (
              <Button variant="ghost" icon aria-label="Close" onClick={onClose}>
                <X aria-hidden className="size-5" />
              </Button>
            )}
          </header>
          {children}
        </div>
      )}
    </dialog>
  );
}

interface ConfirmProps {
  open: boolean;
  title: string;
  body: ReactNode;
  confirmLabel: string;
  cancelLabel?: string;
  busy?: boolean;
  onConfirm: () => void;
  onClose: () => void;
}

export function ConfirmDialog({ open, title, body, confirmLabel, cancelLabel = "Keep it", busy, onConfirm, onClose }: ConfirmProps) {
  return (
    <Dialog open={open} onClose={onClose} title={title} className="max-w-md">
      <div className="p-5">
        <div className="text-lead">{body}</div>
        <div className="mt-6 flex flex-wrap justify-end gap-3">
          <Button onClick={onClose}>{cancelLabel}</Button>
          <Button variant="danger" busy={busy} onClick={onConfirm}>
            {confirmLabel}
          </Button>
        </div>
      </div>
    </Dialog>
  );
}
