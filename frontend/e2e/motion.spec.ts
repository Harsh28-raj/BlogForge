import type { Page } from "@playwright/test";
import { expect, finished, openSeeded, startRun, test } from "./helpers";

/** Animations that a person could see. Reduced motion shortens every one to a hundredth of a millisecond. */
const running = (page: Page) =>
  page.evaluate(() => document.getAnimations().filter((a) => a.playState === "running" && Number(a.effect?.getTiming().duration) > 1).length);

test("the pipeline follows the scroll in both directions", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/");
  const pipeline = page.locator("[data-pipeline]");
  const to = (share: number) =>
    pipeline.evaluate((el, s) => window.scrollTo(0, el.getBoundingClientRect().top + scrollY + (el.clientHeight - innerHeight) * s), share);
  const text = (words: string) => pipeline.getByText(words);
  await to(0.55);
  await expect(text("Gives each section to its own agent")).toHaveCSS("opacity", "1");
  await to(1);
  await expect(text("Scores the finished article")).toHaveCSS("opacity", "1");
  await to(0);
  await expect(text("Decides whether the topic needs")).toHaveCSS("opacity", "1");
});

test("leaving in the middle of an animation leaves nothing behind", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Cast it again" }).click();
  await page.getByRole("button", { name: "Cast it again" }).click();
  await page.getByRole("link", { name: "Library" }).first().click();
  await expect(page.getByRole("heading", { level: 1, name: "Library" })).toBeVisible();
  await openSeeded(page, "/app");
  await page.getByRole("link", { name: "Postgres or SQLite for a small web app" }).click();
  // The address changes before the title has finished travelling, so each step cuts the last one short.
  await page.waitForURL(/blogs\//);
  await page.goBack();
  await page.waitForURL(/app$/);
  await page.goForward();
  await page.waitForURL(/blogs\//);
  await page.goBack();
  await expect(page.getByRole("heading", { level: 1, name: "Library" })).toBeVisible();
  await expect.poll(() => running(page)).toBe(0);
  expect(await page.evaluate(() => document.documentElement.dataset.transition)).toBeUndefined();
});

for (const source of ["system", "app"] as const)
  test(`reduced motion from the ${source} setting removes movement and keeps every state`, async ({ page }) => {
    if (source === "system") await page.emulateMedia({ reducedMotion: "reduce" });
    else await page.addInitScript(() => localStorage.setItem("blogforge.motion", "reduced"));
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto("/");
    await expect(page.getByRole("button", { name: "Cast it again" })).toHaveCount(0);
    await expect(page.locator("[data-pipeline]")).toHaveCount(0);
    await expect(page.getByRole("heading", { name: "Planning" })).toBeVisible();

    await startRun(page, "How vector clocks order events across servers");
    const hot = page.getByRole("article", { name: /\. Writing$/ }).first();
    await expect(hot).toBeVisible();
    expect(await running(page)).toBe(0);
    await expect(page.getByRole("article", { name: /\. Set$/ }).first()).toBeVisible();
    await finished(page);
  });
