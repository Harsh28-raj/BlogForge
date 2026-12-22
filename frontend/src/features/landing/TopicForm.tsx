import { useId, useState } from "react";
import type { FormEvent } from "react";
import { Link } from "react-router";
import { Button } from "@/components/ui/Button";
import { FieldError } from "@/components/ui/Field";
import { ApiError, errorMessage } from "@/lib/api/client";
import { todayIso } from "@/lib/format";
import { CARRY } from "@/lib/view-transition";
import { STARTERS, topicError } from "../composer/topic";
import { useCreateBlog } from "../composer/useCreateBlog";

export function TopicForm() {
  const id = useId();
  const [topic, setTopic] = useState("");
  const [touched, setTouched] = useState(false);
  const create = useCreateBlog();
  // The new blog takes a moment to open. Until then a second press must not start a second run.
  const starting = create.isPending || create.isSuccess;
  const serverError = create.error && ((create.error instanceof ApiError && create.error.fields?.topic) || errorMessage(create.error));
  const error = (touched && topicError(topic)) || serverError || undefined;

  function submit(event: FormEvent) {
    event.preventDefault();
    if (starting) return;
    setTouched(true);
    if (topicError(topic)) {
      document.getElementById(id)?.focus();
      return;
    }
    // The person's own date: near midnight the server may already be a day ahead or behind.
    create.mutate({ topic: topic.trim(), as_of: todayIso() });
  }

  return (
    <form onSubmit={submit} noValidate>
      <label htmlFor={id} className="block text-lg font-semibold">
        What should it write about?
      </label>
      <div className="mt-2 rounded-control border border-control bg-sheet p-1.5 has-[textarea:focus-visible]:outline-2 has-[textarea:focus-visible]:outline-offset-2 has-[textarea:focus-visible]:outline-ink">
        <textarea
          id={id}
          style={starting ? { viewTransitionName: CARRY.title } : undefined}
          rows={2}
          value={topic}
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? `${id}-error` : `${id}-hint`}
          placeholder="How vector clocks order events across servers"
          className="block w-full resize-none bg-transparent px-2.5 py-2 text-lg leading-snug outline-none placeholder:text-lead"
          onChange={(event) => {
            setTopic(event.target.value);
            if (create.isError) create.reset();
          }}
          onKeyDown={(event) => {
            if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
              event.preventDefault();
              event.currentTarget.form?.requestSubmit();
            }
          }}
        />
        <div className="flex flex-wrap items-center justify-between gap-2">
          <Link
            to={topic.trim() ? `/app/new?topic=${encodeURIComponent(topic.trim())}` : "/app/new"}
            className="inline-flex min-h-11 items-center px-2.5 text-[0.9375rem] font-medium underline decoration-control underline-offset-4 hover:decoration-current"
          >
            More options
          </Link>
          <Button type="submit" variant="primary" busy={starting} className="px-6">
            {starting ? "Starting" : "Write blog"}
          </Button>
        </div>
      </div>
      {error ? (
        <FieldError id={`${id}-error`}>{error}</FieldError>
      ) : (
        <p id={`${id}-hint`} className="mt-2 text-[0.9375rem] text-lead">
          No account needed. Your blogs are kept under a private id in this browser.
        </p>
      )}
      <div className="mt-4">
        <p className="text-[0.9375rem] font-semibold">Or start from one of these</p>
        <ul className="mt-1 divide-y divide-line border-y border-line max-sm:hidden">
          {STARTERS.slice(0, 3).map((starter) => (
            <li key={starter}>
              <button type="button" className="min-h-11 w-full py-2 text-left hover:underline" onClick={() => setTopic(starter)}>
                {starter}
              </button>
            </li>
          ))}
        </ul>
        <button type="button" className="min-h-11 text-left underline decoration-control underline-offset-4 sm:hidden" onClick={() => setTopic(STARTERS[1]!)}>
          {STARTERS[1]}
        </button>
      </div>
    </form>
  );
}
