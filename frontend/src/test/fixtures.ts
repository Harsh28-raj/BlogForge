import type { Blog, Config, Stage } from "@/lib/api/types";

const STAGES: Stage[] = ["routing", "research", "planning", "writing", "editing", "images", "seo"];
const AT = "2026-05-01T10:00:00Z";

export const config: Config = {
  version: "test",
  demo_mode: false,
  research_available: true,
  images_available: true,
  model: "test-model",
  image_provider: "gemini",
  limits: { max_active_per_workspace: 2, blogs_per_day: 10 },
};

export function makeBlog(overrides: Partial<Blog> = {}): Blog {
  return {
    id: "b1",
    title: "Clocks",
    topic: "How clocks work",
    status: "completed",
    stage: null,
    favorite: false,
    word_count: 420,
    reading_minutes: 2,
    seo_score: 90,
    blog_kind: "explainer",
    excerpt: "An excerpt.",
    cover_url: null,
    demo: false,
    created_at: AT,
    updated_at: AT,
    input: { topic: "How clocks work", as_of: "2026-05-01", tone: "auto", audience: "", length: "medium", blog_kind: "auto", research: "auto", language: "English", include_images: true },
    mode: "closed_book",
    mode_reason: "Stable topic.",
    queries: [],
    stages: STAGES.map((stage) => ({ stage, state: "done", started_at: AT, finished_at: AT })),
    evidence: [],
    plan: null,
    sections: [],
    images: [],
    text_version: 1,
    markdown: "# Clocks\n\n## First\n\nOne.\n\n## Second\n\nTwo.\n",
    seo: {
      score: 90,
      meta_title: "Clocks",
      meta_description: "About clocks",
      slug: "clocks",
      keywords: ["clock"],
      checks: [{ id: "title", label: "Title length", status: "pass", detail: "Good" }],
      readability: { flesch: 60, label: "Plain English" },
    },
    error: null,
    duration_ms: 40_000,
    ...overrides,
  };
}

export const makeRunning = (overrides: Partial<Blog> = {}) =>
  makeBlog({
    status: "running",
    stage: "routing",
    markdown: "",
    seo: null,
    seo_score: null,
    duration_ms: null,
    stages: STAGES.map((stage, i) => ({ stage, state: i === 0 ? "active" : "pending", started_at: i === 0 ? AT : null, finished_at: null })),
    ...overrides,
  });

export const plan = {
  blog_title: "Clocks, explained",
  audience: "Developers",
  tone: "technical",
  blog_kind: "explainer",
  constraints: [],
  tasks: [1, 2].map((id) => ({
    id,
    title: `Part ${id}`,
    goal: "Explain",
    bullets: [],
    target_words: 100,
    tags: [],
    requires_research: false,
    requires_citations: false,
    requires_code: false,
  })),
};
export const planSections = plan.tasks.map((t) => ({ task_id: t.id, title: t.title, state: "pending" as const, markdown: "", word_count: 0 }));
