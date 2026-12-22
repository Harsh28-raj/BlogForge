/* A small in-memory stand-in for the API in docs/API.md. Development and tests only.
     PORT=8010          where to listen
     MOCK_SPEED=1       2 is twice as fast, 0.5 half as fast
     MOCK_WRITERS=2     sections written at a time, like WORKER_CONCURRENCY on the real server
   Topics containing "fail" break half way through writing. The workspace SEEDED starts with blogs. */
import { randomUUID } from "node:crypto";
import http from "node:http";
import { clocks, databases, pickScript, pipeline, plate } from "./content.mjs";

const PORT = Number(process.env.PORT ?? 8010);
const SPEED = Number(process.env.MOCK_SPEED ?? 1);
const WRITERS = Number(process.env.MOCK_WRITERS ?? 2);
const SEEDED = "5eed0000-0000-4000-8000-000000000001";
const STAGES = ["routing", "research", "planning", "writing", "editing", "images", "seo"];
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

/** @type {Map<string, any>} */
const blogs = new Map();
const runs = new Map();
const images = new Map();
const seeded = new Set();

const now = () => new Date().toISOString();
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms / SPEED));
const words = (text) => text.split(/\s+/).filter((w) => /\w/.test(w)).length;

class HttpError extends Error {
  constructor(status, code, message, fields = null) {
    super(message);
    Object.assign(this, { status, code, fields });
  }
}

function blank(ws, input) {
  return {
    ws,
    id: randomUUID(),
    title: input.topic,
    topic: input.topic,
    status: "queued",
    stage: null,
    favorite: false,
    word_count: 0,
    reading_minutes: 0,
    seo_score: null,
    blog_kind: null,
    excerpt: "",
    cover_url: null,
    demo: true,
    created_at: now(),
    updated_at: now(),
    text_version: 1,
    input,
    mode: null,
    mode_reason: null,
    queries: [],
    stages: STAGES.map((stage) => ({ stage, state: "pending", started_at: null, finished_at: null })),
    evidence: [],
    plan: null,
    sections: [],
    images: [],
    markdown: "",
    seo: null,
    error: null,
    duration_ms: null,
  };
}
const publicBlog = (blog) => ({ ...blog, ws: undefined });
const summary = (b) =>
  Object.fromEntries(
    [
      "id",
      "title",
      "topic",
      "status",
      "stage",
      "favorite",
      "word_count",
      "reading_minutes",
      "seo_score",
      "blog_kind",
      "excerpt",
      "cover_url",
      "demo",
      "created_at",
      "updated_at",
    ].map((k) => [k, b[k]]),
  );

