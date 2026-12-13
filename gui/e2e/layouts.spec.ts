// Experiment reads a dataset honestly whatever its layout, and keeps the user's edits undoable:
// files it cannot read are named before the run and left out in one click; a condition removed
// comes back with Undo or the undo key; stacks two levels down are found and made conditions; and
// a stopped run asks first, then reads as one plain summary with its log folded away.

import path from "node:path";
import type { Page } from "@playwright/test";
import { dataRoot, expect, login, test } from "./fixtures";

const JOB_TIMEOUT = 120_000;
const condition = (page: Page, name: string) => page.getByRole("region", { name: `Condition ${name}` });
const conditions = (page: Page) => page.getByRole("region", { name: /^Condition / });
const side = (page: Page) => page.getByRole("complementary", { name: "Analysis and run" });
const folder = (name: string) => `/experiment?folder=${encodeURIComponent(path.join(dataRoot(), name))}`;

test("files that cannot be read are named before the run, never counted, and left out in one click", async ({ page }) => {
  await login(page, folder("corrupt"));
  const mixed = condition(page, "Mixed");
  for (const name of ["zero bytes", "not a tiff", "truncated"]) await expect(mixed.getByRole("button", { name: `${name}, unreadable` })).toBeVisible({ timeout: 20_000 });
  // a tile without a picture says why; never a broken picture
  await expect(mixed.getByRole("button", { name: "zero bytes, unreadable" })).toHaveAttribute("title", "zero bytes.tif cannot be read: the file is empty (0 bytes)");
  await expect(mixed.locator("img")).toHaveCount(2);
  await expect(mixed.getByText("2 stacks", { exact: true })).toBeVisible();
  const problem = mixed.getByText(/^3 files cannot be read: /);
  await expect(problem).toContainText("not a tiff.tif (not a TIFF file, it has no TIFF header)");
  await expect(problem).toContainText("zero bytes.tif (the file is empty, 0 bytes)");
  await expect(problem).toContainText("truncated.tif (the file is cut short or damaged");
  await expect(page.getByText("4 stacks, and 3 files that cannot be read, from corrupt, in two conditions.")).toBeVisible();

  const run = side(page).getByRole("button", { name: "Run the experiment" });
  await expect(run).toBeDisabled();
  await expect(side(page).getByText("3 files cannot be read. Leave them out to run the rest.")).toBeVisible();
  await expect(side(page).getByText("Ready to run.")).toHaveCount(0);

  await side(page).getByRole("button", { name: "Leave them out" }).click();
  await expect(mixed.getByRole("button", { name: /unreadable$/ })).toHaveCount(0);
  // files that cannot be read are files once left out too, never stacks (r14 walk-1 N-3)
  await expect(page.getByRole("status").filter({ hasText: "3 files left out" })).toBeVisible();
  await expect(page.getByText("4 stacks from corrupt, in two conditions. 3 files are left out, listed below.")).toBeVisible();
  await expect(run).toBeEnabled({ timeout: 15_000 });
});

test("removing a condition can be undone, from the bar or with the undo key", async ({ page }) => {
  await login(page, folder("experiment"));
  await expect(conditions(page)).toHaveCount(2);
  await page.getByRole("button", { name: "Remove Treated" }).click();
  await expect(conditions(page)).toHaveCount(1);
  const undo = page.getByRole("group", { name: "Treated removed, with its 2 stacks" });
  await expect(undo).toBeVisible();
  // the status is the words alone; Undo sits beside it
  await page.getByRole("button", { name: "Undo" }).click();
  await expect(conditions(page)).toHaveCount(2);

  await page.getByRole("button", { name: "Remove Treated" }).click();
  await expect(conditions(page)).toHaveCount(1);
  await page.keyboard.press("ControlOrMeta+z");
  await expect(condition(page, "Treated")).toBeVisible();
  await expect(conditions(page)).toHaveCount(2);
});

