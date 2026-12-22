import { useId } from "react";
import type { ReactNode } from "react";
import { CircleAlert } from "lucide-react";
import { cx } from "@/lib/cx";
import { Marker } from "./Marker";

export const inputClass =
  "w-full min-h-11 rounded-control border border-control bg-sheet px-3 py-2 text-ink placeholder:text-lead aria-invalid:border-danger aria-invalid:border-2";

interface FieldProps {
  label: string;
  hint?: ReactNode;
  error?: string;
  className?: string;
  children: (props: { id: string; "aria-describedby": string | undefined; "aria-invalid": true | undefined }) => ReactNode;
}

export function Field({ label, hint, error, className, children }: FieldProps) {
  const id = useId();
  const describedBy = [error && `${id}-error`, hint && `${id}-hint`].filter(Boolean).join(" ") || undefined;
  return (
    <div className={className}>
      <label htmlFor={id} className="mb-1.5 block font-semibold">
        {label}
      </label>
      {children({ id, "aria-describedby": describedBy, "aria-invalid": error ? true : undefined })}
      {error && <FieldError id={`${id}-error`}>{error}</FieldError>}
      {hint && (
        <p id={`${id}-hint`} className="mt-1.5 text-sm text-lead">
          {hint}
        </p>
      )}
    </div>
  );
}

export function FieldError({ id, children }: { id?: string; children: ReactNode }) {
  return (
    <p id={id} role="alert" className="mt-1.5 flex items-start gap-1.5 text-sm font-medium text-danger">
      <CircleAlert aria-hidden className="mt-0.5 size-4 shrink-0" />
      {children}
    </p>
  );
}

interface ChoiceProps<T extends string> {
  legend: string;
  name: string;
  value: T;
  options: { value: T; label: string; detail?: string }[];
  onChange: (value: T) => void;
  hint?: ReactNode;
  className?: string;
}

/** A radio group drawn as joined segments. Real radios keep arrow keys and form semantics. */
export function Choice<T extends string>({ legend, name, value, options, onChange, hint, className }: ChoiceProps<T>) {
  return (
    <fieldset className={className}>
      <legend className="mb-1.5 font-semibold">{legend}</legend>
      <div className="flex flex-col gap-px overflow-hidden rounded-control border border-control bg-line sm:flex-row">
        {options.map((option) => (
          <label
            key={option.value}
            className={cx(
              "flex min-h-11 flex-1 cursor-pointer flex-col justify-center px-3.5 py-2 transition-colors duration-150",
              "has-focus-visible:relative has-focus-visible:z-10 has-focus-visible:outline-2 has-focus-visible:-outline-offset-2 has-focus-visible:outline-current",
              value === option.value ? "relative isolate z-10 text-sheet" : "bg-sheet hover:bg-slug",
            )}
          >
            {value === option.value && <Marker id={`choice-${name}`} className="inset-0 -z-10 bg-ink" />}
            <input
              type="radio"
              className="sr-only"
              name={name}
              value={option.value}
              checked={value === option.value}
              onChange={() => onChange(option.value)}
            />
            <span className="font-medium">{option.label}</span>
            {option.detail && <span className={cx("text-sm", value !== option.value && "text-lead")}>{option.detail}</span>}
          </label>
        ))}
      </div>
      {hint && <p className="mt-1.5 text-sm text-lead">{hint}</p>}
    </fieldset>
  );
}
