import type { ReactNode } from "react";
import { Check, CircleAlert, CircleSlash, Clock, Flame, FlaskConical } from "lucide-react";
import type { Status } from "@/lib/api/types";
import { cx } from "@/lib/cx";
import { STATUS_LABEL } from "@/lib/labels";

const ICON = { queued: Clock, running: Flame, completed: Check, failed: CircleAlert, cancelled: CircleSlash };
const TONE: Record<Status, string> = {
  queued: "text-lead",
  running: "bg-molten text-molten-ink px-1.5 rounded-metal",
  completed: "text-cooled",
  failed: "text-danger",
  cancelled: "text-lead",
};

export function StatusBadge({ status, label }: { status: Status; label?: string }) {
  const Icon = ICON[status];
  return (
    <span className={cx("inline-flex items-center gap-1.5 text-sm font-semibold whitespace-nowrap", TONE[status])}>
      <Icon aria-hidden className="size-4" />
      {label ?? STATUS_LABEL[status]}
    </span>
  );
}

export function DemoTag({ label = "Sample output" }: { label?: string }) {
  return (
    <span
      className="inline-flex items-center gap-1.5 rounded-metal border border-control px-1.5 text-sm font-medium whitespace-nowrap"
      title="Written by scripted sample providers, not by a live model. Its sources are placeholders."
    >
      <FlaskConical aria-hidden className="size-3.5" />
      {label}
    </span>
  );
}

export function EmptyState({ title, children, action }: { title: string; children: ReactNode; action?: ReactNode }) {
  return (
    <div className="border-t border-line py-12">
      <h2 className="font-display text-2xl font-semibold">{title}</h2>
      <div className="mt-2 max-w-[56ch] text-lead">{children}</div>
      {action && <div className="mt-6 flex flex-wrap gap-3">{action}</div>}
    </div>
  );
}

export function ErrorState({ title, message, action }: { title: string; message: string; action?: ReactNode }) {
  return (
    <div role="alert" className="border-l-4 border-danger bg-sheet p-5">
      <h2 className="font-semibold">{title}</h2>
      <p className="mt-1 max-w-[60ch] text-lead">{message}</p>
      {action && <div className="mt-4 flex flex-wrap gap-3">{action}</div>}
    </div>
  );
}

export function Skeleton({ className }: { className?: string }) {
  return <div aria-hidden className={cx("breathe rounded-metal bg-slug", className)} />;
}
