// Results of a finished run: summary charts, tables, figures and the record.
//
// One run of the two-condition fixture experiment is submitted through the API before
// the tests (the UI submission itself is covered in experiment.spec.ts); each test then
// opens it from its /results?job= link. A folder (quant) run of the three-condition
// fixture, which skips one file that is not an image, covers the all-pairs tests and
// the notice of skipped files.

import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import type { Page } from "@playwright/test";
import { apiClient, dataRoot, expect, login, runExperimentJob, test } from "./fixtures";

const here = path.dirname(fileURLToPath(import.meta.url));
const VERSION = /^version = "(.+)"$/m.exec(readFileSync(path.resolve(here, "..", "..", "pyproject.toml"), "utf8"))![1]!;
const LABEL = `E2E results ${Date.now()}`;

// One run per describe, opened by each of its tests in turn.
test.describe.configure({ mode: "default" });

const tab = (page: Page, name: RegExp) => page.getByRole("tablist", { name: "Result views" }).getByRole("tab", { name });
const tabPanel = (page: Page) => page.getByRole("region", { name: "Run" }).getByRole("tabpanel");

/** Submit a "Network in 3D" run of the quant fixture folder and wait until it ends; returns its output folder. */
async function runQuantJob(label: string, timeoutMs = 120_000): Promise<string> {
  const api = await apiClient();
  try {
    const res = await api.post("/api/jobs", { data: { kind: "quant3d", label, input_dir: path.join(dataRoot(), "quant"), params: {} } });
    expect(res.status(), await res.text()).toBe(201);
    const { id } = (await res.json()) as { id: string };
    let job = { status: "", output_dir: "" };
    await expect
      .poll(
        async () => {
          job = (await (await api.get(`/api/jobs/${id}`)).json()) as typeof job;
          return ["succeeded", "failed", "cancelled", "interrupted"].includes(job.status);
        },
        { timeout: timeoutMs },
      )
      .toBe(true);
    // A skipped file makes the command exit with an error after writing every result.
    expect(job.status).toBe("failed");
    return job.output_dir;
  } finally {
    await api.dispose();
  }
}

test.describe("a finished domains run", () => {
  let jobId = "";
  test.beforeAll(async () => {
    test.setTimeout(150_000);
    jobId = await runExperimentJob(LABEL);
  });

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
    // The analysis's own views: every structure's size, and inside vs surrounding gel by depth.
    await expect(panel.getByRole("heading", { name: "Structures", exact: true })).toBeVisible();
    await expect(panel.getByRole("img", { name: /^Structure diameters\. Control: 0 structures.*; Treated: \d+ structures/ })).toBeVisible();
    await expect(panel.getByText(/^Large: ≥ 50 µm$/)).toBeVisible();
    await expect(panel.getByRole("heading", { name: "Inside structures and surrounding gel, by depth" })).toBeVisible();
  });

  test("Summary charts any measure the user picks, named from the metric dictionary", async ({ page }) => {
    const panel = tabPanel(page);
    const chart = (name: string) => panel.getByRole("img", { name: new RegExp(`^${name}\\. Control: mean`) });
    await expect(chart("Share of gel volume")).toBeVisible();
    await expect(chart("Structures found")).toHaveCount(0);

    await panel.getByText(/^Choose measures \(4 of \d+ shown\)$/).click();
    const picker = panel.getByRole("group", { name: "Measures to chart" });
    await picker.getByRole("checkbox", { name: "Structures found" }).check();
    await expect(chart("Structures found")).toBeVisible();
    await picker.getByRole("checkbox", { name: "Share of gel volume" }).uncheck();
    await expect(chart("Share of gel volume")).toHaveCount(0);
    await expect(panel.getByText(/^Choose measures \(4 of \d+ shown\)$/)).toBeVisible();

    // The choice is kept for this analysis, and "Usual measures" brings the usual set back.
    await page.reload();
    await expect(chart("Structures found")).toBeVisible();
    await panel.getByText(/^Choose measures/).click();
    await panel.getByRole("button", { name: "Usual measures" }).click();
    await expect(chart("Share of gel volume")).toBeVisible();
    await expect(chart("Structures found")).toHaveCount(0);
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
});

test.describe("a folder run that skipped a file", () => {
  let outputDir = "";
  test.beforeAll(async () => {
    test.setTimeout(150_000);
    outputDir = await runQuantJob(`E2E quant ${Date.now()}`);
  });

  test.beforeEach(async ({ page }) => {
    await login(page, `/results?path=${encodeURIComponent(outputDir)}`);
    await expect(page.getByRole("region", { name: "Run" }).locator("header")).toContainText("3D network and coverage");
  });

  test("names the skipped file and why, above every view", async ({ page }) => {
    const notice = page.getByRole("region", { name: "Run" }).getByRole("status").filter({ hasText: "Incomplete" });
    await expect(notice).toContainText("Incomplete: 1 file could not be measured");
    const files = notice.getByRole("list", { name: "Files not measured" });
    await expect(files.getByRole("listitem")).toHaveCount(1);
    await expect(files.getByRole("listitem")).toContainText("Treated/broken.tif");
    await expect(files.getByRole("listitem")).toContainText(/TIFF/i);
    await tab(page, /^Tables/).click();
    await expect(notice).toBeVisible();
  });

  test("compares every pair of conditions in the comparison table", async ({ page }) => {
    const panel = tabPanel(page);
    await expect(panel.getByRole("heading", { name: "Comparison between conditions" })).toBeVisible();
    const tests = panel.getByRole("table").filter({ has: page.getByRole("columnheader", { name: "Conditions" }) });
    await expect(tests.getByRole("columnheader", { name: "Cliff's δ" })).toBeVisible();
    const volume = tests.getByRole("row").filter({ has: page.getByRole("rowheader", { name: "Volume fraction", exact: true }) });
    await expect(volume).toHaveCount(3); // Control, Treated and Mixed, two at a time
    for (const pair of [/Control vs Treated|Treated vs Control/, /Control vs Mixed|Mixed vs Control/, /Treated vs Mixed|Mixed vs Treated/]) {
      await expect(volume.filter({ hasText: pair })).toHaveCount(1);
    }
    await expect(panel.getByText(/^Every pair of conditions, one row per measure and pair, Mann-Whitney U, two-sided\.$/)).toBeVisible();
  });
});
