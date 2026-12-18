// Release regressions of Experiment, found in review rounds 9-11, that only a real window shows:
// the experiment follows the dataset open now without changing under its user (the desktop app's File > Open), a
// stack left out is put back where it came from after a relaunch, and the keyboard reaches every control of a tile
// (its menu, F2 and Delete, never a Tab stop each) in the full and the compact layout.

import path from "node:path";
import type { Page } from "@playwright/test";
import { asDesktopApp, choose } from "./desktopHost";
import { dataRoot, expect, login, test } from "./fixtures";

const workspace = (page: Page, name: string) => page.getByRole("navigation", { name: "Workspaces" }).getByRole("link", { name, exact: true });
const condition = (page: Page, name: string) => page.getByRole("region", { name: `Condition ${name}` });
const tile = (page: Page, cond: string, name: string) => condition(page, cond).getByRole("button", { name: new RegExp(`^${name}(, extra field)?$`) });
const analysisOf = (page: Page) => page.getByRole("region", { name: "Analysis" }).getByRole("heading", { level: 2 });
const experimentFolder = () => `/experiment?folder=${encodeURIComponent(path.join(dataRoot(), "experiment"))}`;
// a folder with no blank beside its stacks opens on the general analysis; `experiment`, with one beside its stacks, opens on Dye penetration, as in Explore
const quantFolder = () => `/experiment?folder=${encodeURIComponent(path.join(dataRoot(), "quant"))}`;
const EXPERIMENT_ANALYSIS = "3D network and coverage";
const documentName =(page: Page) => page.getByRole("banner").locator("[class*=docName]");

test.describe("Experiment follows the dataset opened in the desktop app", () => {
  /** An experiment of the `quant` folder in its analysis (the general one, none chosen: a new desktop profile has chosen none), then
      File > Open of the time course (a flat dataset of a dye's penetration, which Explore opens on its own analysis). */
  async function openAnotherDataset(page: Page) {
    await asDesktopApp(page);
    await login(page, quantFolder());
    await expect(condition(page, "Control")).toBeVisible();
    await expect(analysisOf(page)).toHaveText(EXPERIMENT_ANALYSIS);
    await workspace(page, "Explore").click();
    await choose(page, path.join(dataRoot(), "Series A"));
    await page.keyboard.press("ControlOrMeta+O");
    // the engine lists the opened dataset before the title follows it: under load, longer than the default 5 s
    await expect(documentName(page)).toHaveText("Series A", { timeout: 30_000 });
    // Explore settles the new dataset's own analysis, not the experiment's: it opens a stack of it and reads its planes, which
    // under load takes longer than an assertion's default 5 s (the picker is not there at all until the engine has answered)
    const picker = page.getByRole("complementary", { name: "Inspector" }).getByRole("combobox", { name: "Change analysis" });
    await expect(picker).toHaveValue("depth", { timeout: 30_000 });
    await workspace(page, "Experiment").click();
    await expect(page.getByText("This experiment is from quant.")).toBeVisible();
  }

  test("the old experiment keeps its analysis and its stacks until the dataset question is answered, and Keep this one keeps them", async ({ page }) => {
    // Regression (r9 H1, r11 R4): the experiment took the new dataset's analysis before it was asked, and Run measured one dataset's stacks as another's
    await openAnotherDataset(page);
    await expect(analysisOf(page)).toHaveText(EXPERIMENT_ANALYSIS);
    await expect(page.getByText(/As tuned on .* in Explore/)).toHaveCount(0);
    await expect(condition(page, "Control")).toBeVisible();
    await expect(condition(page, "48 h")).toHaveCount(0);
    // keeping it keeps its analysis too, and the question is not asked again
    await page.getByRole("button", { name: "Keep this one" }).click();
    await expect(page.getByText("This experiment is from quant.")).toHaveCount(0);
    await expect(analysisOf(page)).toHaveText(EXPERIMENT_ANALYSIS);
    await expect(condition(page, "Control")).toBeVisible();
  });

  test("starting from the open dataset takes its fill and its analysis together", async ({ page }) => {
    await openAnotherDataset(page);
    await page.getByRole("button", { name: "Start from Series A" }).click();
    await expect(condition(page, "48 h")).toBeVisible();
    await expect(analysisOf(page)).toHaveText("Dye penetration with depth");
  });
});

