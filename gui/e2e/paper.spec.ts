// The paper's analyses as a scientist reaches them: a 2D run's own objects scored against
// a folder of true labels from the run, any table opened from the File menu or ⌘K, every
// required setting held before Run, and an experiment continued after a reload.

import path from "node:path";
import type { Page } from "@playwright/test";
import { dataRoot, expect, fileRow, login, resultPanel, runJob, test, violations } from "./fixtures";

const JOB_TIMEOUT = 120_000;
const summary = (page: Page) => page.getByRole("tabpanel", { name: "summary" });

test.describe("a 2D run that saved its objects as label images", () => {
  test.describe.configure({ mode: "default" });
  let outputDir = "";
  test.beforeAll(async () => {
    test.setTimeout(JOB_TIMEOUT + 30_000);
    const params = { count_objects: true, save_labels: true };
    const job = await runJob({ kind: "quant2d", label: `E2E labels ${Date.now()}`, input_dir: path.join(dataRoot(), "cells2d"), params });
    expect(job.status).toBe("succeeded");
    outputDir = job.output_dir;
  });

  test("is scored against a folder of true labels, image by image, with the answer first", async ({ page }) => {
    test.setTimeout(JOB_TIMEOUT + 60_000);
    await login(page, `/results?path=${encodeURIComponent(outputDir)}`);
    await page.getByRole("button", { name: "Score against ground truth…" }).click();
    const dialog = page.getByRole("dialog", { name: "Score against ground truth" });
    // Run waits for the truth, and says so in words
    await expect(dialog.getByText("Choose “Ground truth” before running.")).toBeVisible();
    await expect(dialog.getByRole("button", { name: "Run" })).toBeDisabled();
    // never into a data folder: an empty output keeps it with FluoroStats's runs, or beside the run
    await expect(dialog.getByRole("radio", { name: "FluoroStats runs" })).toBeChecked();
    await dialog.getByRole("button", { name: "Choose… Ground truth" }).click();
    const picker = dialog.getByRole("group", { name: "Ground truth" });
    await fileRow(picker.getByRole("listbox"), "cells2d truth").dblclick();
    await picker.getByRole("button", { name: "Use “cells2d truth”" }).click();
    const submitted = page.waitForRequest((r) => r.url().endsWith("/api/jobs") && r.method() === "POST");
    await dialog.getByRole("button", { name: "Run" }).click();
    const body = (await submitted).postDataJSON() as { kind: string; input_file: string; params: Record<string, unknown> };
    expect(body).toMatchObject({ kind: "validate", input_file: outputDir, params: { batch: true, truth: path.join(dataRoot(), "cells2d truth") } });
    await expect(page.getByRole("region", { name: "Run" }).locator("header")).toHaveAttribute("data-status", "succeeded", { timeout: JOB_TIMEOUT });

    // a folder scored in several conditions leads with each condition's F1, in order, and says the pooled F1 after it
    await expect(summary(page).getByText(/^F1 by condition, in order, at an overlap of 0\.5: Long \d\.\d+ and Round \d\.\d+\./)).toBeVisible();
    await expect(summary(page).getByText(/^Over every image together: F1 \d\.\d+ \(95% CI .+\) over 6 images at an overlap of 0\.5; Dice /)).toBeVisible();
    await expect(summary(page).getByRole("figure").filter({ hasText: "F1 by condition" }).locator("svg[role='img']")).toHaveAttribute("aria-label", /^F1 by condition\. Long: .*; Round: /);
    const means = summary(page).getByRole("figure").filter({ hasText: "Mean scores, with 95% intervals" });
    await expect(means.locator("svg[role='img']")).toHaveAttribute("aria-label", /F1 \(objects found\), All images: .*F1 \(objects found\), Long: .*F1 \(objects found\), Round: /);
    await expect(summary(page).getByRole("figure").filter({ hasText: "Average precision by overlap" })).toBeVisible();
    const perImage = summary(page).getByRole("region", { name: "Scores of each image" }).getByRole("table");
    await expect(perImage.getByRole("columnheader", { name: "True objects" })).toBeVisible();
    await expect(perImage.getByRole("row")).toHaveCount(7); // header + 6 images
    await expect(perImage).not.toContainText("n_gt");
    // its wide table scrolls from the keyboard (design r5 R5-2): axe finds nothing, the figure is titled by what it shows
    expect(await violations(page)).toEqual([]);
    await page.getByRole("tab", { name: /^Figures/ }).click();
    await expect(resultPanel(page).getByText("F1 per image", { exact: true }).first()).toBeVisible();
    expect(await violations(page)).toEqual([]);
  });
});

test("Open a table… from the palette reaches the tests any CSV can run, greying those it cannot with why", async ({ page }) => {
  await login(page);
  await page.keyboard.press("ControlOrMeta+k");
  const palette = page.getByRole("dialog", { name: "Command palette" });
  await palette.getByRole("combobox").fill("open a table");
  await palette.getByRole("option").filter({ hasText: "Open a table…" }).click();
  const open = page.getByRole("dialog", { name: "Open a table" });
  await fileRow(open.getByRole("listbox"), "tables").click(); // a table picker opens a folder at one click
  await fileRow(open.getByRole("listbox"), "counts.csv").click();
  // the table opens on its own page, in place of a run
  const opened = page.getByRole("region", { name: "counts.csv" });
  await expect(opened.getByRole("heading", { level: 1, name: "counts.csv" })).toBeVisible();
  await expect(page.getByRole("dialog", { name: "counts.csv" })).toHaveCount(0);
  await opened.getByRole("button", { name: "Compare conditions…" }).click();
  const dialog = page.getByRole("dialog", { name: "Compare conditions" });
  // one column of groups: the tests within strata and of two factors are greyed with why, never offered to fail (r13 walk-3 L-h)
  for (const name of [/^Within each stratum.*: needs a second column that groups the samples/, /^Two factors \(Scheirer–Ray–Hare\): needs a second column/]) await expect(dialog.getByRole("switch", { name })).toBeDisabled();
  await expect(dialog.getByRole("switch", { name: /^Trend across ordered groups/ })).toBeEnabled();
  await expect(dialog).not.toContainText("--stratum");
});

