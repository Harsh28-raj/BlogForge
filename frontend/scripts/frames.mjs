/* Films key animations as contact sheets of stills, so motion can be judged frame by frame.
     node scripts/frames.mjs <output folder> [scene ...]     needs `npm run dev:mock` */
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { chromium } from "@playwright/test";

const [out = "test-results/frames", ...wanted] = process.argv.slice(2);
const BASE = process.env.BASE_URL ?? "http://localhost:5173";
const WORKSPACE = "5eed0000-0000-4000-8000-000000000001";
const TOPIC = "How vector clocks order events across servers";
mkdirSync(out, { recursive: true });
const browser = await chromium.launch();

async function open({ width = 1200, height = 750, theme = "light", reduced = false } = {}) {
  const context = await browser.newContext({ viewport: { width, height }, colorScheme: theme, reducedMotion: reduced ? "reduce" : "no-preference" });
  await context.addInitScript((ws) => localStorage.setItem("blogforge.workspace", ws), WORKSPACE);
  const page = await context.newPage();
  page.on("pageerror", (error) => console.error("page error:", error.message));
  return page;
}

/** Records through the DevTools screencast, which keeps real timing, then picks evenly spaced stills. */
async function film(page, name, seconds, act, count = 12) {
  const client = await page.context().newCDPSession(page);
  const frames = [];
  client.on("Page.screencastFrame", ({ data, metadata, sessionId }) => {
    frames.push({ data, at: metadata.timestamp });
    void client.send("Page.screencastFrameAck", { sessionId }).catch(() => {});
  });
  await client.send("Page.startScreencast", { format: "jpeg", quality: 70, maxWidth: 600, maxHeight: 600 });
  await act();
  await page.waitForTimeout(seconds * 1000);
  await client.send("Page.stopScreencast");
  const start = frames[0]?.at ?? 0;
  const end = frames.at(-1)?.at ?? 0;
  const picked = Array.from({ length: count }, (_, i) => frames.findLast((f) => f.at <= start + ((end - start) * i) / (count - 1)) ?? frames[0]);
  const html = `<body style="margin:0;display:grid;grid-template-columns:repeat(4,1fr);gap:6px;background:#808">${picked.map((f) => `<figure style="margin:0;font:12px sans-serif;color:#fff"><img style="width:100%;display:block" src="data:image/jpeg;base64,${f.data}">${Math.round((f.at - start) * 1000)} ms</figure>`).join("")}</body>`;
  const sheet = await browser.newPage({ viewport: { width: 1600, height: 900 } });
  await sheet.setContent(html);
  writeFileSync(join(out, `${name}.png`), await sheet.screenshot({ fullPage: true }));
  await sheet.close();
  console.log(`${name}: ${frames.length} frames in ${(end - start).toFixed(1)} s`);
}
const API = process.env.API_URL ?? "http://localhost:8010";
/** Earlier scenes leave runs going, and the server allows only two at once. */
async function stopRuns() {
  const headers = { "X-Workspace-Id": WORKSPACE };
  const { items } = await fetch(`${API}/api/v1/blogs?limit=50`, { headers }).then((r) => r.json());
  for (const blog of items) if (["queued", "running"].includes(blog.status)) await fetch(`${API}/api/v1/blogs/${blog.id}`, { method: "DELETE", headers });
}
async function firstReady() {
  const { items } = await fetch(`${API}/api/v1/blogs?status=completed&favorite=true`, { headers: { "X-Workspace-Id": WORKSPACE } }).then((r) => r.json());
  return items[0].id;
}
const start = async (page) => {
  await stopRuns();
  await page.goto(`${BASE}/app/new?topic=${encodeURIComponent(TOPIC)}`);
  await page.getByRole("button", { name: "Write blog" }).waitFor();
  await page.waitForTimeout(600);
};

