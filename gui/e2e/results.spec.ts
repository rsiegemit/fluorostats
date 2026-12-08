// Results of a finished run: summary charts, tables, figures and the record.
//
// One run of the two-condition fixture experiment is submitted through the API before
// the tests (the UI submission itself is covered in experiment.spec.ts); each test then
// opens it from its /results?job= link.

import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import type { Page } from "@playwright/test";
import { expect, login, runExperimentJob, test } from "./fixtures";

const here = path.dirname(fileURLToPath(import.meta.url));
const VERSION = /^version = "(.+)"$/m.exec(readFileSync(path.resolve(here, "..", "..", "pyproject.toml"), "utf8"))![1]!;
const LABEL = `E2E results ${Date.now()}`;

// One run for the whole file, opened by every test in turn.
test.describe.configure({ mode: "default" });
let jobId = "";
test.beforeAll(async () => {
  test.setTimeout(150_000);
  jobId = await runExperimentJob(LABEL);
});

const tab = (page: Page, name: RegExp) => page.getByRole("tablist", { name: "Result views" }).getByRole("tab", { name });
const tabPanel = (page: Page) => page.getByRole("region", { name: "Run" }).getByRole("tabpanel");

test.beforeEach(async ({ page }) => {
  await login(page, `/results?job=${jobId}`);
  const header = page.getByRole("region", { name: "Run" }).locator("header");
  await expect(header.getByRole("heading", { level: 1 })).toHaveText(LABEL);
  await expect(header.getByText("Finished", { exact: true })).toBeVisible();
  await expect(header).toContainText("Find rounded structures");
});

test("Summary charts each measure per sample for both conditions and compares them", async ({ page }) => {
  await expect(tab(page, /^Summary/)).toHaveAttribute("aria-selected", "true");
  const panel = tabPanel(page);
  await expect(panel.getByRole("heading", { name: "Per sample" })).toBeVisible();
  const charts = panel.getByRole("img", { name: /Control: mean .*, n = 2; Treated: mean .*, n = 2/ });
  await expect(charts.first()).toBeVisible();
  expect(await charts.count()).toBeGreaterThanOrEqual(2);
  // Two samples per condition is few, and the summary says so.
  await expect(panel.getByText("Small samples: as few as 2 samples per condition")).toBeVisible();
  await expect(panel.getByRole("heading", { name: "Comparison between conditions" })).toBeVisible();
});

test("Tables lists the run's CSV files and sorts a column both ways", async ({ page }) => {
  await tab(page, /^Tables/).click();
  await expect(page).toHaveURL(/tab=tables/);
  const files = tabPanel(page).getByRole("navigation", { name: "Tables" });
  for (const name of ["domains_per_stack.csv", "domains_per_domain.csv", "domains_group_summary.csv", "contrasts.csv"]) {
    await expect(files.getByRole("button", { name: new RegExp(`^${name.replace(".", "\\.")}`) })).toBeVisible();
  }

  await files.getByRole("button", { name: /^domains_per_stack\.csv/ }).click();
  const table = tabPanel(page).getByRole("table");
  await expect(tabPanel(page).getByText(/^4 rows, \d+ columns$/)).toBeVisible();
  const header = table.getByRole("columnheader", { name: "stack", exact: true });
  const firstStack = async () => {
    const col = await table.getByRole("columnheader").allInnerTexts();
    const index = col.findIndex((c) => c.trim() === "stack");
    return table.getByRole("row").nth(1).getByRole("cell").nth(index);
  };
  await expect(header).toHaveAttribute("aria-sort", "none");
  await header.getByRole("button").click();
  await expect(header).toHaveAttribute("aria-sort", "ascending");
  await expect(await firstStack()).toHaveText("c1");
  await header.getByRole("button").click();
  await expect(header).toHaveAttribute("aria-sort", "descending");
  await expect(await firstStack()).toHaveText("t2");
});

test("Figures shows thumbnails and the lightbox opens and closes with Esc", async ({ page }) => {
  await tab(page, /^Figures/).click();
  const panel = tabPanel(page);
  const thumbs = panel.getByRole("button", { name: /^Enlarge / });
  await expect(thumbs).toHaveCount(8); // a QC overlay and a 3D render per stack
  // Thumbnails are real, loaded images.
  const img = thumbs.first().locator("img");
  await expect(img).toBeVisible();
  await expect.poll(() => img.evaluate((el: HTMLImageElement) => el.complete && el.naturalWidth > 0)).toBe(true);

  const title = (await thumbs.first().getAttribute("aria-label"))!.replace(/^Enlarge /, "");
  await thumbs.first().click();
  const lightbox = page.getByRole("dialog", { name: title });
  await expect(lightbox).toBeVisible();
  await expect(lightbox.getByRole("img", { name: title })).toBeVisible();
  await expect(lightbox).toContainText("1 of 8");
  await page.keyboard.press("ArrowRight");
  await expect(page.getByRole("dialog")).toContainText("2 of 8");
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toHaveCount(0);
});

test("Record shows the FluoroStats version and a Methods paragraph", async ({ page }) => {
  await tab(page, /^Record/).click();
  const panel = tabPanel(page);
  const version = panel.getByText("FluoroStats version", { exact: true }).locator("xpath=..");
  await expect(version).toHaveText(new RegExp(`^FluoroStats version\\s*${VERSION.replace(/\./g, "\\.")}$`));
  await expect(panel.getByRole("heading", { name: "Methods paragraph" })).toBeVisible();
  const methods = panel.getByText(/^Tracer-enriched domains were segmented with fluorostats /i);
  await expect(methods).toContainText(VERSION);
  await expect(methods).toContainText("Conditions: Control (n = 2) and Treated (n = 2).");
  const conditions = panel.getByRole("table");
  await expect(conditions.getByRole("rowheader", { name: "Control" })).toBeVisible();
  await expect(conditions.getByRole("rowheader", { name: "Treated" })).toBeVisible();
});
