import AxeBuilder from "@axe-core/playwright";
import type { Page } from "@playwright/test";
import { expect, openSeeded, startRun, test } from "./helpers";

const SCREENS = { landing: "/", library: "/app", composer: "/app/new", insights: "/app/insights", settings: "/app/settings", missing: "/app/nowhere" };
const WIDTHS = [375, 768, 1024, 1440];

for (const width of WIDTHS)
  test(`nothing scrolls sideways at ${width} pixels`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    for (const [name, path] of Object.entries(SCREENS)) {
      await openSeeded(page, path);
      await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
      await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), name).toBe(0);
    }
    await page.goto("/app");
    await page.getByRole("link", { name: "Postgres or SQLite for a small web app" }).click();
    await expect(page.locator("[data-article]")).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBe(0);
  });

const overflow = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);

test("a run stays put on a phone from the first stage to a failure", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await startRun(page, "How vector clocks order events across servers, but fail");
  const frame = page.locator(".forme");
  const top = await frame.evaluate((el) => el.getBoundingClientRect().top + scrollY);
  const planned = await frame.evaluate((el) => el.clientHeight);
  await expect(page.getByRole("article", { name: /\. Writing$/ }).first()).toBeVisible();
  expect(await frame.evaluate((el) => el.getBoundingClientRect().top + scrollY)).toBe(top);
  expect(Math.abs((await frame.evaluate((el) => el.clientHeight)) - planned)).toBeLessThan(250);
  expect(await overflow(page)).toBe(0);
  await expect(page.getByText("This run did not finish")).toBeVisible({ timeout: 20_000 });
  expect(await overflow(page)).toBe(0);
});

test("the casting view fits a phone while sparks fly", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await startRun(page, "How vector clocks order events across servers");
  await expect(page.getByRole("article", { name: /\. Writing$/ }).first()).toBeVisible();
  expect(await overflow(page)).toBe(0);
});

async function check(page: Page, name: string) {
  const { violations } = await new AxeBuilder({ page }).analyze();
  expect(violations.map((v) => `${name}: ${v.id} at ${v.nodes.map((n) => n.target.join(" ")).join(", ")}`)).toEqual([]);
}

for (const theme of ["light", "dark"] as const) {
  test(`no accessibility violations in the ${theme} theme`, async ({ page }) => {
    await page.emulateMedia({ colorScheme: theme, reducedMotion: "reduce" });
    for (const [name, path] of Object.entries(SCREENS)) {
      await openSeeded(page, path);
      await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
      await page.waitForLoadState("networkidle");
      await check(page, name);
    }
    await page.goto("/app");
    await page.getByRole("link", { name: "How vector clocks order events across servers" }).click();
    await expect(page.locator("[data-article]")).toBeVisible();
    await check(page, "article");
    await page.getByRole("button", { name: "Refine" }).click();
    await check(page, "refine");
  });

  test(`no accessibility violations during a run in the ${theme} theme`, async ({ page }) => {
    await page.emulateMedia({ colorScheme: theme, reducedMotion: "reduce" });
    await startRun(page, "How vector clocks order events across servers, but fail");
    await expect(page.getByRole("article", { name: /\. Writing$/ }).first()).toBeVisible();
    await check(page, "running");
    await expect(page.getByText("This run did not finish")).toBeVisible({ timeout: 20_000 });
    await check(page, "failed");
  });
}

test("a landscape printout uses the whole page", async ({ page }) => {
  await page.setViewportSize({ width: 1400, height: 900 });
  await openSeeded(page, "/app");
  await page.getByRole("link", { name: "How vector clocks order events across servers" }).click();
  await expect(page.locator(".article")).toBeVisible();
  await page.emulateMedia({ media: "print" });
  const share = await page.locator(".article").evaluate((el) => el.getBoundingClientRect().width / document.documentElement.clientWidth);
  expect(share).toBeGreaterThan(0.93);
});

test("the command palette works from the keyboard and returns focus", async ({ page }) => {
  await openSeeded(page, "/app/settings");
  const opener = page.getByRole("button", { name: "Search and commands" });
  await opener.focus();
  await page.keyboard.press("ControlOrMeta+k");
  await expect(page.getByRole("combobox")).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(opener).toBeFocused();
  await page.keyboard.press("ControlOrMeta+k");
  await page.getByRole("combobox").fill("insights");
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/insights/);
});
