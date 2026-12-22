import { useRef, useState } from "react";
import type { FormEvent } from "react";
import { ChevronDown } from "lucide-react";
import { useSearchParams } from "react-router";
import { Button, ButtonLink } from "@/components/ui/Button";
import { Choice, Field, FieldError, inputClass } from "@/components/ui/Field";
import { ApiError, errorMessage } from "@/lib/api/client";
import { useConfig } from "@/lib/api/queries";
import type { BlogKind, CreateBlog, Length, Research, Tone } from "@/lib/api/types";
import { cx } from "@/lib/cx";
import { duration, todayIso } from "@/lib/format";
import { KIND_LABEL, LENGTH_LABEL, RESEARCH_LABEL, TONE_LABEL } from "@/lib/labels";
import { usePageTitle } from "@/lib/page";
import { CARRY } from "@/lib/view-transition";
import { STARTERS, TOPIC_MAX, topicError } from "./topic";
import { useCreateBlog } from "./useCreateBlog";

type Values = Required<CreateBlog>;
type Errors = Partial<Record<keyof CreateBlog, string>>;

const LANGUAGES = ["English", "Hindi", "Spanish", "French", "German", "Portuguese", "Japanese", "Arabic", "Chinese"];
const ADVANCED: (keyof CreateBlog)[] = ["tone", "audience", "blog_kind", "language", "as_of", "include_images", "research"];

function validate(values: Values): Errors {
  const errors: Errors = {};
  const topic = topicError(values.topic);
  if (topic) errors.topic = topic;
  if (values.audience.length > 120) errors.audience = "Keep this under 120 characters.";
  if (!values.language.trim()) errors.language = "Enter a language.";
  else if (values.language.length > 40) errors.language = "Keep this under 40 characters.";
  if (!/^\d{4}-\d{2}-\d{2}$/.test(values.as_of)) errors.as_of = "Choose a date.";
  return errors;
}

