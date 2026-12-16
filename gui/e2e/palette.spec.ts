// The command palette: ⌘K on a Mac (Ctrl+K elsewhere) from anywhere, type to filter, Enter to go, Esc to close.

import type { Page } from "@playwright/test";
import { expect, login, openStack, runExperimentJob, test } from "./fixtures";

const palette = (page: Page) => page.getByRole("dialog", { name: "Command palette" });
const search = (page: Page) => palette(page).getByRole("combobox");

test.beforeEach(async ({ page }) => {
  await login(page);
  // The shortcut listener is live once the shell has rendered.
  await expect(page.getByRole("banner").getByRole("button", { name: "Keyboard shortcuts" })).toBeVisible();
});

// The browser reports the platform the tests run on; on a Mac, Ctrl+K is a text-editing key.
const otherKey = process.platform === "darwin" ? "Control+k" : "Meta+k";

test("the other platform's key leaves it closed", async ({ page }) => {
  await page.keyboard.press(otherKey);
  // the platform's key, pressed after it, does open it: the listener was live
  await page.keyboard.press("ControlOrMeta+k");
  await expect(palette(page)).toBeVisible();
  await expect(search(page)).toHaveValue("");
  await page.keyboard.press("Escape");
  await page.keyboard.press(otherKey);
  await expect(palette(page)).toBeHidden();
});

test(`the platform's ⌘K or Ctrl+K opens it; "experiment" and Enter go to Experiment`, async ({ page }) => {
  await expect(page).toHaveURL(/\/$/);
  await page.keyboard.press("ControlOrMeta+k");
  await expect(palette(page)).toBeVisible();
  await expect(search(page)).toBeFocused();

  await search(page).fill("experiment");
  const options = palette(page).getByRole("listbox", { name: "Commands" }).getByRole("option");
  await expect(options.first()).toHaveAttribute("aria-selected", "true");
  await expect(options.first()).toContainText(/^(Run an experiment|Go to Experiment)/);
  await page.keyboard.press("Enter");

  await expect(page).toHaveURL(/\/experiment$/);
  await expect(palette(page)).toBeHidden();
  await expect(
    page.getByRole("navigation", { name: "Workspaces" }).getByRole("link", { name: "Experiment", exact: true }),
  ).toHaveAttribute("aria-current", "page");
});

test("its actions are named and nothing more, on 32 px rows with a bare glyph", async ({ page }) => {
  await page.keyboard.press("ControlOrMeta+k");
  const options = palette(page).getByRole("listbox", { name: "Commands" }).getByRole("option");
  for (const name of ["Run an experiment", "Open a results folder…"]) {
    const option = options.filter({ hasText: name });
    await expect(option).toHaveText(name);
    // measured once the panel has risen into place (it opens at 99 % scale)
    await expect.poll(async () => (await option.boundingBox())?.height).toBe(32);
  }
  // the words of the old description still find it
  await search(page).fill("blanks");
  await expect(options.first()).toHaveText("Run an experiment");
});

test("Esc closes it without going anywhere, and it opens again fresh", async ({ page }) => {
  await page.keyboard.press("ControlOrMeta+k");
  await expect(palette(page)).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(palette(page)).toBeHidden();
  await expect(page).toHaveURL(/\/$/);

  await page.keyboard.press("ControlOrMeta+k");
  await expect(palette(page)).toBeVisible();
  await expect(search(page)).toHaveValue("");
  await page.keyboard.press("Escape");
  await expect(palette(page)).toBeHidden();
});

test("the top bar's search button opens it, and it finds any stack of the open dataset by name", async ({ page }) => {
  await openStack(page, ["B"], "b1.tif");
  await page.getByRole("banner").getByRole("button", { name: "Search" }).click();
  await expect(palette(page)).toBeVisible();
  await search(page).fill("b2");
  await palette(page).getByRole("option").filter({ hasText: "b2.tif" }).first().click();
  await expect(page.getByRole("heading", { level: 1, name: "b2", exact: true })).toBeVisible();
});

test("the jobs list is one click away even when nothing runs", async ({ page }) => {
  await page.getByRole("banner").getByRole("button", { name: /^Runs/ }).click();
  await expect(page.getByRole("dialog", { name: "Runs" })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog", { name: "Runs" })).toHaveCount(0);
});

test("Plan sample size from Explore opens the planner on the latest finished run's board, the run named in the address", async ({ page }) => {
  test.setTimeout(150_000);
  await runExperimentJob(`E2E palette plan ${Date.now()}`);
  await page.reload();
  await expect(page.getByRole("heading", { level: 1, name: "Datasets" })).toBeVisible();
  await page.keyboard.press("ControlOrMeta+k");
  await search(page).fill("plan sample");
  const plan = palette(page).getByRole("option", { name: /^Plan sample size/ });
  await expect(plan).toContainText("latest run's board");
  await plan.click();
  // the tool asked for is never dropped on the way to the run
  await expect(page).toHaveURL(/\/results\?job=[^&]+&tool=plan/);
  await expect(page.getByRole("region", { name: "Run" }).getByRole("region", { name: "Plan sample size" })).toBeVisible({ timeout: 30_000 });
});

test("from Home, with no stack ever opened, it finds a stack of a dataset a run read", async ({ page }) => {
  test.setTimeout(150_000);
  await runExperimentJob(`E2E palette ${Date.now()}`);
  await page.reload();
  await expect(page.getByRole("heading", { level: 1, name: "Datasets" })).toBeVisible();
  await page.keyboard.press("ControlOrMeta+k");
  await search(page).fill("t2");
  const stack = palette(page).getByRole("listbox", { name: "Commands" }).getByRole("option", { name: /^t2\b/ });
  await expect(stack.first()).toBeVisible();
  await stack.first().click();
  await expect(page.getByRole("region", { name: "Viewer" }).getByRole("heading", { level: 1 })).toHaveText("t2");
});
