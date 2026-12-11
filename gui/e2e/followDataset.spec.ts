// Experiment follows the dataset open now: with one dataset's experiment set up, opening another (a stack of it, or
// its folder in the library, or File › Open Folder… in the desktop app) offers to start from the one open, and "Fill
// from a folder" starts there.

import path from "node:path";
import type { Page } from "@playwright/test";
import { asDesktopApp, choose, windowTitle } from "./desktopHost";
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

/** The dataset the top bar names. */
const documentName = (page: Page) => page.getByRole("banner").locator("[class*=docName]");

test("File › Open Folder… in the desktop app opens that dataset: the title, Experiment and the next launch follow it", async ({ page }) => {
  // Regression (r11 R3/R4): opening a folder left the one before open, so the title named it and the experiment
  // silently took the new dataset's analysis, ready to run, without asking which to keep
  await asDesktopApp(page);
  await login(page, experimentFolder());
  await expect(condition(page, "Control")).toBeVisible();
  await workspace(page, "Explore").click();
  await choose(page, path.join(dataRoot(), "timecourse"));
  await page.keyboard.press("ControlOrMeta+O");
  await expect(documentName(page)).toHaveText("timecourse");
  await expect.poll(() => windowTitle(page)).toBe("timecourse — FluoroStats");
  await workspace(page, "Experiment").click();
  await expect(page.getByText("This experiment is from experiment.")).toBeVisible();
  // nothing changes before the answer
  await expect(condition(page, "Control")).toBeVisible();
  await expect(condition(page, "72 h")).toHaveCount(0);
  // the next launch opens the same dataset, and asks again
  await page.reload();
  await expect(documentName(page)).toHaveText("timecourse");
  await expect(page.getByText("This experiment is from experiment.")).toBeVisible();
  await page.getByRole("button", { name: "Start from timecourse" }).click();
  await expect(condition(page, "72 h")).toBeVisible();
});

test("a folder of tables opened in the desktop app is never offered as a dataset to start from", async ({ page }) => {
  await asDesktopApp(page);
  await login(page, experimentFolder());
  await expect(condition(page, "Control")).toBeVisible();
  await workspace(page, "Explore").click();
  await choose(page, path.join(dataRoot(), "tables"));
  await page.keyboard.press("ControlOrMeta+O");
  await expect(libraryList(page, "tables")).toBeVisible();
  await expect(documentName(page)).toHaveText("tables");
  await workspace(page, "Experiment").click();
  await expect(condition(page, "Control")).toBeVisible();
  await expect(page.getByText(/This experiment is from/)).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Start from tables" })).toHaveCount(0);
});
