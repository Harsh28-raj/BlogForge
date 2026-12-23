import { readFile } from "node:fs/promises";
import { expect, finished, startRun, test } from "./helpers";

const TOPIC = "How vector clocks order events across servers";

test("a topic becomes an article that can be edited, refined and exported", async ({ page }) => {
  await page.goto("/");
  await page.getByLabel("What should it write about?").fill(TOPIC);
  const created: string[] = [];
  page.on("request", (request) => request.method() === "POST" && created.push(request.url()));
  await page.getByRole("button", { name: "Write blog" }).dblclick();
  await expect(page).toHaveURL(/\/app\/blogs\//);
  expect(created).toHaveLength(1);

  // No more sections are hot at once than the server writes at once.
  const writing = page.getByRole("article", { name: /\. Writing$/ });
  await expect(writing.first()).toBeVisible();
  expect(await writing.count()).toBeLessThanOrEqual(2);
  await expect(page.getByRole("article", { name: /\. Waiting$/ }).first()).toBeVisible();

  await finished(page);
  await expect(page.getByRole("heading", { level: 1, name: TOPIC })).toHaveCount(1);
  await expect(page.locator(".article figure img").first()).toHaveJSProperty("complete", true);

  await page.getByRole("button", { name: "Edit" }).click();
  const editor = page.getByLabel("Article in Markdown");
  await editor.focus();
  await page.keyboard.press("ControlOrMeta+End");
  await page.keyboard.type("\n\nOne more line.");
  await page.keyboard.press("ControlOrMeta+s");
  await expect(page.getByText("All changes saved")).toBeVisible();
  await page.getByRole("button", { name: "Done" }).click();
  await expect(page.locator(".article").getByText("One more line.")).toBeVisible();

  await page.getByRole("button", { name: "Refine" }).click();
  await page.getByRole("button", { name: "Shorter" }).click();
  await page.getByRole("button", { name: "Rewrite section" }).click();
  await page.getByRole("button", { name: "Use rewritten" }).click();
  await expect(page.locator("[data-article]").getByText("This is the rewritten section.")).toBeVisible();

  await page.getByRole("button", { name: "Export" }).click();
  const download = page.waitForEvent("download");
  await page.getByRole("menuitem", { name: /^Markdown/ }).click();
  const file = await download;
  expect(file.suggestedFilename()).toMatch(/\.md$/);
  expect(await readFile(await file.path(), "utf8")).toContain("This is the rewritten section.");
});

test("a failed run keeps its text and can be started again", async ({ page }) => {
  await startRun(page, `${TOPIC}, but fail`);
  await expect(page.getByText("This run did not finish")).toBeVisible({ timeout: 20_000 });
  await expect(page.getByRole("list", { name: "Stages" }).getByText("stopped")).toBeAttached();
  await expect(page.getByRole("button", { name: "Copy what was written" })).toBeVisible();
  await page.getByRole("button", { name: "Write it again" }).click();
  await expect(page.getByRole("button", { name: "Stop" })).toBeVisible();
});

test("a run can be stopped while metal is still pouring", async ({ page }) => {
  await startRun(page, TOPIC);
  await expect(page.getByRole("article", { name: /\. Writing$/ }).first()).toBeVisible();
  await page.getByRole("button", { name: "Stop" }).click();
  await page.getByRole("button", { name: "Stop writing" }).click();
  await expect(page.getByText("You stopped this run")).toBeVisible();
  await expect(page.locator('.slug[data-heat="hot"]')).toHaveCount(0);
});

test("a run survives leaving the page, reloading and coming back", async ({ page }) => {
  await startRun(page, TOPIC);
  const address = page.url();
  await expect(page.getByRole("article", { name: /\. Writing$/ }).first()).toBeVisible();
  await page.getByRole("link", { name: "Library" }).first().click();
  await expect(page.getByRole("link", { name: TOPIC })).toBeVisible();
  await page.goto(address);
  await page.reload();
  await finished(page);
});