export function Composer() {
  usePageTitle("New blog");
  const [params] = useSearchParams();
  const { data: config } = useConfig();
  const create = useCreateBlog();
  const form = useRef<HTMLFormElement>(null);
  const [submitted, setSubmitted] = useState(false);
  const [showMore, setShowMore] = useState(false);
  const [values, setValues] = useState<Values>(() => ({
    topic: params.get("topic") ?? "",
    as_of: todayIso(),
    tone: "auto",
    audience: "",
    length: "medium",
    blog_kind: "auto",
    research: "auto",
    language: "English",
    include_images: true,
  }));

  const serverFields = create.error instanceof ApiError ? (create.error.fields as Errors | null) : null;
  const errors: Errors = { ...serverFields, ...(submitted ? validate(values) : null) };

  /** Brings the first problem into view, opening the options panel when it hides there. */
  function reveal(found: Errors) {
    if (ADVANCED.some((key) => found[key])) setShowMore(true);
    requestAnimationFrame(() => form.current?.querySelector<HTMLElement>("[aria-invalid=true]")?.focus());
  }

  function set<K extends keyof Values>(key: K, value: Values[K]) {
    setValues((current) => ({ ...current, [key]: value }));
    if (create.isError) create.reset();
  }

  function submit(event: FormEvent) {
    event.preventDefault();
    setSubmitted(true);
    const found = validate(values);
    if (Object.keys(found).length) {
      reveal(found);
      return;
    }
    create.mutate(
      { ...values, topic: values.topic.trim(), audience: values.audience.trim(), language: values.language.trim() },
      { onError: (error) => error instanceof ApiError && error.fields && reveal(error.fields as Errors) },
    );
  }

  const noResearch = config && !config.research_available;
  const noImages = config && !config.images_available;
  const knownFields = Object.keys(serverFields ?? {}).some((key) => key in values);
  const limited = create.error instanceof ApiError && create.error.code === "rate_limited" ? (create.error.retryAfter ?? null) : null;

  return (
    <div className="px-4 pt-8 md:px-8 md:pt-12">
      <div className="grid grid-cols-1 gap-x-16 gap-y-10 lg:grid-cols-[minmax(0,44rem)_minmax(16rem,20rem)]">
        <form ref={form} onSubmit={submit} noValidate>
          <h1 className="font-display text-4xl font-semibold md:text-5xl">New blog</h1>

          <Field
            className="mt-8"
            label="Topic"
            error={errors.topic}
            hint={values.topic.length > TOPIC_MAX - 100 ? `${values.topic.trim().length} of ${TOPIC_MAX} characters` : "A question or a specific angle works better than a single word."}
          >
            {(props) => (
              <textarea
                {...props}
                rows={3}
                value={values.topic}
                style={create.isPending || create.isSuccess ? { viewTransitionName: CARRY.title } : undefined}
                className={cx(inputClass, "resize-y text-lg leading-snug")}
                onChange={(event) => set("topic", event.target.value)}
              />
            )}
          </Field>

          <Choice
            className="mt-7"
            legend="Length"
            name="length"
            value={values.length}
            onChange={(length: Length) => set("length", length)}
            options={(Object.keys(LENGTH_LABEL) as Length[]).map((value) => ({ value, label: LENGTH_LABEL[value].name, detail: LENGTH_LABEL[value].detail }))}
          />

          <Choice
            className="mt-7"
            legend="Web research"
            name="research"
            value={values.research}
            onChange={(research: Research) => set("research", research)}
            options={(Object.keys(RESEARCH_LABEL) as Research[]).map((value) => ({ value, label: RESEARCH_LABEL[value].name, detail: RESEARCH_LABEL[value].detail }))}
            hint={noResearch && "This server has no search provider, so it will write from general knowledge."}
          />
          {errors.research && <FieldError>{errors.research}</FieldError>}

          <div className="mt-7 border-y border-line">
            <button
              type="button"
              aria-expanded={showMore}
              aria-controls="more-options"
              className="flex min-h-14 w-full items-center justify-between gap-4 py-3.5 text-left"
              onClick={() => setShowMore(!showMore)}
            >
              <span>
                <span className="block font-semibold">More options</span>
                <span className="block text-[0.9375rem] text-lead">Format, tone, reader, language, images, date</span>
              </span>
              <ChevronDown aria-hidden className={cx("size-5 transition-transform duration-200", showMore && "rotate-180")} />
            </button>
            <div id="more-options" hidden={!showMore} className="pt-2 pb-7">
              <div className="grid grid-cols-1 gap-x-6 gap-y-6 sm:grid-cols-2">
                <Field label="Format" error={errors.blog_kind}>
                  {(props) => (
                    <select {...props} className={inputClass} value={values.blog_kind} onChange={(event) => set("blog_kind", event.target.value as BlogKind)}>
                      {Object.entries(KIND_LABEL).map(([value, label]) => (
                        <option key={value} value={value}>
                          {label}
                        </option>
                      ))}
                    </select>
                  )}
                </Field>
                <Field label="Tone" error={errors.tone}>
                  {(props) => (
                    <select {...props} className={inputClass} value={values.tone} onChange={(event) => set("tone", event.target.value as Tone)}>
                      {Object.entries(TONE_LABEL).map(([value, label]) => (
                        <option key={value} value={value}>
                          {label}
                        </option>
                      ))}
                    </select>
                  )}
                </Field>
                <Field label="Reader" error={errors.audience} hint="For example, backend developers new to Kafka. Leave empty to let it decide." className="sm:col-span-2">
                  {(props) => <input {...props} className={inputClass} value={values.audience} onChange={(event) => set("audience", event.target.value)} />}
                </Field>
                <Field label="Language" error={errors.language}>
                  {(props) => (
                    <>
                      <input {...props} list="languages" className={inputClass} value={values.language} onChange={(event) => set("language", event.target.value)} />
                      <datalist id="languages">
                        {LANGUAGES.map((language) => (
                          <option key={language} value={language} />
                        ))}
                      </datalist>
                    </>
                  )}
                </Field>
                <Field label="Write as of" error={errors.as_of} hint="Research looks for sources up to this date.">
                  {(props) => <input {...props} type="date" className={inputClass} value={values.as_of} onChange={(event) => set("as_of", event.target.value)} />}
                </Field>
                <div className="sm:col-span-2">
                  <label className="flex min-h-11 items-center gap-3">
                    <input
                      type="checkbox"
                      className="size-5 accent-(--ink)"
                      checked={values.include_images}
                      onChange={(event) => set("include_images", event.target.checked)}
                    />
                    <span className="font-medium">Draw images for the article</span>
                  </label>
                  {noImages && <p className="text-sm text-lead">This server has no image provider, so the article will have no images.</p>}
                </div>
              </div>
            </div>
          </div>

          {create.isError && !knownFields && (
            <div role="alert" className="mt-6 border-l-4 border-danger bg-sheet p-4">
              <p>{errorMessage(create.error)}</p>
              {limited && <p className="text-lead">You can try again in {duration(limited * 1000)}.</p>}
              {/* A short wait means that too many are being written now. A long one is the daily limit. */}
              {limited !== null && limited <= 60 && (
                <ButtonLink to="/app?status=running" className="mt-3">
                  See running blogs
                </ButtonLink>
              )}
            </div>
          )}

          <div className="mt-7 flex flex-wrap items-center gap-4">
            <Button type="submit" variant="primary" busy={create.isPending} className="px-7 max-sm:w-full">
              {create.isPending ? "Starting" : "Write blog"}
            </Button>
            {config?.demo_mode && <p className="basis-60 text-[0.9375rem] text-lead sm:flex-1">This server is in demo mode, so the article will be sample output.</p>}
          </div>
        </form>

        <aside aria-labelledby="starters" className="lg:pt-20">
          <h2 id="starters" className="font-semibold">
            Topics to try
          </h2>
          <ul className="mt-2 divide-y divide-line border-y border-line">
            {STARTERS.map((starter) => (
              <li key={starter}>
                <button
                  type="button"
                  className="min-h-12 w-full py-3 text-left hover:underline"
                  onClick={() => {
                    set("topic", starter);
                    form.current?.querySelector("textarea")?.focus();
                  }}
                >
                  {starter}
                </button>
              </li>
            ))}
          </ul>
          {config && (
            <p className="mt-5 text-[0.9375rem] text-lead">
              This server allows {config.limits.max_active_per_workspace} at once and {config.limits.blogs_per_day} a day.
            </p>
          )}
        </aside>
      </div>
    </div>
  );
}
