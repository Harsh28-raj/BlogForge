/* Photographs every screen in both themes and at two sizes. Needs `npm run dev:mock` in another terminal.
     node scripts/screenshots.mjs <output folder>            every screen, for review
     node scripts/screenshots.mjs <output folder> readme     the four images used by the README */
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { chromium } from "@playwright/test";

const out = process.argv[2] ?? "test-results/screens";
const readme = process.argv[3] === "readme";
const BASE = process.env.BASE_URL ?? "http://localhost:5173";
const API = process.env.API_URL ?? "http://localhost:8010";
const WORKSPACE = "5eed0000-0000-4000-8000-000000000001";
mkdirSync(out, { recursive: true });

const browser = await chromium.launch();
const overflow = [];

async function open(theme, size) {
  const context = await browser.newContext({ viewport: size, colorScheme: theme, deviceScaleFactor: 1 });
  await context.addInitScript((ws) => localStorage.setItem("blogforge.workspace", ws), WORKSPACE);
  const page = await context.newPage();
  page.on("pageerror", (error) => console.error("page error:", error.message));
  page.on("console", (message) => message.type() === "error" && console.error("console:", message.text()));
  return page;
}
async function shot(page, name, options = {}) {
  await page.evaluate(() => document.fonts.ready);
  const wide = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  if (wide > 0) overflow.push(`${name} by ${wide}px`);
  await page.screenshot({ path: join(out, `${name}.png`), ...options });
}
async function firstReady() {
  const list = await fetch(`${API}/api/v1/blogs?status=completed&favorite=true`, { headers: { "X-Workspace-Id": WORKSPACE } }).then((r) => r.json());
  return list.items[0].id;
}
async function run(page, topic) {
  await page.goto(`${BASE}/app/new?topic=${encodeURIComponent(topic)}`);
  await page.getByRole("button", { name: "Write blog" }).click();
  await page.waitForURL(/blogs\//);
}

const DESKTOP = { width: 1440, height: 900 };
const MOBILE = { width: 375, height: 812 };
const TOPIC = "How vector clocks order events across servers";

if (readme) {
  const page = await open("light", DESKTOP);
  const id = await firstReady();
  await page.goto(BASE);
  await page.waitForTimeout(2600);
  await shot(page, "landing");
  await page.goto(`${BASE}/app`);
  await page.waitForTimeout(1200);
  await shot(page, "library");
  await page.goto(`${BASE}/app/blogs/${id}`);
  await page.waitForTimeout(1500);
  await shot(page, "article");
  await run(page, TOPIC);
  await page.getByText("Set", { exact: true }).first().waitFor({ timeout: 60_000 });
  await page.waitForTimeout(1300);
  await shot(page, "casting");
} else {
  const id = await firstReady();
  for (const theme of ["light", "dark"])
    for (const [device, size] of [["desktop", DESKTOP], ["mobile", MOBILE]]) {
      const page = await open(theme, size);
      const name = (screen) => `${screen}-${theme}-${device}`;
      await page.goto(BASE);
      await page.waitForTimeout(650);
      if (theme === "light") await shot(page, name("landing-casting"));
      await page.waitForTimeout(2200);
      await shot(page, name("landing"), { fullPage: true });
      for (const [screen, path] of [["library", "/app"], ["composer", "/app/new"], ["insights", "/app/insights"], ["settings", "/app/settings"], ["missing", "/app/nowhere"]]) {
        await page.goto(BASE + path);
        await page.waitForTimeout(900);
        if (screen === "composer") await page.getByRole("button", { name: /More options/ }).click();
        await shot(page, name(screen), { fullPage: true });
      }
      await page.goto(`${BASE}/app/blogs/${id}`);
      await page.waitForTimeout(1300);
      await shot(page, name("article"), { fullPage: device === "mobile" });
      await page.goto(`${BASE}/app/blogs/${id}?edit=1`);
      await page.waitForTimeout(1000);
      await shot(page, name("editor"));
      await page.goto(`${BASE}/app/blogs/${id}`);
      await page.getByRole("button", { name: "Refine" }).click();
      await page.getByRole("button", { name: "Shorter" }).click();
      await page.waitForTimeout(350);
      await shot(page, name("refine"));
      await page.getByRole("button", { name: "Rewrite section" }).click();
      await page.getByRole("button", { name: "Use rewritten" }).waitFor();
      await shot(page, name("compare"));
      await run(page, theme === "light" ? TOPIC : `${TOPIC}, but fail`);
      await page.waitForTimeout(2600);
      await shot(page, name("run-1-research"), { fullPage: true });
      await page.waitForTimeout(5600);
      await shot(page, name("run-2-writing"), { fullPage: true });
      if (theme === "light") {
        await page.getByText("Drawing image", { exact: true }).first().waitFor({ timeout: 90_000 });
        await page.waitForTimeout(700);
        await shot(page, name("run-3-images"), { fullPage: true });
        await page.getByRole("button", { name: "Edit" }).waitFor({ timeout: 30_000 });
      } else {
        await page.getByText("This run did not finish").waitFor({ timeout: 60_000 });
        await page.waitForTimeout(900);
        await shot(page, name("run-4-failed"), { fullPage: true });
      }
      await page.context().close();
    }
}
console.log(overflow.length ? `Horizontal overflow: ${overflow.join(", ")}` : "No horizontal overflow");
await browser.close();
