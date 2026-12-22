import type { CreateBlog } from "@/lib/api/types";
import { todayIso } from "@/lib/format";
import { KIND_LABEL, LENGTH_LABEL, RESEARCH_LABEL, TONE_LABEL } from "@/lib/labels";

export const TOPIC_MIN = 3;
export const TOPIC_MAX = 500;

export function topicError(topic: string): string | undefined {
  const length = topic.trim().length;
  if (length === 0) return "Enter a topic first.";
  if (length < TOPIC_MIN) return `Use at least ${TOPIC_MIN} characters.`;
  if (length > TOPIC_MAX) return `Shorten the topic to ${TOPIC_MAX} characters. It has ${length}.`;
  return undefined;
}

export const STARTERS = [
  "How vector clocks order events across servers",
  "Postgres or SQLite for a small web app",
  "Set up a CI pipeline for a Python monorepo",
  "What changed in browser CSS this month",
];

export type Values = Required<CreateBlog>;
const defaults = (): Values => ({
  topic: "",
  as_of: todayIso(),
  tone: "auto",
  audience: "",
  length: "medium",
  blog_kind: "auto",
  research: "auto",
  language: "English",
  include_images: true,
});

/** The composer with everything filled in, as an address that survives a reload or a new tab. */
export function composerLink(input: CreateBlog): string {
  const initial = defaults();
  const params = new URLSearchParams();
  for (const key of Object.keys(initial) as (keyof Values)[])
    if (input[key] !== undefined && input[key] !== initial[key]) params.set(key, String(input[key]));
  return `/app/new?${params}`;
}

/** Reads such an address back. Values this form does not offer are ignored. */
export function valuesFrom(params: URLSearchParams): Values {
  const initial = defaults();
  const pick = <T extends string>(key: keyof Values, allowed: Record<T, unknown>, fallback: T) => {
    const value = params.get(key);
    return value !== null && Object.hasOwn(allowed, value) ? (value as T) : fallback;
  };
  return {
    topic: params.get("topic") ?? initial.topic,
    as_of: params.get("as_of") ?? initial.as_of,
    tone: pick("tone", TONE_LABEL, initial.tone),
    audience: params.get("audience") ?? initial.audience,
    length: pick("length", LENGTH_LABEL, initial.length),
    blog_kind: pick("blog_kind", KIND_LABEL, initial.blog_kind),
    research: pick("research", RESEARCH_LABEL, initial.research),
    language: params.get("language") ?? initial.language,
    include_images: params.get("include_images") !== "false",
  };
}
