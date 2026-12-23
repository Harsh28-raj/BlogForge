import { act, screen, waitFor, within } from "@testing-library/react";
import { http, HttpResponse } from "msw";
import { describe, expect, it, vi } from "vitest";
import type { Blog } from "@/lib/api/types";
import { todayIso } from "@/lib/format";
import { makeBlog, makeRunning, plan, planSections } from "./fixtures";
import { renderApp } from "./render";
import { apiError, server, url } from "./server";

const list = (items: Blog[]) => HttpResponse.json({ items, total: items.length, limit: 20, offset: 0 });

/** An event stream the test can write to while the app is reading it. */
function liveStream() {
  let controller!: ReadableStreamDefaultController<Uint8Array>;
  const body = new ReadableStream<Uint8Array>({ start: (c) => void (controller = c) });
  return {
    response: () => new HttpResponse(body, { headers: { "Content-Type": "text/event-stream" } }),
    send: (event: string, data: unknown) => act(async () => controller.enqueue(new TextEncoder().encode(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`))),
  };
}

describe("landing", () => {
  it("starts a run from the first field on the page", async () => {
    const create = vi.fn();
    const running = makeRunning();
    server.use(
      http.post(url("/blogs"), async ({ request }) => (create(await request.json()), HttpResponse.json(running, { status: 202 }))),
      http.get(url("/blogs/b1"), () => HttpResponse.json(running)),
      http.get(url("/blogs/b1/events"), () => liveStream().response()),
    );
    const { user, router } = renderApp("/");
    await user.click(await screen.findByRole("button", { name: "Write blog" }));
    expect(screen.getByRole("alert")).toHaveTextContent("Enter a topic first.");
    await user.type(screen.getByLabelText("What should it write about?"), "  How clocks work  {Enter}");
    await waitFor(() => expect(router.state.location.pathname).toBe("/app/blogs/b1"));
    expect(create).toHaveBeenCalledWith({ topic: "How clocks work", as_of: todayIso() });
  });
});

describe("library", () => {
  it("shows blogs and keeps filters in the address", async () => {
    const queries: string[] = [];
    server.use(
      http.get(url("/blogs"), ({ request }) => {
        const params = new URL(request.url).searchParams;
        queries.push(params.toString());
        return list(params.get("status") === "failed" ? [] : [makeBlog()]);
      }),
    );
    const { user, router } = renderApp("/app?q=clo");
    expect(await screen.findByRole("link", { name: "Clocks" })).toHaveAttribute("href", "/app/blogs/b1");
    expect(queries[0]).toContain("q=clo");
    await user.click(screen.getByRole("button", { name: "Failed" }));
    expect(await screen.findByRole("heading", { name: "No blog matches" })).toBeInTheDocument();
    expect(router.state.location.search).toBe("?q=clo&status=failed");
    await user.click(screen.getByRole("button", { name: "Clear search and filters" }));
    expect(await screen.findByRole("link", { name: "Clocks" })).toBeInTheDocument();
    expect(screen.getByRole("searchbox")).toHaveValue("");
  });

  it("asks for queued and running blogs under Writing", async () => {
    const statuses: (string | null)[] = [];
    server.use(http.get(url("/blogs"), ({ request }) => (statuses.push(new URL(request.url).searchParams.get("status")), list([makeRunning({ status: "queued" })]))));
    const { user } = renderApp("/app");
    await user.click(await screen.findByRole("button", { name: "Writing" }));
    await waitFor(() => expect(statuses).toContain("active"));
  });

  it("asks before deleting", async () => {
    let blogs = [makeBlog()];
    server.use(
      http.get(url("/blogs"), () => list(blogs)),
      http.delete(url("/blogs/b1"), () => ((blogs = []), new HttpResponse(null, { status: 204 }))),
    );
    const { user } = renderApp("/app");
    await user.click(await screen.findByRole("button", { name: "Delete Clocks" }));
    const dialog = screen.getByRole("dialog", { name: "Delete this blog?" });
    expect(blogs).toHaveLength(1);
    await user.click(within(dialog).getByRole("button", { name: "Delete blog" }));
    expect(await screen.findByRole("heading", { name: "Nothing in the library yet" })).toBeInTheDocument();
  });

  it("undoes a favourite that the server refused", async () => {
    server.use(http.get(url("/blogs"), () => list([makeBlog()])), http.patch(url("/blogs/b1"), () => apiError(500, "internal_error", "Could not save.")));
    const { user } = renderApp("/app");
    const star = await screen.findByRole("button", { name: "Favourite Clocks" });
    await user.click(star);
    expect(await screen.findByText("Could not save.")).toBeInTheDocument();
    await waitFor(() => expect(star).toHaveAttribute("aria-pressed", "false"));
  });
});

describe("composer", () => {
  it("puts a server error beside its field, even inside the closed options", async () => {
    server.use(http.post(url("/blogs"), () => apiError(422, "validation_error", "Check the fields.", { language: "This language is not supported." })));
    const { user } = renderApp("/app/new?topic=Clocks%20at%20sea");
    const topic = await screen.findByLabelText("Topic");
    expect(topic).toHaveValue("Clocks at sea");
    expect(screen.getByLabelText("Language")).not.toBeVisible();
    await user.click(screen.getByRole("button", { name: "Write blog" }));
    expect(await screen.findByText("This language is not supported.")).toBeInTheDocument();
    const language = screen.getByLabelText("Language");
    expect(language).toBeVisible();
    expect(language).toHaveAccessibleDescription(/not supported/);
    await waitFor(() => expect(language).toHaveFocus());
  });
});

describe("blog screen", () => {
  it("follows a run and turns into the finished article", async () => {
    const stream = liveStream();
    const running = makeRunning();
    server.use(http.get(url("/blogs/b1"), () => HttpResponse.json(running)), http.get(url("/blogs/b1/events"), stream.response));
    renderApp("/app/blogs/b1");
    expect(await screen.findByRole("button", { name: "Stop" })).toBeInTheDocument();
    await stream.send("snapshot", running);
    await stream.send("plan", { plan, sections: planSections });
    await stream.send("section_delta", { task_id: 1, text: "Fresh words" });
    const slug = await screen.findByRole("article", { name: "Part 1. Writing" });
    await waitFor(() => expect(slug).toHaveTextContent("Fresh words"));
    expect(screen.getByRole("article", { name: "Part 2. Waiting" })).toBeInTheDocument();
    await stream.send("section", { task_id: 1, title: "Part 1", state: "done", markdown: "## Part 1\n\nFresh words.", word_count: 2 });
    expect(await screen.findByRole("article", { name: "Part 1. Set" })).toBeInTheDocument();
    await stream.send("done", makeBlog());
    expect(await screen.findByRole("heading", { level: 2, name: "Second" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Edit" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Stop" })).not.toBeInTheDocument();
  });

  it("keeps partial work after a failure and can start again", async () => {
    const failed = makeRunning({
      status: "failed",
      error: { code: "provider_error", message: "The model stopped answering." },
      plan,
      sections: [{ ...planSections[0]!, state: "done", markdown: "## Part 1\n\nSaved text.", word_count: 2 }, planSections[1]!],
    });
    const retry = vi.fn();
    server.use(
      http.get(url("/blogs/b1"), () => HttpResponse.json(failed)),
      http.post(url("/blogs/b1/retry"), () => (retry(), HttpResponse.json(makeRunning(), { status: 202 }))),
      http.get(url("/blogs/b1/events"), () => liveStream().response()),
    );
    const { user } = renderApp("/app/blogs/b1");
    expect(await screen.findByText(/The model stopped answering/)).toBeInTheDocument();
    expect(screen.getByText("Saved text.")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Write it again" }));
    expect(await screen.findByRole("button", { name: "Stop" })).toBeInTheDocument();
    expect(retry).toHaveBeenCalledOnce();
  });

  it("shows where a stopped run stopped, although that stage is waiting again", async () => {
    const stopped = makeRunning({
      status: "cancelled",
      stage: "planning",
      stages: makeRunning().stages.map((s, i) => ({ ...s, state: i < 2 ? "done" : "pending", started_at: null })),
    });
    server.use(http.get(url("/blogs/b1"), () => HttpResponse.json(stopped)));
    renderApp("/app/blogs/b1");
    const stages = await screen.findByRole("list", { name: "Stages" });
    expect(within(stages).getByText("Planning").parentElement).toHaveTextContent("Planningstopped");
    expect(within(stages).getByText("Writing").parentElement).toHaveTextContent("Writingwaiting");
  });

  it("puts a refused heading beside the section picker and leaves the source list out of it", async () => {
    const markdown = "# Clocks\n\n## First\n\nOne.\n\n## Sources\n\n- [A](https://example.com)\n";
    server.use(
      http.get(url("/blogs/b1"), () => HttpResponse.json(makeBlog({ markdown }))),
      http.post(url("/blogs/b1/refine"), () => apiError(422, "validation_error", "Check the fields.", { heading: "There is no section with this heading." })),
    );
    const { user } = renderApp("/app/blogs/b1");
    await user.click(await screen.findByRole("button", { name: "Refine" }));
    const section = screen.getByLabelText("Section");
    expect(within(section).getAllByRole("option").map((o) => o.textContent)).toEqual(["First"]);
    await user.click(screen.getByRole("button", { name: "Shorter" }));
    await user.click(screen.getByRole("button", { name: "Rewrite section" }));
    await waitFor(() => expect(section).toHaveAccessibleDescription("There is no section with this heading."));
  });

  it("saves edits with the keyboard and guards unsaved ones", async () => {
    let blog = makeBlog();
    const patch = vi.fn();
    server.use(
      http.get(url("/blogs/b1"), () => HttpResponse.json(blog)),
      http.patch(url("/blogs/b1"), async ({ request }) => {
        const body = (await request.json()) as Partial<Blog>;
        patch(body);
        blog = { ...blog, ...body };
        return HttpResponse.json(blog);
      }),
    );
    const { user, router } = renderApp("/app/blogs/b1?edit=1");
    const field = await screen.findByLabelText("Article in Markdown");
    await user.click(field);
    await user.keyboard("{Control>}{End}{/Control}More.");
    expect(screen.getByText("Unsaved changes")).toBeInTheDocument();
    await user.keyboard("{Control>}s{/Control}");
    expect(await screen.findByText("All changes saved")).toBeInTheDocument();
    expect(patch).toHaveBeenCalledWith({
      title: "Clocks",
      markdown: "# Clocks\n\n## First\n\nOne.\n\n## Second\n\nTwo.\nMore.",
      text_version: 1,
    });

    await user.type(field, "x");
    await user.click(screen.getAllByRole("link", { name: "Library" })[0]!);
    const dialog = await screen.findByRole("dialog", { name: "Leave without saving?" });
    await user.click(within(dialog).getByRole("button", { name: "Keep editing" }));
    expect(router.state.location.pathname).toBe("/app/blogs/b1");
  });

  it("changes nothing until a rewrite is accepted", async () => {
    const patch = vi.fn();
    server.use(
      http.get(url("/blogs/b1"), () => HttpResponse.json(makeBlog())),
      http.post(url("/blogs/b1/refine"), async ({ request }) => {
        expect(await request.json()).toEqual({ heading: "Second", section_index: 1, instruction: "Add one concrete, realistic example." });
        return HttpResponse.json({ markdown: "## Second\n\nBetter." });
      }),
      http.patch(url("/blogs/b1"), async ({ request }) => {
        const body = (await request.json()) as Partial<Blog>;
        patch(body);
        return HttpResponse.json(makeBlog(body));
      }),
    );
    const { user } = renderApp("/app/blogs/b1");
    await user.click(await screen.findByRole("button", { name: "Refine" }));
    await user.selectOptions(screen.getByLabelText("Section"), "Second");
    await user.click(screen.getByRole("button", { name: "Add an example" }));
    await user.click(screen.getByRole("button", { name: "Rewrite section" }));
    const accept = await screen.findByRole("button", { name: "Use rewritten" });
    expect(patch).not.toHaveBeenCalled();
    await user.click(accept);
    await waitFor(() => expect(patch).toHaveBeenCalledWith({ markdown: "# Clocks\n\n## First\n\nOne.\n\n## Second\n\nBetter.\n", text_version: 1 }));
  });

  it("names the exact section when headings repeat or carry markup", async () => {
    const refined = vi.fn();
    const patch = vi.fn();
    const markdown = "# T\n\n## Use `npm ci`\n\nOne.\n\n## Use `npm ci`\n\nTwo.\n";
    server.use(
      http.get(url("/blogs/b1"), () => HttpResponse.json(makeBlog({ markdown }))),
      http.post(url("/blogs/b1/refine"), async ({ request }) => (refined(await request.json()), HttpResponse.json({ markdown: "## Use `npm ci`\n\nBetter." }))),
      http.patch(url("/blogs/b1"), async ({ request }) => (patch(await request.json()), HttpResponse.json(makeBlog()))),
    );
    const { user } = renderApp("/app/blogs/b1");
    await user.click(await screen.findByRole("button", { name: "Refine" }));
    await user.selectOptions(screen.getByLabelText("Section"), screen.getAllByRole("option", { name: "Use npm ci" })[1]!);
    await user.click(screen.getByRole("button", { name: "Shorter" }));
    await user.click(screen.getByRole("button", { name: "Rewrite section" }));
    await user.click(await screen.findByRole("button", { name: "Use rewritten" }));
    await waitFor(() => expect(patch).toHaveBeenCalledOnce());
    expect(refined).toHaveBeenCalledWith(expect.objectContaining({ heading: "Use `npm ci`", section_index: 1 }));
    expect(patch).toHaveBeenCalledWith({ markdown: "# T\n\n## Use `npm ci`\n\nOne.\n\n## Use `npm ci`\n\nBetter.\n", text_version: 1 });
  });

  /** A server whose blog another tab has already moved to version 2. */
  function changedElsewhere(first: Blog, newest: Blog) {
    let blog = first;
    const patch = vi.fn();
    server.use(
      http.get(url("/blogs/b1"), () => HttpResponse.json(blog)),
      http.post(url("/blogs/b1/refine"), () => HttpResponse.json({ markdown: "## Second\n\nBetter." })),
      http.patch(url("/blogs/b1"), async ({ request }) => {
        const body = (await request.json()) as Partial<Blog>;
        if (blog === first) blog = newest;
        if (body.text_version !== blog.text_version) return apiError(409, "conflict", "Changed elsewhere.", { text_version: "Newer." });
        patch(body);
        blog = { ...blog, ...body, text_version: blog.text_version + 1 };
        return HttpResponse.json(blog);
      }),
    );
    return patch;
  }
  const theirs = makeBlog({ text_version: 2, markdown: "# Clocks\n\n## First\n\nTheirs.\n\n## Second\n\nTwo.\n" });

  it("keeps both texts when the blog was edited somewhere else", async () => {
    const patch = changedElsewhere(makeBlog(), theirs);
    const { user } = renderApp("/app/blogs/b1?edit=1");
    const field = await screen.findByLabelText<HTMLTextAreaElement>("Article in Markdown");
    await user.type(field, "Mine.");
    const mine = field.value;
    await user.keyboard("{Control>}s{/Control}");
    await user.click(await screen.findByRole("button", { name: "Load newer version" }));
    await waitFor(() => expect(field.value).toContain("Theirs."));
    await user.click(screen.getByRole("button", { name: "Switch to the other version" }));
    expect(field).toHaveValue(mine);
    expect(patch).not.toHaveBeenCalled();
    await user.keyboard("{Control>}s{/Control}");
    await waitFor(() => expect(patch).toHaveBeenCalledWith(expect.objectContaining({ text_version: 2, markdown: expect.stringContaining("Mine.") as string })));
  });

  it("saves over the newer version only when asked, and keeps that version in reach", async () => {
    const patch = changedElsewhere(makeBlog(), theirs);
    const { user } = renderApp("/app/blogs/b1?edit=1");
    const field = await screen.findByLabelText<HTMLTextAreaElement>("Article in Markdown");
    await user.type(field, "Mine.");
    await user.keyboard("{Control>}s{/Control}");
    await user.click(await screen.findByRole("button", { name: "Save mine over it" }));
    expect(await screen.findByText("All changes saved")).toBeInTheDocument();
    expect(patch).toHaveBeenCalledWith(expect.objectContaining({ text_version: 2, markdown: expect.stringContaining("Mine.") as string }));
    await user.click(screen.getByRole("button", { name: "Switch to the other version" }));
    expect(field.value).toContain("Theirs.");
  });

  it("puts an accepted rewrite into the newer version without losing its edits", async () => {
    const patch = changedElsewhere(makeBlog(), theirs);
    const { user } = renderApp("/app/blogs/b1");
    await user.click(await screen.findByRole("button", { name: "Refine" }));
    await user.selectOptions(screen.getByLabelText("Section"), "Second");
    await user.click(screen.getByRole("button", { name: "Shorter" }));
    await user.click(screen.getByRole("button", { name: "Rewrite section" }));
    await user.click(await screen.findByRole("button", { name: "Use rewritten" }));
    await user.click(await screen.findByRole("button", { name: "Load newer version" }));
    await waitFor(() => expect(screen.getByRole("button", { name: "Use rewritten" })).toBeEnabled());
    await user.click(screen.getByRole("button", { name: "Use rewritten" }));
    await waitFor(() => expect(patch).toHaveBeenCalledWith({ markdown: "# Clocks\n\n## First\n\nTheirs.\n\n## Second\n\nBetter.\n", text_version: 2 }));
  });

  it("joins a run that another tab has already started again", async () => {
    let blog = makeRunning({ status: "failed", error: { code: "timeout", message: "Took too long." } });
    server.use(
      http.get(url("/blogs/b1"), () => HttpResponse.json(blog)),
      http.post(url("/blogs/b1/retry"), () => ((blog = makeRunning()), apiError(409, "conflict", "Already running."))),
      http.get(url("/blogs/b1/events"), () => liveStream().response()),
    );
    const { user } = renderApp("/app/blogs/b1");
    await user.click(await screen.findByRole("button", { name: "Write it again" }));
    expect(await screen.findByRole("button", { name: "Stop" })).toBeInTheDocument();
    expect(screen.queryByText("Already running.")).not.toBeInTheDocument();
  });

  it("says that a blog is gone even when it is still in the cache", async () => {
    let gone = false;
    server.use(
      http.get(url("/blogs/b1"), () => (gone ? apiError(404, "not_found", "No such blog.") : HttpResponse.json(makeBlog()))),
      http.get(url("/blogs"), () => list([makeBlog()])),
    );
    const { client } = renderApp("/app/blogs/b1");
    await screen.findByRole("button", { name: "Edit" });
    gone = true;
    await act(() => client.invalidateQueries());
    expect(await screen.findByText("This blog is not in your workspace")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Edit" })).not.toBeInTheDocument();
  });

  it("carries every option into the composer when changing them", async () => {
    const input = { ...makeBlog().input, topic: "Clocks & time", tone: "witty", length: "long", language: "Hindi", include_images: false, as_of: "2026-05-01" } as const;
    server.use(http.get(url("/blogs/b1"), () => HttpResponse.json(makeRunning({ status: "cancelled", input }))));
    const { user } = renderApp("/app/blogs/b1");
    await user.click(await screen.findByRole("link", { name: "Change the options" }));
    expect(await screen.findByLabelText("Topic")).toHaveValue("Clocks & time");
    expect(screen.getByLabelText("Tone")).toHaveValue("witty");
    expect(screen.getByLabelText("Language")).toHaveValue("Hindi");
    expect(screen.getByLabelText("Write as of")).toHaveValue("2026-05-01");
    expect(screen.getByRole("radio", { name: /^Long/ })).toBeChecked();
    expect(screen.getByRole("checkbox", { name: "Draw images for the article" })).not.toBeChecked();
  });

  it("leaves a section open for reading when the run finishes, and then goes to the article", async () => {
    const stream = liveStream();
    server.use(
      http.get(url("/blogs/b1"), () => HttpResponse.json(makeRunning({ plan, sections: [{ ...planSections[0]!, state: "done", markdown: "## Part 1\n\nSaved text.", word_count: 2 }, planSections[1]!] }))),
      http.get(url("/blogs/b1/events"), () => stream.response()),
    );
    const { client, user } = renderApp("/app/blogs/b1");
    await user.click((await screen.findAllByRole("button", { name: /^Read / }))[0]!);
    const dialog = await screen.findByRole("dialog");
    act(() => void client.setQueriesData({ predicate: ({ queryKey }) => queryKey.includes("detail") }, makeBlog()));
    expect(await screen.findByRole("button", { name: "Edit", hidden: true })).toBeInTheDocument();
    expect(dialog).toHaveAttribute("open");
    await user.click(within(dialog).getByRole("button", { name: "Close" }));
    await waitFor(() => expect(screen.getByRole("heading", { level: 1 })).toHaveFocus());
  });

  it("moves focus along when editing starts and ends", async () => {
    server.use(http.get(url("/blogs/b1"), () => HttpResponse.json(makeBlog())));
    const { user } = renderApp("/app/blogs/b1");
    await user.click(await screen.findByRole("button", { name: "Edit" }));
    expect(await screen.findByRole("heading", { level: 1, name: "Editing" })).toHaveFocus();
    await user.click(screen.getByRole("button", { name: "Done" }));
    expect(await screen.findByRole("button", { name: "Edit" })).toHaveFocus();
  });

  it("never renders raw HTML or unsafe links from an article", async () => {
    const markdown = '# T\n\n<img src=x onerror="alert(1)">\n\n[bad](javascript:alert(1)) [good](https://example.com)\n\n![Pic](/api/v1/images/i1)\n*Caption*\n';
    server.use(http.get(url("/blogs/b1"), () => HttpResponse.json(makeBlog({ markdown }))));
    renderApp("/app/blogs/b1");
    expect(await screen.findByRole("img", { name: "Pic" })).toHaveAttribute("src", "http://api.test/api/v1/images/i1");
    expect(document.querySelector("[onerror]")).toBeNull();
    expect(document.querySelector('a[href^="javascript"]')).toBeNull();
    expect(screen.getByRole("link", { name: "good" })).toHaveAttribute("rel", expect.stringContaining("noopener"));
    expect(screen.getByText("Caption").tagName).toBe("FIGCAPTION");
  });

  it("explains a blog from another workspace", async () => {
    server.use(http.get(url("/blogs/b1"), () => apiError(404, "not_found", "No such blog.")));
    renderApp("/app/blogs/b1");
    expect(await screen.findByText("This blog is not in your workspace")).toBeInTheDocument();
  });
});

describe("settings and insights", () => {
  it("rejects a bad workspace id and opens a good one", async () => {
    const { user } = renderApp("/app/settings");
    const field = await screen.findByLabelText("Open another workspace");
    await user.type(field, "hello");
    await user.click(screen.getByRole("button", { name: "Open" }));
    expect(screen.getByRole("alert")).toHaveTextContent("That is not a workspace id.");
    await user.clear(field);
    await user.type(field, "11111111-1111-4111-8111-111111111111");
    await user.click(screen.getByRole("button", { name: "Open" }));
    expect(localStorage.getItem("blogforge.workspace")).toBe("11111111-1111-4111-8111-111111111111");
  });

  it("offers the chart as a table and by keyboard", async () => {
    const by_day = [
      { date: "2026-05-01", count: 0, words: 0 },
      { date: "2026-05-02", count: 3, words: 1200 },
    ];
    server.use(http.get(url("/stats"), () => HttpResponse.json({ total: 3, completed: 3, words: 1200, sources: 4, avg_seo_score: 82.4, avg_duration_ms: 61_000, by_day })));
    const { user } = renderApp("/app/insights");
    const chart = await screen.findByRole("slider", { name: "Blogs per day" });
    act(() => chart.focus());
    expect(chart).toHaveAttribute("aria-valuetext", "3 blogs on May 2, 2026");
    await user.keyboard("{ArrowLeft}");
    expect(chart).toHaveAttribute("aria-valuetext", "0 blogs on May 1, 2026");
    await user.click(screen.getByRole("button", { name: "Show table" }));
    expect(screen.getByRole("row", { name: /May 2, 2026 3 1,200/ })).toBeInTheDocument();
  });

  it("opens the command palette and jumps to a page", async () => {
    server.use(http.get(url("/blogs"), ({ request }) => list(request.url.includes("q=&") || !request.url.includes("q=") ? [makeBlog()] : [])));
    const { user, router } = renderApp("/app/settings");
    await screen.findByRole("heading", { name: "Settings", level: 1 });
    await user.keyboard("{Control>}k{/Control}");
    await user.type(await screen.findByRole("combobox"), "new blog{Enter}");
    await waitFor(() => expect(router.state.location.pathname).toBe("/app/new"));
  });
});
