import type { BlogKind, Length, Mode, Research, Stage, Status, Tone } from "./api/types";

export const STAGE_LABEL: Record<Stage, string> = {
  routing: "Routing",
  research: "Research",
  planning: "Planning",
  writing: "Writing",
  editing: "Editing",
  images: "Images",
  seo: "SEO check",
};
export const STAGE_DOING: Record<Stage, string> = {
  routing: "Deciding how much research this needs",
  research: "Searching for sources",
  planning: "Planning the sections",
  writing: "Writing several sections at a time",
  editing: "Joining the sections into one article",
  images: "Drawing the images",
  seo: "Checking search readiness",
};
export const STATUS_LABEL: Record<Status, string> = {
  queued: "Waiting to start",
  running: "Writing",
  completed: "Ready",
  failed: "Failed",
  cancelled: "Stopped",
};
export const MODE_LABEL: Record<Mode, string> = {
  closed_book: "General knowledge only",
  hybrid: "Knowledge and sources",
  open_book: "Current sources",
};
export const TONE_LABEL: Record<Tone, string> = {
  auto: "Let it decide",
  professional: "Professional",
  conversational: "Conversational",
  technical: "Technical",
  persuasive: "Persuasive",
  witty: "Witty",
};
export const KIND_LABEL: Record<BlogKind, string> = {
  auto: "Let it decide",
  explainer: "Explainer",
  tutorial: "Tutorial",
  news_roundup: "News roundup",
  comparison: "Comparison",
  system_design: "System design",
};
export const LENGTH_LABEL: Record<Length, { name: string; detail: string }> = {
  short: { name: "Short", detail: "3 to 4 sections" },
  medium: { name: "Medium", detail: "5 to 7 sections" },
  long: { name: "Long", detail: "7 to 9 sections" },
};
export const RESEARCH_LABEL: Record<Research, { name: string; detail: string }> = {
  auto: { name: "When needed", detail: "The topic decides" },
  always: { name: "Always", detail: "Search the web first" },
  never: { name: "Never", detail: "General knowledge only" },
};

/** Plans come from a model, so a kind may be a value this client has no label for. */
export const kindLabel = (kind: string | null) =>
  kind ? (kind !== "auto" && KIND_LABEL[kind as BlogKind]) || sentence(kind) : null;
export const sentence = (text: string) => {
  const clean = text.replace(/_/g, " ").trim();
  return clean.charAt(0).toUpperCase() + clean.slice(1);
};