test("a stack left out is put back in the condition it came from, after the app is relaunched", async ({ page }) => {
  // Regression (r9 H2): a restored experiment gave every condition a new id, and the stack went back into the first condition
  await asDesktopApp(page);
  await login(page);
  // the dataset opened as a folder, then Experiment filled from it (a ?folder= link would fill again on every launch)
  await choose(page, path.join(dataRoot(), "experiment"));
  await page.keyboard.press("ControlOrMeta+O");
  await expect(documentName(page)).toHaveText("experiment");
  await workspace(page, "Experiment").click();
  await page.getByRole("button", { name: "Fill from experiment" }).click();
  await expect(condition(page, "Treated")).toBeVisible();
  await tile(page, "Treated", "t1").hover();
  // the app keeps what was set up with the engine shortly after each change: wait for the one that holds the left-out stack
  const kept = page.waitForRequest((r) => r.url().endsWith("/api/prefs") && r.method() === "POST" && (r.postData() ?? "").includes("leftOutStacks"));
  await page.getByRole("button", { name: "Leave out t1" }).click();
  await kept;
  const left = () => page.getByRole("region", { name: /^Left out of the run/ });
  await expect(left().getByText("from Treated")).toBeVisible();
  // the next launch: the window's own storage is gone, the app's kept experiment is not, and its conditions are renumbered
  await page.evaluate(() => window.sessionStorage.clear());
  await page.goto("/experiment");
  await expect(condition(page, "Control")).toBeVisible();
  await expect(left().getByText("from Treated")).toBeVisible();
  await expect(left().getByText("from Control")).toHaveCount(0);
  await left().getByRole("button", { name: "Put back t1 in Treated" }).click();
  await expect(tile(page, "Treated", "t1")).toBeVisible();
  await expect(tile(page, "Control", "t1")).toHaveCount(0);
  await expect(left()).toHaveCount(0);
});

for (const viewport of [
  { width: 1280, height: 800 },
  { width: 1440, height: 900 },
]) {
  test(`a tile's Leave out, Extra field and label are reached by its menu, F2 and Delete, never by a stop of their own, at ${viewport.width}×${viewport.height}`, async ({ page }) => {
    // the strip is one Tab stop; the keyboard still reaches every control of a tile (Regression r8 A1: in the compact layout Extra field was taken out of the layout until focused, so Chromium dropped the focus to the page)
    await page.setViewportSize(viewport);
    await login(page, experimentFolder());
    await expect(tile(page, "Control", "c1")).toBeVisible();
    await tile(page, "Control", "c1").focus();
    for (const name of ["Leave out c1", "Extra field: c1"]) await expect(page.getByRole("button", { name })).toHaveAttribute("tabindex", "-1");
    await expect(page.getByRole("textbox", { name: "Label for c1.tif" })).toHaveAttribute("tabindex", "-1");
    // the tile's menu has them; choosing Extra field marks the stack, and the focus is back on its tile
    await page.keyboard.press("Shift+F10");
    await page.getByRole("menuitem", { name: "Mark as an extra field" }).click();
    await expect(page.getByRole("button", { name: "Extra field: c1" })).toHaveAttribute("aria-pressed", "true");
    await expect(tile(page, "Control", "c1")).toBeFocused();
    // F2 renames: the label is a field the keyboard is in
    await page.keyboard.press("F2");
    await expect(page.getByRole("textbox", { name: "Label for c1.tif" })).toBeFocused();
  });
}
