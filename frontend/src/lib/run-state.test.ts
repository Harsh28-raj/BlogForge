import { describe, expect, it } from "vitest";
import { makeBlog, makeRunning, plan, planSections } from "@/test/fixtures";
import type { RunEvent } from "./api/types";
import { initRun, reduceRun } from "./run-state";

const play = (events: RunEvent[], start = initRun(makeRunning())) => events.reduce((state, event, i) => reduceRun(state, event, i * 1000), start);
const planned: RunEvent = { type: "plan", data: { plan, sections: planSections } };

describe("reduceRun", () => {
  it("appends interleaved deltas to their own sections", () => {
    const { blog } = play([
      planned,
      { type: "section_delta", data: { task_id: 1, text: "Hello" } },
      { type: "section_delta", data: { task_id: 2, text: "Other" } },
      { type: "section_delta", data: { task_id: 1, text: " world" } },
    ]);
    expect(blog.sections.map((s) => [s.markdown, s.state])).toEqual([
      ["Hello world", "writing"],
      ["Other", "writing"],
    ]);
    expect(blog.title).toBe("Clocks, explained");
  });

  it("keeps sections that did not change identical, so they do not render again", () => {
    const before = play([planned]);
    const after = reduceRun(before, { type: "section_delta", data: { task_id: 1, text: "x" } });
    expect(after.blog.sections[1]).toBe(before.blog.sections[1]);
    expect(after.blog.sections[0]).not.toBe(before.blog.sections[0]);
  });

  it("lets the finished section replace accumulated text", () => {
    const state = play([
      planned,
      { type: "section_delta", data: { task_id: 1, text: "draft" } },
      { type: "section", data: { task_id: 1, title: "Part 1", state: "done", markdown: "Final", word_count: 1 } },
    ]);
    expect(state.blog.sections[0]).toMatchObject({ markdown: "Final", state: "done" });
    expect(state.hot[1]).toBeUndefined();
  });

  it("replaces everything on a snapshot, so a reconnect cannot duplicate text", () => {
    const partial = makeRunning({ sections: [{ ...planSections[0]!, state: "writing", markdown: "Hello" }] });
    const state = play([planned, { type: "section_delta", data: { task_id: 1, text: "Hello" } }, { type: "snapshot", data: partial }]);
    expect(state.blog).toBe(partial);
    expect(state.hot).toEqual({});
  });

  it("groups text that arrives together and keeps the hot tail equal to the end of the text", () => {
    let state = play([planned]);
    for (let i = 0; i < 60; i++) state = reduceRun(state, { type: "section_delta", data: { task_id: 1, text: `w${i} ` } }, 10_000 + i * 50);
    const tail = state.hot[1]!.map((chunk) => chunk.text).join("");
    expect(state.hot[1]!.length).toBeLessThanOrEqual(10);
    expect(state.blog.sections[0]!.markdown.endsWith(tail)).toBe(true);
  });

  it("records stages, images and endings", () => {
    const state = play([
      { type: "stage", data: { stage: "routing", state: "done" } },
      { type: "stage", data: { stage: "research", state: "skipped" } },
      { type: "image", data: { id: "i", url: "", alt: "A", caption: "", state: "generating" } },
      { type: "image", data: { id: "i", url: "/api/v1/images/i", alt: "A", caption: "", state: "done" } },
      { type: "failed", data: { error: { code: "provider_error", message: "No answer" } } },
    ]);
    expect(state.blog.stages.slice(0, 2).map((s) => s.state)).toEqual(["done", "skipped"]);
    expect(state.blog.images).toHaveLength(1);
    expect(state.blog).toMatchObject({ status: "failed", error: { message: "No answer" } });
    expect(play([{ type: "done", data: makeBlog() }]).blog.status).toBe("completed");
  });

  it("ignores unknown events and deltas for unknown sections", () => {
    const state = initRun(makeRunning());
    expect(reduceRun(state, { type: "later" } as unknown as RunEvent)).toBe(state);
    expect(reduceRun(state, { type: "section_delta", data: { task_id: 9, text: "x" } })).toBe(state);
  });
});
