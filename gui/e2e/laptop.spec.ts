// Table commands at laptop window sizes: a second table's columns joined onto a run's
// wide table (its picker usable, the keys only those both tables have), agreement of
// the two methods on the joined table, and a lollipop of every pair from pairwise.csv.

import path from "node:path";
import type { Locator, Page } from "@playwright/test";
import { chooseTable, dataRoot, expect, fileRow, libraryList, login, runJob, showLibrary, showOtherFiles, test } from "./fixtures";

const JOB_TIMEOUT = 120_000;
const runHeader = (page: Page) => page.getByRole("region", { name: "Run" }).locator("header");
const tabPanel = (page: Page) => page.getByRole("region", { name: "Run" }).getByRole("tabpanel");

/** Run the dialog's command; resolves to the job request once its results (not an earlier run's) open, finished. */
async function runAndWait(page: Page, dialog: Locator) {
  const submitted = page.waitForResponse((r) => r.url().endsWith("/api/jobs") && r.request().method() === "POST");
  await dialog.getByRole("button", { name: "Run" }).click();
  const response = await submitted;
  const { id } = (await response.json()) as { id: string };
  await expect(page).toHaveURL(new RegExp(`/results\\?job=${id}`));
  await expect(dialog).toHaveCount(0);
  await expect(runHeader(page)).toHaveAttribute("data-status", "succeeded", { timeout: JOB_TIMEOUT });
  return response.request().postDataJSON() as { kind: string; params: Record<string, unknown>; input_file: string };
}

/** In Results, open the Tables tab's table `name` and its Analyse menu item `item`; resolves to the dialog titled `title`. */
async function analyseTable(page: Page, name: string, item: string, title: string) {
  await page.getByRole("tablist", { name: "Result views" }).getByRole("tab", { name: /^Tables/ }).click();
  await chooseTable(tabPanel(page), name);
  await tabPanel(page).getByRole("button", { name: "Analyse" }).click();
  await page.getByRole("menu", { name: "Analyse" }).getByRole("menuitem", { name: item }).click();
  const dialog = page.getByRole("dialog", { name: title });
  await expect(dialog).toBeVisible();
  return dialog;
}

for (const viewport of [
  { width: 1440, height: 900 },
  { width: 1280, height: 800 },
]) {
  test.describe(`at ${viewport.width}×${viewport.height}`, () => {
    test.use({ viewport });

    test("joins manual counts onto a wide run table, matching on the shared stack, then measures the two methods' agreement", async ({ page }) => {
      test.setTimeout(2 * JOB_TIMEOUT + 60_000);
      await login(page);
      await showLibrary(page);
      await fileRow(libraryList(page, "data"), "join").dblclick();
      await showOtherFiles(page);
      await fileRow(libraryList(page, "join"), "run_table.csv").click();
      await page.getByRole("region", { name: "run_table.csv" }).getByRole("button", { name: "Add another table's columns…" }).click();
      const dialog = page.getByRole("dialog", { name: "Add another table's columns" });
      // the keys wait for the other table: only the columns both have can match rows
      await expect(dialog.getByRole("group", { name: "Match rows on" })).toHaveCount(0);
      /** Choose the other table in the picker, which keeps its height however long the form above it. */
      const choose = async (name: string) => {
        // named by its word and the setting it chooses ("Choose… Other table"), apart from the output folder's
        await dialog.getByRole("button", { name: /^(Choose|Change)… Other table$/ }).click();
        const picker = dialog.getByRole("group", { name: "Other table" });
        const row = fileRow(picker.getByRole("listbox"), name);
        await expect(row).toBeVisible();
        expect((await picker.boundingBox())!.height).toBeGreaterThan(120);
        await row.click();
        await expect(dialog.getByText(name, { exact: true })).toBeVisible();
      };
      const keys = dialog.getByRole("group", { name: "Match rows on" });
      // the table itself shares all 18 columns: a long list of keys, the picker still usable below it
      await choose("run_table.csv");
      await expect(keys.getByRole("switch")).toHaveCount(18);
      await choose("manual_counts.csv");
      await expect(keys.getByRole("switch")).toHaveCount(2);
      await expect(keys.getByRole("switch", { name: "stack" })).toBeChecked();
      await expect(keys.getByRole("switch", { name: "condition" })).not.toBeChecked();
      const body = await runAndWait(page, dialog);
      expect(body).toMatchObject({ kind: "join", input_file: path.join(dataRoot(), "join", "run_table.csv"), params: { other: path.join(dataRoot(), "join", "manual_counts.csv"), keys: ["stack"] } });

      // six of the eight stacks have a manual count; the joined table holds both methods
      const agreement = await analyseTable(page, "The two tables, joined", "Agree with another measure…", "Agree with another measure");
      await expect(tabPanel(page).getByText(/^6 rows · 20 columns$/)).toBeVisible();
      await agreement.getByRole("combobox", { name: "First method" }).selectOption("auto_count");
      await agreement.getByRole("combobox", { name: "Second method" }).selectOption("manual_count");
      const second = await runAndWait(page, agreement);
      expect(second).toMatchObject({ kind: "agreement", input_file: expect.stringMatching(/\/joined\.csv$/) });
      const numbers = tabPanel(page).getByRole("table", { name: "Agreement, with 95% confidence intervals" });
      const all = numbers.getByRole("row").filter({ hasText: "All samples" });
      await expect(all.getByRole("cell").first()).toHaveText("6");
      await expect(all).toContainText(/\(.+ to .+\)/);
    });

    test("draws a lollipop of every pair from pairwise.csv, its labels the measures, and refuses one without labels", async ({ page }) => {
      test.setTimeout(2 * JOB_TIMEOUT + 60_000);
      const stats = await runJob({ kind: "stats", label: `E2E pairs ${Date.now()}`, input_file: path.join(dataRoot(), "tables", "samples.csv"), params: { analyses: ["pairs"] } });
      expect(stats.status).toBe("succeeded");
      await login(page, `/results?path=${encodeURIComponent(stats.output_dir)}`);
      // a run's table is named by what it holds, from the catalog: pairwise.csv is "Every pair of conditions"
      const dialog = await analyseTable(page, "Every pair of conditions", "Make a figure…", "Make a figure");
      // the heatmap is previewed live while it is set up, as the command will draw it
      await dialog.getByRole("radio", { name: /Heatmap/ }).click();
      await expect(dialog.getByRole("img", { name: /^Heatmap of / })).toBeVisible();
      await dialog.getByRole("radio", { name: /Lollipop/ }).click();
      await expect(dialog.getByRole("img", { name: /^Heatmap of / })).toHaveCount(0);
      const labels = dialog.getByRole("combobox", { name: "Labels" });
      await expect(labels).toHaveValue("metric");
      const run = dialog.getByRole("button", { name: "Run" });
      await labels.selectOption("");
      await expect(dialog.getByText("Choose labels: this table has no column “label”.")).toBeVisible();
      await expect(run).toBeDisabled();
      await labels.selectOption("metric");
      await expect(run).toBeEnabled();
      const body = await runAndWait(page, dialog);
      expect(body).toMatchObject({ kind: "figure", params: { label: "metric" } });
    });
  });
}