test("stacks two levels down make a condition of each sub-folder, or of each first folder when chosen", async ({ page }) => {
  await login(page, folder("nested"));
  await expect(conditions(page)).toHaveCount(4);
  for (const name of ["Control › day 1", "Control › day 7", "Treated › day 1", "Treated › day 7"]) {
    await expect(condition(page, name).getByText("2 stacks", { exact: true })).toBeVisible();
    // the blank beside the sub-folders is theirs
    await expect(condition(page, name).getByRole("button", { name: `Blank of ${name}: blank.tif` })).toBeVisible();
  }
  await expect(page.getByText("8 stacks from nested, in four conditions.")).toBeVisible();
  await expect(page.getByText("Control and Treated hold their stacks in sub-folders, so each sub-folder is a condition.")).toBeVisible();

  await page.getByRole("button", { name: "Make one condition of each first folder instead" }).click();
  await expect(conditions(page)).toHaveCount(2);
  await expect(condition(page, "Treated").getByRole("button", { name: "day 7 s2", exact: true })).toBeVisible();
  await expect(page.getByText("8 stacks from nested, in two conditions. Control is the control.")).toBeVisible();
  await page.getByRole("button", { name: "Make each sub-folder a condition instead" }).click();
  await expect(conditions(page)).toHaveCount(4);
});

test("the same condition names under two batches are four conditions, never 'no stacks'", async ({ page }) => {
  await login(page, folder("batches"));
  await expect(conditions(page)).toHaveCount(4);
  await expect(condition(page, "batch B › Treated").getByText("2 stacks", { exact: true })).toBeVisible();
  await expect(page.getByText(/has no stacks/)).toHaveCount(0);
});

test("double-clicking a stack's tile opens it in Explore", async ({ page }) => {
  await login(page, folder("experiment"));
  await condition(page, "Control").getByRole("button", { name: "c2", exact: true }).dblclick();
  await expect(page).toHaveURL(/\/$/);
  await expect(page.getByRole("heading", { level: 1, name: "c2", exact: true })).toBeVisible();
});

test("Stop asks first; a stopped run is one plain summary, its log folded away", async ({ page }) => {
  test.setTimeout(JOB_TIMEOUT + 60_000);
  await login(page, folder("nested"));
  await side(page).getByRole("textbox", { name: "Run name" }).fill(`E2E stopped ${Date.now()}`);
  const run = side(page).getByRole("button", { name: "Run the experiment" });
  await expect(run).toBeEnabled({ timeout: 15_000 });
  await run.click();
  await expect(page).toHaveURL(/\/experiment\?job=[^&]+/);
  const jobId = new URL(page.url()).searchParams.get("job")!;

  await page.getByRole("button", { name: "Stop the run" }).click();
  const ask = page.getByRole("group", { name: "Stop the run?" });
  await expect(ask).toContainText("A stopped run writes no tables");
  await expect(ask.getByRole("button", { name: "Keep running" })).toBeFocused();
  await ask.getByRole("button", { name: "Stop the run" }).click();
  await expect(page.getByRole("heading", { level: 1, name: /^Stopped/ })).toBeVisible({ timeout: JOB_TIMEOUT });

  await page.goto(`/results?job=${encodeURIComponent(jobId)}`);
  const stopped = page.getByRole("note").filter({ hasText: "The run was stopped" });
  await expect(stopped).toContainText(/Stopped (after [1-8] of 8 stacks|before any stack was measured); no tables were written\./);
  await expect(page.getByText(/cancelled/i)).toHaveCount(0);
  // the log, when the run wrote one before it stopped, is folded away and reads plainly
  const show = page.getByRole("button", { name: "Show log" });
  if (await show.count()) {
    await expect(show).toHaveAttribute("aria-expanded", "false");
    await show.click();
    const log = page.getByLabel("Run log");
    await expect(log).not.toContainText("resource_tracker");
    await expect(log).not.toContainText("/primary]");
  }
});
