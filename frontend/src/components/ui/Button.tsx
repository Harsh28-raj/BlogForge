import type { ButtonHTMLAttributes, ComponentProps } from "react";
import { LoaderCircle } from "lucide-react";
import { Link } from "react-router";
import { cx } from "@/lib/cx";

type Variant = "primary" | "solid" | "outline" | "ghost" | "danger";

const VARIANTS: Record<Variant, string> = {
  // Molten is reserved for the one action a screen is about.
  primary: "bg-molten text-molten-ink hover:brightness-105 active:brightness-95",
  solid: "bg-ink text-sheet hover:opacity-90 active:opacity-80",
  outline: "border border-control bg-sheet text-ink hover:bg-slug active:bg-slug",
  ghost: "text-ink hover:bg-slug active:bg-line",
  danger: "border border-danger bg-sheet text-danger hover:bg-danger hover:text-sheet",
};

function classes(variant: Variant, icon: boolean, className?: string) {
  return cx(
    "inline-flex min-h-11 shrink-0 select-none items-center justify-center gap-2 rounded-control font-semibold whitespace-nowrap text-[0.9375rem]",
    "transition-[background-color,color,opacity,filter] duration-150 disabled:cursor-not-allowed disabled:opacity-55",
    icon ? "w-11" : "px-4",
    VARIANTS[variant],
    className,
  );
}

interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: Variant;
  /** Square, icon-only. Needs an aria-label. */
  icon?: boolean;
  busy?: boolean;
}

export function Button({ variant = "outline", icon = false, busy = false, className, children, disabled, ...rest }: ButtonProps) {
  return (
    <button type="button" className={classes(variant, icon, className)} disabled={disabled || busy} aria-busy={busy || undefined} {...rest}>
      {busy && <LoaderCircle aria-hidden className="size-4 animate-spin" />}
      {!(busy && icon) && children}
    </button>
  );
}

export function ButtonLink({ variant = "outline", icon = false, className, ...rest }: ComponentProps<typeof Link> & { variant?: Variant; icon?: boolean }) {
  return <Link className={classes(variant, icon, className)} {...rest} />;
}
