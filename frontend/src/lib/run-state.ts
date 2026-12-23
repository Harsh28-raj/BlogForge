import type { Blog, RunEvent, Section, Stage } from "./api/types";
import { STAGE_LABEL } from "./labels";

/** A few words that arrived together. Each one is drawn hot, then cools, so it needs its own identity. */
export interface HotChunk {
  id: number;
  text: string;
  at: number;
}
export interface LogEntry {
  id: number;
  at: number;
  text: string;
}
export interface RunState {
  blog: Blog;
  /** Recently arrived text per section. It is the tail of that section's markdown. */
  hot: Record<number, HotChunk[]>;
  log: LogEntry[];
  /** When the server last said anything. Long silences are normal on a rate-limited model. */
  heard: number;
}

const CHUNK_MS = 140;
const MAX_CHUNKS = 10;
const MAX_LOG = 200;
let sequence = 0;

export const initRun = (blog: Blog, at = Date.now()): RunState => ({ blog, hot: {}, log: [], heard: at });

/** Pure: returns the same object when nothing changed, and keeps untouched sections identical for memo. */
export function reduceRun(state: RunState, event: RunEvent, at = Date.now()): RunState {
  const { blog } = state;
  const note = (text: string, next: Partial<RunState>): RunState => ({
    ...state,
    ...next,
    heard: at,
    log: [...state.log, { id: ++sequence, at, text }].slice(-MAX_LOG),
  });

  switch (event.type) {
    case "snapshot":
      return { blog: event.data, hot: {}, heard: at, log: state.log.length ? state.log : [{ id: ++sequence, at, text: "Connected to the run" }] };

    case "stage": {
      const { stage, state: stageState } = event.data;
      const iso = new Date(at).toISOString();
      const stages = blog.stages.map((s) =>
        s.stage !== stage
          ? s
          : {
              ...s,
              state: stageState,
              started_at: s.started_at ?? (stageState === "active" ? iso : null),
              finished_at: stageState === "done" || stageState === "skipped" ? iso : s.finished_at,
            },
      );
      const verb = { active: "started", done: "finished", skipped: "skipped", pending: "waiting" }[stageState];
      return note(`${STAGE_LABEL[stage]} ${verb}`, {
        blog: { ...blog, status: "running", stage: stageState === "active" ? stage : blog.stage, stages },
      });
    }

    case "route":
      return note(`${MODE_NOTE[event.data.mode]}`, {
        blog: { ...blog, mode: event.data.mode, mode_reason: event.data.reason, queries: event.data.queries },
      });

    case "evidence":
      return note(`${event.data.items.length} sources found`, { blog: { ...blog, evidence: event.data.items } });

    case "plan":
      return note(`Plan ready with ${event.data.sections.length} sections`, {
        blog: { ...blog, plan: event.data.plan, title: event.data.plan.blog_title || blog.title, sections: event.data.sections },
        hot: {},
      });

    case "section_delta": {
      const { task_id, text } = event.data;
      const index = blog.sections.findIndex((s) => s.task_id === task_id);
      const section = blog.sections[index];
      if (!section || !text) return state;
      const sections = blog.sections.slice();
      sections[index] = { ...section, state: "writing", markdown: section.markdown + text };
      const chunks = state.hot[task_id] ?? [];
      const last = chunks.at(-1);
      const nextChunks =
        last && at - last.at < CHUNK_MS
          ? [...chunks.slice(0, -1), { ...last, text: last.text + text }]
          : [...chunks, { id: ++sequence, text, at }].slice(-MAX_CHUNKS);
      const next = { ...state, heard: at, blog: { ...blog, sections }, hot: { ...state.hot, [task_id]: nextChunks } };
      return section.state === "pending"
        ? { ...next, log: [...state.log, { id: ++sequence, at, text: `Writing “${section.title}”` }].slice(-MAX_LOG) }
        : next;
    }

    case "section": {
      const section = event.data;
      const known = blog.sections.some((s) => s.task_id === section.task_id);
      const sections: Section[] = known
        ? blog.sections.map((s) => (s.task_id === section.task_id ? section : s))
        : [...blog.sections, section].sort((a, b) => a.task_id - b.task_id);
      const hot = { ...state.hot };
      delete hot[section.task_id];
      const next = { blog: { ...blog, sections }, hot };
      if (section.state === "done") return note(`Finished “${section.title}”, ${section.word_count} words`, next);
      // Writing with no text yet is a start, or a restart after an attempt that went wrong.
      const restarted = !!blog.sections.find((s) => s.task_id === section.task_id)?.markdown;
      return section.state === "writing" ? note(restarted ? `Starting “${section.title}” again` : `Writing “${section.title}”`, next) : { ...state, ...next, heard: at };
    }

    case "image": {
      const image = event.data;
      const known = blog.images.some((i) => i.id === image.id);
      const images = known ? blog.images.map((i) => (i.id === image.id ? image : i)) : [...blog.images, image];
      const verb = { generating: "Drawing image", done: "Image ready", failed: "Image failed" }[image.state];
      return note(`${verb}: ${image.alt}`, { blog: { ...blog, images } });
    }

    case "done":
      return note("Blog ready", { blog: event.data, hot: {} });
    case "failed":
      return note("Run failed", { blog: { ...blog, status: "failed", error: event.data.error }, hot: {} });
    case "cancelled":
      return note("Run stopped", { blog: { ...blog, status: "cancelled" }, hot: {} });
    default:
      // A newer server may add events this client does not know.
      return state;
  }
}

const MODE_NOTE = {
  closed_book: "Writing from general knowledge",
  hybrid: "Combining general knowledge with sources",
  open_book: "Relying on current sources",
};

export const currentStage = (blog: Blog): Stage | null =>
  blog.stages.find((s) => s.state === "active")?.stage ?? blog.stage;
