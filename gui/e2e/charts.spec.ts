// Every output as a chart: the per-object rose and scatter of a 2D run with object
// shapes, the effect-size and interval charts of a statistics run, "Chart this table"
// on any CSV, and saving a chart as SVG and PNG.

import path from "node:path";
import type { Page } from "@playwright/test";
import { chooseTable, dataRoot, expect, login, runJob, showView, test } from "./fixtures";

test.describe.configure({ mode: "default" });

const summary = (page: Page) => page.getByRole("tabpanel", { name: "summary" });

test.describe("a 2D run that measured every object's shape", () => {
  let outputDir = "";
  test.beforeAll(async () => {
    test.setTimeout(150_000);
    const params = { count_objects: true, object_shape: true };
    const job = await runJob({ kind: "quant2d", label: `E2E shapes ${Date.now()}`, input_dir: path.join(dataRoot(), "cells2d"), params });
    expect(job.status).toBe("succeeded");
    outputDir = job.output_dir;
  });

  test.beforeEach(async ({ page }) => {
    await login(page, `/results?path=${encodeURIComponent(outputDir)}`);
    await showView(page, "Objects");
    await expect(summary(page).getByRole("heading", { name: "Objects", exact: true })).toBeVisible();
  });

  test("draws object directions as a rose and two object measures as a scatter, with the numbers a click away", async ({ page }) => {
    const objects = summary(page).getByRole("region", { name: "Objects" });
    await objects.getByRole("combobox", { name: "Object measure" }).selectOption({ label: "Direction (°)" });
    await expect(objects.getByRole("img", { name: /^Object direction\. .*Long: \d+ objects, most between [2-6]\d° and/ })).toBeVisible();
    const rose = objects.locator("figure").filter({ hasText: "Object direction" });
    await rose.getByRole("button", { name: "Show data" }).click();
    await expect(rose.getByRole("table")).toContainText("0–15°");

    await objects.getByRole("radio", { name: "Two measures" }).click();
    await expect(objects.getByRole("img", { name: /^Elongation against Diameter \(µm\), one point per object\. (Long|Round): \d+ objects; (Long|Round): \d+ objects$/ })).toBeVisible();
    await objects.getByRole("combobox", { name: "Up" }).selectOption({ label: "Solidity" });
    await expect(objects.getByRole("img", { name: /^Solidity against Diameter \(µm\)/ })).toBeVisible();
  });

  test("saves a chart as SVG and as PNG", async ({ page }) => {
    await showView(page, "Two measures");
    const card = summary(page).locator("figure").filter({ hasText: "Two measures per sample" });
    const svg = page.waitForEvent("download");
    await card.getByRole("button", { name: "Save Two measures per sample as SVG" }).click();
    expect((await svg).suggestedFilename()).toMatch(/^.+ — Two measures per sample\.svg$/);
    const png = page.waitForEvent("download");
    await card.getByRole("button", { name: "Save Two measures per sample as PNG" }).click();
    expect((await png).suggestedFilename()).toMatch(/^.+ — Two measures per sample\.png$/);
  });

  test("charts any table from the Tables tab, the kind of chart following the data", async ({ page }) => {
    await page.getByRole("tablist", { name: "Result views" }).getByRole("tab", { name: /^Tables/ }).click();
    await chooseTable(page, "Per object");
    await page.getByRole("button", { name: "Analyse" }).click();
    await page.getByRole("menu", { name: "Analyse" }).getByRole("menuitemcheckbox", { name: "Chart this table" }).click();
    const chart = page.getByRole("region", { name: "Chart of Per object" });
    // a per-object table opens as every object's diameter per condition
    await expect(chart.getByRole("img", { name: /^Diameter\. (Long|Round): mean .*, n = \d+; (Long|Round): mean/ })).toBeVisible();
    await chart.getByRole("combobox", { name: "Across" }).selectOption({ label: "Nothing: how the values spread" });
    await expect(chart.getByRole("img", { name: /^Diameter\. (Long|Round): \d+ rows, median/ })).toBeVisible();
    await chart.getByRole("combobox", { name: "Across" }).selectOption("elongation");
    await expect(chart.getByRole("img", { name: /^Diameter \(µm\) against Elongation, one point per row/ })).toBeVisible();
  });
});

test.describe("a statistics run", () => {
  let outputDir = "";
  test.beforeAll(async () => {
    test.setTimeout(150_000);
    const params = { group: "group", analyses: ["pairs", "bootstrap"], n_boot: 200 };
    const job = await runJob({ kind: "stats", label: `E2E stats charts ${Date.now()}`, input_file: path.join(dataRoot(), "tables", "samples.csv"), params });
    expect(job.status).toBe("succeeded");
    outputDir = job.output_dir;
  });

  test("shows Cliff's δ per measure on −1 … +1 with significance by shape, and the bootstrap intervals, beside the tables", async ({ page }) => {
    await login(page, `/results?path=${encodeURIComponent(outputDir)}`);
    const pairs = summary(page).getByRole("region", { name: "Every pair of conditions" });
    // Treated always covers more than Control, read treated against control: δ = +1, large
    await expect(pairs.getByRole("img", { name: /^Cliff's δ per measure\. Area fraction: δ \+1\.00, Treated (tends higher \(large\)|higher \(large\), a clear difference), q = / })).toBeVisible();
    await expect(pairs.getByRole("list", { name: "Key" })).toContainText("q < 0.05");
    await pairs.getByRole("button", { name: "Show data" }).click();
    await expect(pairs.locator("figure").getByRole("table")).toContainText("large");
    await expect(pairs.getByRole("table").last()).toContainText(/Treated (tends higher|higher) \(large\)/);

    const fold = summary(page).getByRole("region", { name: /^Fold change of the medians/ });
    await expect(fold.getByRole("img", { name: /^Fold change of the medians\. Area fraction \(Treated ÷ Control\): [\d.]+× \(95% interval/ })).toBeVisible();
    const means = summary(page).getByRole("region", { name: /^Group means/ });
    await expect(means.getByRole("img", { name: /^Area fraction: group means\. Control: n = 4;/ })).toBeVisible();
  });
});
