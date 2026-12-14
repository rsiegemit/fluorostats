// Experiment follows the dataset open now: with one dataset's experiment set up, opening another (a stack of it, or
// its folder in the library, or File › Open Folder… in the desktop app) offers to start from the one open, and "Fill
// from a folder" starts there.

import path from "node:path";
import type { Page } from "@playwright/test";
import { asDesktopApp, choose, windowTitle } from "./desktopHost";
import { dataRoot, expect, fileRow, libraryList, login, openStack, runExperimentJob, showLibrary, test } from "./fixtures";

const workspace = (page: Page, name: string) => page.getByRole("navigation", { name: "Workspaces" }).getByRole("link", { name, exact: true });
const condition = (page: Page, name: string) => page.getByRole("region", { name: `Condition ${name}` });
const experimentFolder = () => `/experiment?folder=${encodeURIComponent(path.join(dataRoot(), "experiment"))}`;

test("opening a stack of another dataset, a flat one, offers to start from it", async ({ page }) => {
  await login(page, experimentFolder());
  await expect(condition(page, "Control")).toBeVisible();
  await workspace(page, "Explore").click();
  await openStack(page, ["Series A"], "2h_1.tif");
  await workspace(page, "Experiment").click();
  await expect(page.getByText("This experiment is from experiment.")).toBeVisible();
  await page.getByRole("button", { name: "Start from Series A" }).click();
  await expect(condition(page, "48 h")).toBeVisible();
});

test("browsing to another dataset's folder in the library offers to start from it", async ({ page }) => {
  await login(page, experimentFolder());
  await expect(condition(page, "Control")).toBeVisible();
  await workspace(page, "Explore").click();
  await openStack(page, ["experiment", "Control"], "c1.tif");
  // back up to the library's folder, then into the flat time course, opening none of its stacks
  const dock = await showLibrary(page);
  await dock.getByText("data", { exact: true }).click();
  await fileRow(libraryList(page, "data"), "Series A").dblclick();
  await expect(libraryList(page, "Series A")).toBeVisible();
  await workspace(page, "Experiment").click();
  await expect(page.getByText("This experiment is from experiment.")).toBeVisible();
  // the folder picker starts in the dataset open, not the experiment's
  await page.getByRole("button", { name: "Fill from a folder…" }).click();
  await expect(page.getByRole("button", { name: "Fill from “Series A”" })).toBeVisible();
});

for (const [kind, folders] of [
  ["a flat one", ["Series A"]],
  ["one of condition folders", ["experiment"]],
] as const) {
  test(`a dataset chosen in the library, ${kind}, is the one Experiment opens on (r13 walk-2 M3)`, async ({ page }) => {
    await login(page);
    await showLibrary(page);
    let here = "data";
    for (const folder of folders) {
      await fileRow(libraryList(page, here), folder).dblclick();
      here = folder;
    }
    await expect(libraryList(page, here)).toBeVisible();
    await page.keyboard.press("Escape");
    await workspace(page, "Experiment").click();
    await expect(page.getByRole("button", { name: `Fill from ${here}`, exact: true })).toBeVisible();
  });
}

/** The dataset the top bar names. */
const documentName = (page: Page) => page.getByRole("banner").locator("[class*=docName]");

test("File › Open Folder… in the desktop app opens that dataset: the title, Experiment and the next launch follow it", async ({ page }) => {
  // Regression (r11 R3/R4): opening a folder left the one before open, so the title named it and the experiment
  // silently took the new dataset's analysis, ready to run, without asking which to keep
  await asDesktopApp(page);
  await login(page, experimentFolder());
  await expect(condition(page, "Control")).toBeVisible();
  await workspace(page, "Explore").click();
  await choose(page, path.join(dataRoot(), "Series A"));
  // the write that names the dataset as the window's folder: the recent-datasets list is written first, often alone in an earlier flush
  const remembered = page.waitForResponse((r) => {
    if (r.request().method() !== "POST" || !r.url().endsWith("/api/prefs")) return false;
    const session = (r.request().postDataJSON() as Record<string, string | null>)["fluorostats.session.v1"];
    return !!session && (JSON.parse(session) as { folderPath?: string | null }).folderPath?.endsWith("Series A") === true;
  });
  await page.keyboard.press("ControlOrMeta+O");
  await expect(documentName(page)).toHaveText("Series A");
  await expect.poll(() => windowTitle(page)).toBe("Series A — FluoroStats");
  await workspace(page, "Experiment").click();
  await expect(page.getByText("This experiment is from experiment.")).toBeVisible();
  // nothing changes before the answer
  await expect(condition(page, "Control")).toBeVisible();
  await expect(condition(page, "48 h")).toHaveCount(0);
  // the next launch opens the same dataset, and asks again; the app writes what it remembers 200 ms after a change,
  // so a relaunch sooner than that is one without it
  await remembered;
  await page.reload();
  await expect(documentName(page)).toHaveText("Series A");
  await expect(page.getByText("This experiment is from experiment.")).toBeVisible();
  await page.getByRole("button", { name: "Start from Series A" }).click();
  await expect(condition(page, "48 h")).toBeVisible();
});

test("viewing a run of another dataset leaves the open dataset as it was (r14 walk-3 R13-8b)", async ({ page }) => {
  // Regression: viewing a run set the window's open dataset to the run's, so Experiment then asked "X is open now"
  test.setTimeout(180_000);
  const id = await runExperimentJob(`E2E open dataset ${Date.now()}`);
  await login(page);
  await openStack(page, ["Series A"], "2h_1.tif");
  await expect(documentName(page)).toHaveText("Series A");
  // into the run in the same window (no reload), as the runs rail goes there
  await page.evaluate((to) => {
    history.pushState({}, "", to);
    dispatchEvent(new PopStateEvent("popstate"));
  }, `/results?job=${id}`);
  await expect(page.getByRole("tablist", { name: "Result views" })).toBeVisible();
  await expect(documentName(page)).toHaveText("experiment");
  await workspace(page, "Explore").click();
  await expect(documentName(page)).toHaveText("Series A");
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