// Regression (r13 paper R1): a table with no column of groups had every tool off, the agreement of two methods too
test("a method comparison with no groups (one row per image, one column per method) is checked for agreement from Open a table…", async ({ page }) => {
  test.setTimeout(JOB_TIMEOUT + 60_000);
  await login(page);
  await page.keyboard.press("ControlOrMeta+k");
  const palette = page.getByRole("dialog", { name: "Command palette" });
  await palette.getByRole("combobox").fill("open a table");
  await palette.getByRole("option").filter({ hasText: "Open a table…" }).click();
  const open = page.getByRole("dialog", { name: "Open a table" });
  await fileRow(open.getByRole("listbox"), "tables").click();
  await fileRow(open.getByRole("listbox"), "per_image_methods.csv").click();
  const opened = page.getByRole("region", { name: "per_image_methods.csv" });
  await expect(opened.getByRole("heading", { level: 1, name: "per_image_methods.csv" })).toBeVisible();
  // no groups to compare, said in words; the agreement of two methods (and a join) still on
  await expect(opened.getByText("No groups to compare.")).toBeVisible();
  for (const name of ["Compare conditions…", "Test a trend…", "Make a figure…", "Plan sample size…"]) await expect(opened.getByRole("button", { name })).toBeDisabled();
  await expect(opened.getByRole("button", { name: "Add another table's columns…" })).toBeEnabled();
  await opened.getByRole("button", { name: "Agree with another measure…" }).click();
  const dialog = page.getByRole("dialog", { name: "Agree with another measure" });
  await dialog.getByRole("combobox", { name: "First method" }).selectOption("method_a");
  await dialog.getByRole("combobox", { name: "Second method" }).selectOption("reference");
  const submitted = page.waitForRequest((r) => r.url().endsWith("/api/jobs") && r.method() === "POST");
  await dialog.getByRole("button", { name: "Run" }).click();
  const body = (await submitted).postDataJSON() as { kind: string; input_file: string; params: Record<string, unknown> };
  expect(body).toMatchObject({ kind: "agreement", input_file: path.join(dataRoot(), "tables", "per_image_methods.csv"), params: { method_a: "method_a", method_b: "reference" } });
  await expect(page.getByRole("region", { name: "Run" }).locator("header")).toHaveAttribute("data-status", "succeeded", { timeout: JOB_TIMEOUT });
  await expect(summary(page).getByRole("heading", { name: "Agree with another measure" })).toBeVisible();
  const numbers = summary(page).getByRole("table", { name: "Agreement, with 95% confidence intervals" });
  // every image: n 10, each estimate with its interval
  await expect(numbers.getByRole("row").filter({ hasText: "All samples" })).toContainText(/10.*\(.+ to .+\)/);
});

// Regression (r14 paper R2): a grouped table with one measure was told no column named its groups
test("a grouped table with one measure opens with no notice, the group tools on, and a two-group trend and Agreement off with why", async ({ page }) => {
  await login(page);
  await page.keyboard.press("ControlOrMeta+k");
  const palette = page.getByRole("dialog", { name: "Command palette" });
  await palette.getByRole("combobox").fill("open a table");
  await palette.getByRole("option").filter({ hasText: "Open a table…" }).click();
  const open = page.getByRole("dialog", { name: "Open a table" });
  await fileRow(open.getByRole("listbox"), "tables").click();
  await fileRow(open.getByRole("listbox"), "one_measure.csv").click();
  const opened = page.getByRole("region", { name: "one_measure.csv" });
  await expect(opened.getByRole("heading", { level: 1, name: "one_measure.csv" })).toBeVisible();
  await expect(opened.getByText(/Nothing to analyse yet|No groups to compare|No column names/)).toHaveCount(0);
  for (const name of ["Compare conditions…", "Make a figure…", "Plan sample size…", "Add another table's columns…"]) await expect(opened.getByRole("button", { name })).toBeEnabled();
  // two groups (ctrl, treated) are no trend: greyed with its dialog's reason (r15 paper G7)
  await expect(opened.getByRole("button", { name: "Test a trend…" })).toBeDisabled();
  await expect(opened.getByRole("button", { name: "Test a trend…" })).toHaveAccessibleDescription("A trend needs 3 or more groups.");
  const agree = opened.getByRole("button", { name: "Agree with another measure…" });
  await expect(agree).toBeDisabled();
  await expect(agree).toHaveAccessibleDescription("Agreement needs two measures of the same rows.");
  await opened.getByRole("button", { name: "Compare conditions…" }).click();
  await expect(page.getByRole("dialog", { name: "Compare conditions" })).toBeVisible();
});

test("the experiment being set up is offered again after a reload", async ({ page }) => {
  const saved = page.waitForResponse((r) => r.url().endsWith("/api/prefs") && r.request().method() === "POST");
  await login(page, `/experiment?folder=${encodeURIComponent(path.join(dataRoot(), "experiment"))}`);
  await expect(page.getByRole("region", { name: "Condition Control" })).toBeVisible();
  await saved;
  await page.evaluate(() => window.sessionStorage.clear()); // as a new window, or a restart, would start
  await page.goto("/experiment");
  await page.getByRole("button", { name: "Continue it" }).click();
  await expect(page.getByRole("region", { name: "Condition Control" })).toBeVisible();
});