const scenes = {
  async hero() {
    const page = await open();
    await film(page, "hero", 3, () => page.goto(BASE), 16);
    await page.context().close();
  },
  async submit() {
    const page = await open();
    await start(page);
    await film(page, "submit", 0.9, () => page.getByRole("button", { name: "Write blog" }).click(), 12);
    await page.context().close();
  },
  async drop() {
    const page = await open();
    await start(page);
    await page.getByRole("button", { name: "Write blog" }).click();
    await page.getByRole("heading", { name: /How vector/ }).waitFor();
    await page.getByText("Planning the sections").first().waitFor();
    await page.waitForTimeout(1300);
    await film(page, "drop", 1.8, async () => {}, 16);
    await page.context().close();
  },
  async cool() {
    const page = await open();
    await start(page);
    await page.getByRole("button", { name: "Write blog" }).click();
    await page.getByText(/^1[01]\d of about/).first().waitFor({ timeout: 60_000 });
    await film(page, "cool", 2.6, async () => {}, 16);
    await page.context().close();
  },
  async become() {
    const page = await open();
    await start(page);
    await page.getByRole("button", { name: "Write blog" }).click();
    await page.getByText("Checking search readiness").first().waitFor({ timeout: 90_000 });
    await page.waitForTimeout(500);
    await film(page, "become", 2, async () => {}, 20);
    await page.context().close();
  },
  async carry() {
    const page = await open();
    await page.goto(`${BASE}/app`);
    const row = page.getByRole("link", { name: "Postgres or SQLite for a small web app" }).first();
    await row.hover();
    await page.waitForTimeout(500);
    await film(page, "carry", 0.8, () => row.click(), 12);
    await film(page, "carry-back", 0.8, () => page.goBack(), 12);
    await page.context().close();
  },
  async filter() {
    const page = await open();
    await page.goto(`${BASE}/app`);
    await page.waitForTimeout(1200);
    await film(page, "filter", 0.9, () => page.getByRole("button", { name: "Favourites" }).click(), 12);
    await page.context().close();
  },
  async insights() {
    const page = await open();
    await film(page, "insights", 1.8, () => page.goto(`${BASE}/app/insights`), 16);
    await page.context().close();
  },
  async theme() {
    const page = await open();
    await page.goto(`${BASE}/app/settings`);
    await page.waitForTimeout(900);
    await film(page, "theme", 0.8, () => page.getByText("Dark", { exact: true }).click(), 12);
    await page.context().close();
  },
  async overlays() {
    const page = await open();
    await page.goto(`${BASE}/app/blogs/${await firstReady()}`);
    await page.waitForTimeout(1200);
    await film(page, "menu", 0.5, () => page.getByRole("button", { name: "Export" }).click(), 8);
    await page.keyboard.press("Escape");
    await film(page, "dialog", 0.5, () => page.getByRole("button", { name: "Refine" }).click(), 8);
    await page.keyboard.press("Escape");
    await page.waitForTimeout(300);
    await film(page, "toast", 0.6, () => page.getByRole("button", { name: "Copy" }).first().click(), 8);
    await page.context().close();
  },
  async pipeline() {
    const page = await open({ width: 1440, height: 900 });
    await page.goto(BASE);
    await page.waitForTimeout(900);
    const shots = [];
    const [top, height] = await page.evaluate(() => {
      const el = document.querySelector("[data-pipeline]");
      return [el.getBoundingClientRect().top + scrollY, el.offsetHeight - innerHeight];
    });
    for (let i = 0; i < 12; i++) {
      await page.evaluate((y) => scrollTo(0, y), top + (height * i) / 11);
      await page.waitForTimeout(350);
      shots.push((await page.screenshot({ type: "jpeg", quality: 80 })).toString("base64"));
    }
    const sheet = await browser.newPage({ viewport: { width: 1800, height: 900 } });
    await sheet.setContent(`<body style="margin:0;display:grid;grid-template-columns:repeat(3,1fr);gap:6px;background:#808">${shots.map((s) => `<img style="width:100%" src="data:image/jpeg;base64,${s}">`).join("")}</body>`);
    await sheet.screenshot({ path: join(out, "pipeline.png"), fullPage: true });
    await page.context().close();
  },
};
for (const name of wanted.length ? wanted : Object.keys(scenes)) await scenes[name]();
await browser.close();