function measure(blog, script) {
  blog.word_count = words(blog.markdown);
  blog.reading_minutes = Math.max(1, Math.round(blog.word_count / 220));
  const images = (blog.markdown.match(/!\[/g) ?? []).length;
  const links = (blog.markdown.match(/\]\(https?:/g) ?? []).length;
  const title = blog.title.length;
  const checks = [
    { id: "title_length", label: "Title length", status: title <= 60 ? "pass" : "warn", detail: `${title} characters. Search results show about 60.` },
    { id: "description", label: "Search description", status: "pass", detail: `${script.description.length} characters` },
    { id: "headings", label: "Heading structure", status: "pass", detail: `${(blog.markdown.match(/^## /gm) ?? []).length} sections with clear headings` },
    {
      id: "length",
      label: "Article length",
      status: blog.word_count >= 600 ? "pass" : "warn",
      detail: `${blog.word_count} words. Aim for 600 or more on this topic.`,
    },
    {
      id: "links",
      label: "Links to sources",
      status: links ? "pass" : "fail",
      detail: links ? `${links} links to sources` : "There are no links. Add at least one source.",
    },
    { id: "alt", label: "Image descriptions", status: images ? "pass" : "warn", detail: images ? "Every image has alt text" : "The article has no image" },
  ];
  const score = Math.round((checks.reduce((sum, c) => sum + { pass: 1, warn: 0.5, fail: 0 }[c.status], 0) / checks.length) * 100);
  blog.seo_score = score;
  blog.seo = {
    score,
    meta_title: blog.title,
    meta_description: script.description,
    slug: blog.title
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-|-$/g, ""),
    keywords: script.keywords,
    checks,
    readability: { flesch: 61.4, label: "Plain English" },
  };
  blog.excerpt = (blog.markdown.split("\n").find((l) => l && !/^[#!*|>`-]/.test(l)) ?? "").replace(/[*_`]|\[|\]\([^)]*\)/g, "").slice(0, 220);
}

function assemble(blog, script) {
  const parts = [`# ${blog.title}`];
  script.tasks.forEach((_, i) => {
    parts.push(blog.sections[i].markdown);
    const image = blog.images[script.images.findIndex((im) => im.after === i)];
    if (image?.state === "done") parts.push(`![${image.alt}](${image.url})\n*${image.caption}*`);
  });
  if (blog.evidence.length) parts.push(`## Sources\n\n${blog.evidence.map((e) => `- [${e.title}](${e.url})`).join("\n")}`);
  return parts.join("\n\n") + "\n";
}
const planOf = (script) => ({
  blog_title: script.title,
  audience: script.audience,
  tone: script.tone,
  blog_kind: script.kind,
  constraints: ["No sales language", "Explain every term once"],
  tasks: script.tasks,
});

/** Runs one generation. Every step checks `run.stop` so that cancel and delete take effect at once. */
async function generate(blog) {
  const script = pickScript(blog.topic);
  const run = { stop: false, listeners: new Set(), sequence: 0 };
  runs.set(blog.id, run);
  const started = Date.now();
  const emit = (event, data) => {
    blog.updated_at = now();
    run.sequence++;
    for (const send of run.listeners) send(event, data, run.sequence);
  };
  const step = async (ms) => {
    await sleep(ms);
    if (run.stop) throw new Error("stopped");
  };
  const stage = (name, state) => {
    const info = blog.stages.find((s) => s.stage === name);
    info.state = state;
    if (state === "active") {
      info.started_at = now();
      blog.stage = name;
    } else info.finished_at = now();
    emit("stage", { stage: name, state });
  };
  try {
    await step(500);
    blog.status = "running";
    stage("routing", "active");
    await step(1100);
    Object.assign(blog, { mode: script.mode, mode_reason: script.reason, queries: script.queries });
    emit("route", { mode: script.mode, reason: script.reason, queries: script.queries });
    stage("routing", "done");
    if (script.queries.length && blog.input.research !== "never") {
      stage("research", "active");
      await step(1800);
      blog.evidence = script.evidence;
      emit("evidence", { items: script.evidence });
      stage("research", "done");
    } else stage("research", "skipped");
    stage("planning", "active");
    await step(1700);
    blog.plan = planOf(script);
    Object.assign(blog, { title: script.title, blog_kind: script.kind });
    blog.sections = script.tasks.map((t) => ({ task_id: t.id, title: t.title, state: "pending", markdown: "", word_count: 0 }));
    emit("plan", { plan: blog.plan, sections: blog.sections });
    stage("planning", "done");
    stage("writing", "active");
    const breaks = /fail/i.test(blog.topic);
    let next = 0;
    const write = async (i) => {
      const t = script.tasks[i];
      await step(350);
      const section = blog.sections[i];
      const full = `## ${t.title}\n\n${script.bodies[i]}`;
      const tokens = full.match(/\s*\S+/g);
      section.state = "writing";
      emit("section", { ...section });
      for (let at = 0; at < tokens.length;) {
        const size = 1 + ((at * 7 + i) % 4);
        const text = tokens.slice(at, at + size).join("");
        at += size;
        section.markdown += text;
        emit("section_delta", { task_id: t.id, text });
        await step(70 + ((at * 13 + i * 31) % 70));
        if (breaks && i === 1 && at > tokens.length / 2)
          throw new HttpError(502, "provider_error", "The writing model stopped answering. Wait a minute, then write it again.");
      }
      Object.assign(section, { state: "done", word_count: words(section.markdown) });
      emit("section", { ...section });
    };
    // Each writer takes the next waiting section, so the rest stay cold until one is free.
    const writer = async () => {
      while (next < script.tasks.length) await write(next++);
    };
    await Promise.all(Array.from({ length: WRITERS }, writer));
    stage("writing", "done");
    stage("editing", "active");
    await step(1200);
    stage("editing", "done");
    if (blog.input.include_images && script.images.length) {
      stage("images", "active");
      blog.images = script.images.map((im) => ({ id: randomUUID(), url: "", alt: im.alt, caption: im.caption, state: "generating" }));
      blog.images.forEach((im) => emit("image", { ...im }));
      await Promise.all(
        blog.images.map(async (im, i) => {
          await step(1800 + i * 1100);
          images.set(im.id, plate(i + blog.topic.length));
          Object.assign(im, { state: "done", url: `/api/v1/images/${im.id}` });
          emit("image", { ...im });
        }),
      );
      stage("images", "done");
    } else stage("images", "skipped");
    stage("seo", "active");
    blog.markdown = assemble(blog, script);
    blog.cover_url = blog.images[0]?.url ?? null;
    await step(700);
    measure(blog, script);
    stage("seo", "done");
    Object.assign(blog, { status: "completed", stage: null, duration_ms: Date.now() - started });
    emit("done", publicBlog(blog));
  } catch (error) {
    blog.duration_ms = Date.now() - started;
    const cancelled = run.stop;
    run.stop = true;
    // `stage` keeps where the run stopped; the stage itself goes back to waiting.
    const open = blog.stages.find((s) => s.state === "active");
    if (open) Object.assign(open, { state: "pending", started_at: null });
    if (cancelled) {
      blog.status = "cancelled";
      emit("cancelled", {});
    } else {
      blog.status = "failed";
      blog.error = { code: error.code ?? "internal_error", message: error.message };
      emit("failed", { error: blog.error });
    }
  } finally {
    runs.delete(blog.id);
  }
}

function seed(ws) {
  const day = 86_400_000;
  const make = (script, age, extra = {}) => {
    const input = {
      topic: script.title,
      as_of: now().slice(0, 10),
      tone: "auto",
      audience: "",
      length: "medium",
      blog_kind: "auto",
      research: "auto",
      language: "English",
      include_images: true,
    };
    const blog = blank(ws, input);
    const at = (offset) => new Date(Date.now() - age + offset).toISOString();
    Object.assign(blog, {
      title: script.title,
      created_at: at(0),
      updated_at: at(48_000),
      blog_kind: script.kind,
      mode: script.mode,
      mode_reason: script.reason,
      queries: script.queries,
      evidence: script.evidence,
      plan: planOf(script),
      status: "completed",
      duration_ms: 48_200,
    });
    blog.sections = script.tasks.map((t, i) => ({
      task_id: t.id,
      title: t.title,
      state: "done",
      markdown: `## ${t.title}\n\n${script.bodies[i]}`,
      word_count: words(script.bodies[i]),
    }));
    blog.images = script.images.map((im, i) => {
      const id = randomUUID();
      images.set(id, plate(i + script.title.length));
      return { id, url: `/api/v1/images/${id}`, alt: im.alt, caption: im.caption, state: "done" };
    });
    blog.cover_url = blog.images[0]?.url ?? null;
    let offset = 0;
    blog.stages = STAGES.map((stage, i) => {
      const skipped = stage === "research" && !script.queries.length;
      const from = offset;
      offset += skipped ? 0 : [1400, 5200, 6100, 24_000, 2100, 8300, 900][i];
      return { stage, state: skipped ? "skipped" : "done", started_at: skipped ? null : at(from), finished_at: at(offset) };
    });
    blog.markdown = assemble(blog, script);
    measure(blog, script);
    Object.assign(blog, extra);
    blogs.set(blog.id, blog);
  };
  make(clocks, 2 * 3_600_000, { favorite: true });
  make(databases, 1.2 * day);
  make(pipeline, 4 * day);
  make({ ...clocks, title: "What changed in browser CSS this month", kind: "news_roundup", images: [] }, 6 * day, {
    status: "failed",
    stage: "research",
    markdown: "",
    sections: [],
    images: [],
    plan: null,
    evidence: [],
    seo: null,
    seo_score: null,
    word_count: 0,
    reading_minutes: 0,
    excerpt: "",
    cover_url: null,
    stages: STAGES.map((stage, i) => ({
      stage,
      state: i === 0 ? "done" : "pending",
      started_at: i < 1 ? now() : null,
      finished_at: i === 0 ? now() : null,
    })),
    error: { code: "provider_error", message: "The search service did not answer. Wait a minute, then write it again." },
  });
}

function stats(list, offset) {
  const dayOf = (at) => new Date(at + offset * 60_000).toISOString().slice(0, 10);
  const done = list.filter((b) => b.status === "completed");
  const mean = (values) => (values.length ? values.reduce((a, b) => a + b, 0) / values.length : null);
  const by_day = Array.from({ length: 30 }, (_, i) => {
    const date = dayOf(Date.now() - (29 - i) * 86_400_000);
    const day = list.filter((b) => dayOf(Date.parse(b.created_at)) === date);
    return { date, count: day.length, words: day.reduce((sum, b) => sum + b.word_count, 0) };
  });
  return {
    total: list.length,
    completed: done.length,
    words: done.reduce((s, b) => s + b.word_count, 0),
    sources: done.reduce((s, b) => s + b.evidence.length, 0),
    avg_seo_score: mean(done.map((b) => b.seo_score)),
    avg_duration_ms: mean(done.map((b) => b.duration_ms)),
    by_day,
  };
}

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "Content-Type, X-Workspace-Id, Accept",
  "Access-Control-Allow-Methods": "GET, POST, PATCH, DELETE, OPTIONS",
  "Access-Control-Expose-Headers": "Content-Disposition, Retry-After",
};

async function body(req) {
  let text = "";
  for await (const chunk of req) text += chunk;
  try {
    return JSON.parse(text || "{}");
  } catch {
    throw new HttpError(422, "validation_error", "The request is not valid JSON.");
  }
}

async function handle(req, res) {
  const url = new URL(req.url, `http://localhost:${PORT}`);
  const path = url.pathname.replace(/^\/api\/v1/, "");
  const json = (status, data) => res.writeHead(status, { ...CORS, "Content-Type": "application/json" }).end(JSON.stringify(data));
  if (req.method === "OPTIONS") return res.writeHead(204, CORS).end();
  if (path === "/health") return json(200, { status: "ok", version: "mock" });
  if (path === "/config")
    return json(200, {
      version: "mock",
      demo_mode: true,
      research_available: true,
      images_available: true,
      model: "scripted-sample",
      image_provider: "demo",
      limits: { max_active_per_workspace: 2, blogs_per_day: 20 },
    });
  const image = /^\/images\/([^/]+)$/.exec(path);
  if (image) {
    if (!images.has(image[1])) throw new HttpError(404, "not_found", "There is no such image.");
    return res.writeHead(200, { ...CORS, "Content-Type": "image/svg+xml", "Cache-Control": "public, max-age=31536000, immutable" }).end(images.get(image[1]));
  }

  const ws = req.headers["x-workspace-id"];
  if (!ws || !UUID.test(ws)) throw new HttpError(400, "invalid_workspace", "The workspace id is missing or malformed.");
  if (ws === SEEDED && !seeded.has(ws)) {
    seeded.add(ws);
    seed(ws);
  }
  const mine = [...blogs.values()].filter((b) => b.ws === ws).sort((a, b) => b.created_at.localeCompare(a.created_at));

  if (path === "/stats") return json(200, stats(mine, Number(url.searchParams.get("utc_offset") ?? 0)));
  if (path === "/blogs" && req.method === "GET") {
    const q = (url.searchParams.get("q") ?? "").toLowerCase();
    const status = url.searchParams.get("status");
    const favorite = url.searchParams.get("favorite");
    const limit = Number(url.searchParams.get("limit") ?? 20);
    const offset = Number(url.searchParams.get("offset") ?? 0);
    const found = mine.filter(
      (b) => (!q || `${b.title} ${b.topic}`.toLowerCase().includes(q)) && (!status || (status === "active" ? ["queued", "running"].includes(b.status) : b.status === status)) && (!favorite || String(b.favorite) === favorite),
    );
    return json(200, { items: found.slice(offset, offset + limit).map(summary), total: found.length, limit, offset });
  }
  if (path === "/blogs" && req.method === "POST") {
    const input = await body(req);
    const topic = String(input.topic ?? "").trim();
    if (topic.length < 3 || topic.length > 500)
      throw new HttpError(422, "validation_error", "Check the highlighted fields.", { topic: "Use between 3 and 500 characters." });
    if (/^klingon$/i.test(input.language ?? ""))
      throw new HttpError(422, "validation_error", "Check the highlighted fields.", { language: "This language is not supported." });
    if (mine.filter((b) => ["queued", "running"].includes(b.status)).length >= 2)
      throw new HttpError(429, "too_many_active", "Two blogs are already being written. Wait for one to finish, or stop it.");
    const blog = blank(ws, {
      as_of: now().slice(0, 10),
      tone: "auto",
      audience: "",
      length: "medium",
      blog_kind: "auto",
      research: "auto",
      language: "English",
      include_images: true,
      ...input,
      topic,
    });
    blogs.set(blog.id, blog);
    void generate(blog);
    return json(202, publicBlog(blog));
  }

  const match = /^\/blogs\/([^/]+)(?:\/(\w+))?$/.exec(path);
  const blog = match && blogs.get(match[1]);
  if (!blog || blog.ws !== ws) throw new HttpError(404, "not_found", "That blog does not exist in this workspace.");
  const action = match[2];
  const running = ["queued", "running"].includes(blog.status);

  if (!action && req.method === "GET") return json(200, publicBlog(blog));
  if (!action && req.method === "PATCH") {
    const patch = await body(req);
    if (running && ("markdown" in patch || "title" in patch)) throw new HttpError(409, "conflict", "Wait for the run to finish before you edit.");
    if ("text_version" in patch && patch.text_version !== blog.text_version)
      throw new HttpError(409, "conflict", "This blog was changed somewhere else.", { text_version: "A newer version was saved." });
    if (["title", "markdown"].some((key) => key in patch && patch[key] !== blog[key])) blog.text_version++;
    for (const key of ["title", "markdown", "favorite"]) if (key in patch) blog[key] = patch[key];
    if ("markdown" in patch || "title" in patch) measure(blog, pickScript(blog.topic));
    blog.updated_at = now();
    return json(200, publicBlog(blog));
  }
  if (!action && req.method === "DELETE") {
    if (runs.has(blog.id)) runs.get(blog.id).stop = true;
    blogs.delete(blog.id);
    return res.writeHead(204, CORS).end();
  }
  if (action === "events") {
    res.writeHead(200, { ...CORS, "Content-Type": "text/event-stream", "Cache-Control": "no-cache" });
    const run = runs.get(blog.id);
    const send = (event, data, id) => {
      res.write(`id: ${id}\nevent: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
      if (["done", "failed", "cancelled"].includes(event)) res.end();
    };
    res.write(`id: ${run?.sequence ?? 0}\nevent: snapshot\ndata: ${JSON.stringify(publicBlog(blog))}\n\n`);
    if (!run) return res.end();
    run.listeners.add(send);
    const ping = setInterval(() => res.write(": ping\n\n"), 15_000);
    res.on("close", () => {
      clearInterval(ping);
      run.listeners.delete(send);
    });
    return;
  }
  if (action === "cancel") {
    if (!running) throw new HttpError(409, "conflict", "This blog is not being written.");
    runs.get(blog.id).stop = true;
    return json(202, publicBlog(blog));
  }
  if (action === "retry") {
    if (!["failed", "cancelled"].includes(blog.status)) throw new HttpError(409, "conflict", "Only a failed or stopped blog can be written again.");
    const fresh = blank(ws, blog.input);
    Object.assign(blog, fresh, { id: blog.id, created_at: blog.created_at, favorite: blog.favorite });
    void generate(blog);
    return json(202, publicBlog(blog));
  }
  if (action === "refine") {
    const { heading, instruction, section_index } = await body(req);
    if (!(instruction?.trim().length >= 3)) throw new HttpError(422, "validation_error", "Check the highlighted fields.", { instruction: "Say what should change." });
    const found = blog.markdown
      .replace(/^(```|~~~)[^]*?^\1/gm, "")
      .split("\n")
      .filter((line) => /^## /.test(line))
      .map((line) => line.slice(3).trim());
    if (section_index !== undefined && found[section_index] !== heading) throw new HttpError(409, "conflict", "The article has changed. Choose the section again.");
    if (!found.includes(heading)) throw new HttpError(422, "validation_error", "Check the highlighted fields.", { heading: "There is no section with this heading." });
    await sleep(1300);
    return json(200, {
      markdown: `## ${heading}\n\nThis is the rewritten section. It says the same thing in fewer words, as the instruction asked.\n\n- The main point comes first.\n- One example follows it.`,
    });
  }
  if (action === "export") {
    const format = url.searchParams.get("format");
    const types = {
      md: "text/markdown",
      html: "text/html",
      docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
      zip: "application/zip",
    };
    if (!types[format]) throw new HttpError(422, "validation_error", "Unknown export format.");
    return res
      .writeHead(200, { ...CORS, "Content-Type": types[format], "Content-Disposition": `attachment; filename="${blog.seo?.slug ?? "blog"}.${format}"` })
      .end(blog.markdown);
  }
  throw new HttpError(404, "not_found", "There is no such address.");
}

http
  .createServer((req, res) =>
    handle(req, res).catch((error) => {
      const status = error.status ?? 500;
      if (!error.status) console.error(error);
      res
        .writeHead(status, { ...CORS, "Content-Type": "application/json", ...(status === 429 && { "Retry-After": "30" }) })
        .end(JSON.stringify({ error: { code: error.code ?? "internal_error", message: error.message, fields: error.fields ?? null } }));
    }),
  )
  .listen(PORT, () => console.log(`Mock API on http://localhost:${PORT} (seeded workspace ${SEEDED})`));
