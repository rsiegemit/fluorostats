// Experiment follows the dataset open now: with one dataset's experiment set up, opening another (a stack of it, or
// its folder in the library) offers to start from the one open, and "Fill from a folder" starts there.

import path from "node:path";
import type { Page } from "@playwright/test";
import { dataRoot, expect, fileRow, libraryList, login, openStack, showLibrary, test } from "./fixtures";

const workspace = (page: Page, name: string) => page.getByRole("navigation", { name: "Workspaces" }).getByRole("link", { name, exact: true });
const condition = (page: Page, name: string) => page.getByRole("region", { name: `Condition ${name}` });
const experimentFolder = () => `/experiment?folder=${encodeURIComponent(path.join(dataRoot(), "experiment"))}`;

test("opening a stack of another dataset, a flat one, offers to start from it", async ({ page }) => {
  await login(page, experimentFolder());
  await expect(condition(page, "Control")).toBeVisible();
  await workspace(page, "Explore").click();
  await openStack(page, ["timecourse"], "4h_1.tif");
  await workspace(page, "Experiment").click();
  await expect(page.getByText("This experiment is from experiment.")).toBeVisible();
  await page.getByRole("button", { name: "Start from timecourse" }).click();
  await expect(condition(page, "72 h")).toBeVisible();
});

test("browsing to another dataset's folder in the library offers to start from it", async ({ page }) => {
  await login(page, experimentFolder());
  await expect(condition(page, "Control")).toBeVisible();
  await workspace(page, "Explore").click();
  await openStack(page, ["experiment", "Control"], "c1.tif");
  // back up to the library's folder, then into the flat time course, opening none of its stacks
  const dock = await showLibrary(page);
  await dock.getByText("data", { exact: true }).click();
  await fileRow(libraryList(page, "data"), "timecourse").dblclick();
  await expect(libraryList(page, "timecourse")).toBeVisible();
  await workspace(page, "Experiment").click();
  await expect(page.getByText("This experiment is from experiment.")).toBeVisible();
  // the folder picker starts in the dataset open, not the experiment's
  await page.getByRole("button", { name: "Fill from a folder…" }).click();
  await expect(page.getByRole("button", { name: "Fill from “timecourse”" })).toBeVisible();
});
