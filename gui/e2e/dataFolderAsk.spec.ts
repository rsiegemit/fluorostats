// Release regressions of the data guard (review rounds 9-11), in the real interface and server:
//  - a one-condition experiment filled from a folder asks before writing into that folder (a11y-r11 R0);
//  - the question comes first in the run panel, in view and focused, without a scroll or a key (round-11 run-panel walk H1);
//  - the question is gone, and its button with it, once the output folder changes (round-11 desktop usability R5 and run-panel walk H2).

import { copyFileSync, mkdirSync, readdirSync, rmSync } from "node:fs";
import path from "node:path";
import type { Locator, Page } from "@playwright/test";
import { dataRoot, expect, login, test } from "./fixtures";

// the server's refusal of a folder inside the data is the point: the browser logs its 409
test.use({ expectedConsoleErrors: [/status of 409/] });

/** A dataset of one condition: stacks in a folder of their own, in a folder that holds no stack itself. */
function oneConditionDataset(): string {
  const dataset = path.join(dataRoot(), `Lab Gel One ${Date.now()}`);
  const condition = path.join(dataset, "Only condition");
  mkdirSync(condition, { recursive: true });
  for (const name of ["c1", "c2"]) copyFileSync(path.join(dataRoot(), "experiment", "Control", `${name}.tif`), path.join(condition, `${name}.tif`));
  return dataset;
}

/** Fill the experiment from `dataset`, choose that very folder under "Save in" and press Run: the run panel with the server's question. */
async function askedAboutData(page: Page, dataset: string): Promise<{ side: Locator; ask: Locator; shown: string }> {
  await page.setViewportSize({ width: 1280, height: 800 });
  await login(page, `/experiment?folder=${encodeURIComponent(dataset)}`);
  const side = page.getByRole("complementary", { name: "Analysis and run" });
  const run = side.getByRole("button", { name: "Run the experiment" });
  await expect(run).toBeEnabled({ timeout: 15_000 });
  // named once the folder is read and Run is ready: a name typed while the fill lands has been seen dropped (WebKit)
  await side.getByRole("textbox", { name: "Run name" }).fill(`E2E guard ${Date.now()}`);
  await side.getByRole("radiogroup", { name: "Save results in" }).getByRole("radio", { name: "A folder…" }).click();
  const picker = side.getByRole("group", { name: "Save results in" });
  const name = path.basename(dataset);
  // the picker opens on the list of folders to choose from, never on a root
  await picker.getByRole("listbox", { name: "Folders FluoroStats may read" }).getByRole("option", { name: /^data/ }).dblclick();
  await picker.getByRole("listbox", { name: "Folders in data" }).getByRole("option", { name: new RegExp(`^${name}`) }).dblclick();
  await picker.getByRole("button", { name: `Save in “${name}”` }).click();
  const shown = (await side.locator("[title^='/']").filter({ hasText: new RegExp(`^${name} / E2E guard `) }).getAttribute("title"))!;
  expect(path.dirname(shown)).toBe(dataset);
  const submitted = page.waitForRequest((r) => r.url().endsWith("/api/jobs") && r.method() === "POST");
  await run.click();
  // the folder asked about is the folder shown, and nothing is agreed to yet
  expect((await submitted).postDataJSON()).toMatchObject({ output_dir: shown, confirm_output: null });
  return { side, ask: side.getByRole("alertdialog", { name: "Save into your data?" }), shown };
}

test("a one-condition experiment asks before writing into the folder it was filled from", async ({ page }) => {
  const dataset = oneConditionDataset();
  try {
    const { side, ask } = await askedAboutData(page, dataset);
    // it names the folder the experiment was filled from, as a folder the run reads (not another folder that merely holds data)
    await expect(ask).toBeVisible();
    await expect(ask).toContainText(`“${path.basename(dataset)}”`); // asks, naming the dataset (its reason may say "holds the dataset")
    await expect(ask.getByRole("button", { name: `Save into “${path.basename(dataset)}”` })).toBeVisible();
    // no run started, nothing written: the folder holds its one condition and nothing else
    await expect(page).toHaveURL(/\/experiment\?folder=/);
    expect(readdirSync(dataset)).toEqual(["Only condition"]);
    // keeping the run with FluoroStats's own folder answers the question
    await side.getByRole("radiogroup", { name: "Save results in" }).getByRole("radio", { name: "FluoroStats" }).click();
    await expect(ask).toHaveCount(0);
    expect(readdirSync(dataset)).toEqual(["Only condition"]);
  } finally {
    rmSync(dataset, { recursive: true, force: true });
  }
});

test("the question comes first in the run panel, in view and focused, with no scroll or key", async ({ page }) => {
  const { side, ask } = await askedAboutData(page, path.join(dataRoot(), "experiment"));
  await expect(ask).toBeInViewport({ ratio: 1 });
  const keep = ask.getByRole("button", { name: "Keep in “FluoroStats runs”" });
  await expect(keep).toBeFocused();
  // above the status line and every note under it, never below them, out of view
  const notes = side.getByRole("region", { name: "Run notes" });
  const status = notes.locator("[aria-live='polite']");
  const [askBox, statusBox] = [await ask.boundingBox(), await status.boundingBox()];
  expect(askBox!.y + askBox!.height).toBeLessThanOrEqual(statusBox!.y);
  // Run itself waits for the answer: the question is not a note beside a button that starts another run
  await side.getByRole("radiogroup", { name: "Save results in" }).getByRole("radio", { name: "FluoroStats" }).click();
  await expect(ask).toHaveCount(0);
});

test("the question and its button are gone once the output folder changes", async ({ page }) => {
  const { side, ask } = await askedAboutData(page, path.join(dataRoot(), "experiment"));
  await expect(ask.getByRole("button", { name: "Save into “experiment”" })).toBeVisible();
  await side.getByRole("button", { name: "Change", exact: true }).click();
  const picker = side.getByRole("group", { name: "Save results in" });
  await picker.getByRole("listbox", { name: "Folders FluoroStats may read" }).getByRole("option", { name: /^data/ }).dblclick();
  await picker.getByRole("button", { name: "Save in “data”" }).click();
  // never "Save into “data”" with the old folder behind it
  await expect(ask).toHaveCount(0);
  await expect(side.getByRole("button", { name: /^Save into / })).toHaveCount(0);
  await side.getByRole("radiogroup", { name: "Save results in" }).getByRole("radio", { name: "FluoroStats" }).click();
});
