import type { Stage } from "@/lib/api/types";
import { STAGE_LABEL } from "@/lib/labels";

const TEXT: [Stage, string][] = [
  ["routing", "Decides whether the topic needs current sources, some sources, or none at all, and says why."],
  ["research", "Searches the web when it is needed and keeps the title, date and link of each source it will use."],
  ["planning", "Sets the title, the reader and the tone, then splits the article into sections with a goal and a length for each."],
  ["writing", "Gives each section to its own agent. Several write at a time and the rest wait their turn, so they finish in any order."],
  ["editing", "Joins the sections in order and works out where an image would help."],
  ["images", "Draws those images and places them with a caption and alt text."],
  ["seo", "Scores the finished article with fixed rules, not a model, and lists what to fix."],
];
export const STAGES = TEXT.map(([id, text]) => ({ id, name: STAGE_LABEL[id], text }));
export const SECTIONS = [
  "Why wall clocks mislead",
  "Counting events",
  "Comparing two histories",
  "What to do with a conflict",
  "The cost of tracking",
  "When to use something else",
];
