/* Mirrors docs/API.md. */
export type Status = "queued" | "running" | "completed" | "failed" | "cancelled";
export type Stage = "routing" | "research" | "planning" | "writing" | "editing" | "images" | "seo";
export type StageState = "pending" | "active" | "done" | "skipped";
export type Mode = "closed_book" | "hybrid" | "open_book";

export type Tone = "auto" | "professional" | "conversational" | "technical" | "persuasive" | "witty";
export type Length = "short" | "medium" | "long";
export type BlogKind = "auto" | "explainer" | "tutorial" | "news_roundup" | "comparison" | "system_design";
export type Research = "auto" | "always" | "never";

export interface CreateBlog {
  topic: string;
  as_of?: string;
  tone?: Tone;
  audience?: string;
  length?: Length;
  blog_kind?: BlogKind;
  research?: Research;
  language?: string;
  include_images?: boolean;
}

export interface Task {
  id: number;
  title: string;
  goal: string;
  bullets: string[];
  target_words: number;
  tags: string[];
  requires_research: boolean;
  requires_citations: boolean;
  requires_code: boolean;
}
export interface Plan {
  blog_title: string;
  audience: string;
  tone: string;
  blog_kind: string;
  constraints: string[];
  tasks: Task[];
}
export interface Evidence {
  title: string;
  url: string;
  published_at: string | null;
  snippet: string | null;
  source: string | null;
}
export interface Section {
  task_id: number;
  title: string;
  state: "pending" | "writing" | "done";
  markdown: string;
  word_count: number;
}
export interface BlogImage {
  id: string;
  url: string;
  alt: string;
  caption: string;
  state: "generating" | "done" | "failed";
}

export interface SeoCheck {
  id: string;
  label: string;
  status: "pass" | "warn" | "fail";
  detail: string;
}
export interface Seo {
  score: number;
  meta_title: string;
  meta_description: string;
  slug: string;
  keywords: string[];
  checks: SeoCheck[];
  readability: { flesch: number; label: string };
}

export interface BlogSummary {
  id: string;
  title: string;
  topic: string;
  status: Status;
  stage: Stage | null;
  favorite: boolean;
  word_count: number;
  reading_minutes: number;
  seo_score: number | null;
  blog_kind: string | null;
  excerpt: string;
  cover_url: string | null;
  demo: boolean;
  created_at: string;
  updated_at: string;
}

export interface StageInfo {
  stage: Stage;
  state: StageState;
  started_at: string | null;
  finished_at: string | null;
}
export interface RunError {
  code: string;
  message: string;
}
export interface Blog extends BlogSummary {
  input: Required<CreateBlog>;
  mode: Mode | null;
  mode_reason: string | null;
  queries: string[];
  stages: StageInfo[];
  evidence: Evidence[];
  plan: Plan | null;
  sections: Section[];
  images: BlogImage[];
  /** Rises when the title or the text changes. Sent with every edit so that no tab erases another one's work. */
  text_version: number;
  markdown: string;
  seo: Seo | null;
  error: RunError | null;
  duration_ms: number | null;
}

export interface BlogList {
  items: BlogSummary[];
  total: number;
  limit: number;
  offset: number;
}

export interface Config {
  version: string;
  demo_mode: boolean;
  research_available: boolean;
  images_available: boolean;
  model: string;
  image_provider: "huggingface" | "gemini" | "demo" | null;
  limits: { max_active_per_workspace: number; blogs_per_day: number };
}

export interface Stats {
  total: number;
  completed: number;
  words: number;
  sources: number;
  avg_seo_score: number | null;
  avg_duration_ms: number | null;
  by_day: { date: string; count: number; words: number }[];
}

export type RunEvent =
  | { type: "snapshot"; data: Blog }
  | { type: "stage"; data: { stage: Stage; state: StageState } }
  | { type: "route"; data: { mode: Mode; reason: string; queries: string[] } }
  | { type: "evidence"; data: { items: Evidence[] } }
  | { type: "plan"; data: { plan: Plan; sections: Section[] } }
  | { type: "section_delta"; data: { task_id: number; text: string } }
  | { type: "section"; data: Section }
  | { type: "image"; data: BlogImage }
  | { type: "done"; data: Blog }
  | { type: "failed"; data: { error: RunError } }
  | { type: "cancelled"; data: Record<string, never> };

export type ExportFormat = "md" | "html" | "docx" | "zip";
