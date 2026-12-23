import { expect, test as base } from "@playwright/test";
import type { Page } from "@playwright/test";

/** The mock server fills this workspace with sample blogs. Tests that write use their own, new one. */
export const SEEDED = "5eed0000-0000-4000-8000-000000000001";

/** Any uncaught error in the page fails the test that caused it. */
export const test = base.extend<{ failOnPageError: void }>({
  failOnPageError: [
    async ({ page }, use) => {
      const errors: string[] = [];
      page.on("pageerror", (error) => errors.push(error.message));
      await use();
      expect(errors).toEqual([]);
    },
    { auto: true },
  ],
});
export { expect };

export async function openSeeded(page: Page, path: string) {
  await page.addInitScript((id) => localStorage.setItem("blogforge.workspace", id), SEEDED);
  await page.goto(path);
}

export async function startRun(page: Page, topic: string) {
  await page.goto(`/app/new?topic=${encodeURIComponent(topic)}`);
  await page.getByRole("button", { name: "Write blog" }).click();
  await expect(page.getByRole("button", { name: "Stop" })).toBeVisible();
}

export const finished = (page: Page) => expect(page.getByRole("button", { name: "Edit" })).toBeVisible({ timeout: 30_000 });
