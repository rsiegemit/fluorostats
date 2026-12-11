// The method commands run as jobs: agreement between two methods and a trend across
// ordered groups on a table, a segmentation scored against its ground truth, and the
// process count of an analysis run.

import path from "node:path";
import type { Locator, Page } from "@playwright/test";
import { dataRoot, expect, fileRow, libraryList, login, openStack, showLibrary, showOtherFiles, test } from "./fixtures";

const JOB_TIMEOUT = 120_000;
const runHeader = (page: Page) => page.getByRole("region", { name: "Run" }).locator("header");
const summary = (page: Page) => page.getByRole("tabpanel", { name: "summary" });

/** Pick tables/counts.csv in the library and choose what to run on it; resolves to the command's dialog. */
async function openCountsCommand(page: Page, action: string, title: string) {
  await login(page);
  await showLibrary(page);
  await fileRow(libraryList(page, "data"), "tables").dblclick();
  await showOtherFiles(page);
  await fileRow(libraryList(page, "tables"), "counts.csv").click();
  await page.getByRole("dialog", { name: "counts.csv" }).getByRole("button", { name: action }).click();
  const dialog = page.getByRole("dialog", { name: title });
  await expect(dialog).toBeVisible();
  return dialog;
}

/** Run the dialog's command; resolves to the job request once its results open, finished. */
async function runAndWait(page: Page, dialog: Locator) {
  const submitted = page.waitForRequest((r) => r.url().endsWith("/api/jobs") && r.method() === "POST");
  await dialog.getByRole("button", { name: "Run" }).click();
  await expect(page).toHaveURL(/\/results\?job=[^&]+/);
  // a finished run says so by no status at all; the header carries it for tests
  await expect(runHeader(page)).toHaveAttribute("data-status", "succeeded", { timeout: JOB_TIMEOUT });
  return (await submitted).postDataJSON() as { kind: string; params: Record<string, unknown>; input_file: string };
}

test("Agreement of two methods draws the Bland-Altman plot and lists bias, limits, CCC and ICC with their intervals", async ({ page }) => {
  test.setTimeout(JOB_TIMEOUT + 60_000);
  const dialog = await openCountsCommand(page, "Agree with another measure…", "Agree with another measure");
  await dialog.getByRole("combobox", { name: "First method" }).selectOption("auto_count");
  await dialog.getByRole("combobox", { name: "Second method" }).selectOption("manual_count");
  await dialog.getByRole("combobox", { name: "Also within each" }).selectOption("day");
  await expect(dialog.getByRole("textbox", { name: "Output folder" })).toHaveValue("");
  const body = await runAndWait(page, dialog);
  expect(body).toMatchObject({ kind: "agreement", params: { method_a: "auto_count", method_b: "manual_count", by: "day" } });

  await expect(summary(page).getByRole("heading", { name: "Agree with another measure" })).toBeVisible();
  const plot = summary(page).getByRole("figure").filter({ hasText: "Bland-Altman plot" });
  await expect(plot.locator("svg[role='img']")).toHaveAttribute("aria-label", /Difference \(1st − 2nd\) against Mean of the two methods/);
  // the answer first, in words: a bias is called clear only when its interval leaves out 0
  await expect(summary(page).getByText(/^(No clear bias between auto count and manual count|Auto count reads (higher|lower) than Manual count)/)).toBeVisible();
  await expect(plot.getByText(/^bias /)).toBeVisible();
  const numbers = summary(page).getByRole("table", { name: "Agreement, with 95% confidence intervals" });
  for (const subset of ["All samples", "d1", "d3", "d7"]) await expect(numbers.getByRole("rowheader", { name: subset })).toBeVisible();
  // every sample: n 15; each estimate with its interval, e.g. "0.97 (0.92 to 0.99)"
  await expect(numbers.getByRole("row").filter({ hasText: "All samples" })).toContainText(/15.*\(.+ to .+\)/);
  await expect(summary(page).getByRole("figure").filter({ hasText: "Concordance (Lin's CCC)" })).toBeVisible();
  await expect(summary(page).getByRole("figure").filter({ hasText: "Intraclass correlation" })).toBeVisible();
});

test("Compare groups tests a trend in the groups' order, and charts the means against it", async ({ page }) => {
  test.setTimeout(JOB_TIMEOUT + 60_000);
  const dialog = await openCountsCommand(page, "Compare groups…", "Compare groups");
  await dialog.getByRole("combobox", { name: "Groups come from" }).selectOption("day");
  await dialog.getByRole("switch", { name: /Trend across ordered groups/ }).check();
  // the order starts at the groups as they first appear in the table, and its rows move
  const order = dialog.getByRole("group", { name: "Groups, in order" });
  await expect(order.getByRole("listitem")).toHaveText(["d1", "d3", "d7"]);
  await order.getByRole("button", { name: "Move d3 later" }).click();
  await expect(order.getByRole("listitem")).toHaveText(["d1", "d7", "d3"]);
  await order.getByRole("button", { name: "Move d3 earlier" }).click();
  await expect(order.getByRole("listitem")).toHaveText(["d1", "d3", "d7"]);
  await dialog.getByRole("switch", { name: /^auto count$/i }).check();
  const body = await runAndWait(page, dialog);
  expect(body.params).toMatchObject({ group: "day", analyses: ["pairs", "trend"], order: "d1, d3, d7", metrics: ["auto_count"] });

  const trend = summary(page).getByRole("region", { name: "Trend across the ordered groups" });
  await expect(trend.getByRole("heading", { name: "Trend across the ordered groups" })).toBeVisible();
  await expect(trend.getByText(/^(Auto count (rises|falls) along the order: a clear trend|No clear trend in auto count along the order) \(/)).toBeVisible();
  const chart = trend.getByRole("figure").filter({ hasText: "means in order" });
  await expect(chart.locator("svg[role='img']")).toHaveAttribute("aria-label", /1\. d1: .*2\. d3: .*3\. d7: .*Spearman ρ 0\.\d+, p .*Jonckheere-Terpstra J \d+/);
});

test("Score against a ground truth runs on the open label image and charts its scores", async ({ page }) => {
  test.setTimeout(JOB_TIMEOUT + 60_000);
  await login(page);
  await openStack(page, ["labels"], "pred.tif");
  await page.getByRole("toolbar", { name: "View" }).getByRole("button", { name: "More view actions" }).click();
  await page.getByRole("menu", { name: "More view actions" }).getByRole("menuitem", { name: "Score against a ground truth…" }).click();
  const dialog = page.getByRole("dialog", { name: "Score a segmentation" });
  await expect(dialog.getByText("None chosen")).toBeVisible();
  await dialog.getByRole("button", { name: "Choose…" }).click();
  const picker = dialog.getByRole("group", { name: "Ground truth" });
  await fileRow(picker.getByRole("listbox"), "truth.tif").click();
  await expect(dialog.getByText("truth.tif", { exact: true })).toBeVisible();
  const body = await runAndWait(page, dialog);
  expect(body).toMatchObject({ kind: "validate", input_file: path.join(dataRoot(), "labels", "pred.tif"), params: { truth: path.join(dataRoot(), "labels", "truth.tif"), iou: 0.5 } });

  const scores = summary(page).getByRole("figure").filter({ hasText: "Segmentation scores" });
  // one of two true objects found, none extra: precision 1, recall 0.5
  await expect(scores.locator("svg[role='img']")).toHaveAttribute("aria-label", /Precision: 1; Recall: 0\.500;/);
  await expect(scores).toContainText("found 1 of 2 true objects, with 0 extra");
  await expect(summary(page).getByRole("figure").filter({ hasText: "Average precision by overlap" })).toBeVisible();
});

test("an analysis run takes its process count from More settings", async ({ page }) => {
  await login(page, `/experiment?folder=${encodeURIComponent(path.join(dataRoot(), "experiment"))}`);
  await page.getByRole("button", { name: /more settings/ }).click();
  await expect(page.getByRole("textbox", { name: "Stacks at once" })).toHaveValue("auto");
});

test("2D coverage is greyed for a folder of z-stacks, warns when it was the one last chosen, and a run refuses a process count the command would refuse", async ({ page }) => {
  // 2D coverage chosen last on this computer: Experiment opens on it, before the folder says its stacks are z-stacks
  await login(page);
  await page.evaluate(() => window.localStorage.setItem("fluorostats.lastAnalysis", "quant2d"));
  await page.goto(`/experiment?folder=${encodeURIComponent(path.join(dataRoot(), "experiment"))}`);
  await expect(page.getByRole("heading", { level: 2, name: "2D coverage" })).toBeVisible();
  // the folder filled the experiment: 2D coverage takes no blanks, so each condition's blank.tif is a sample, and the
  // two are byte-identical copies: whether they are blanks is asked first, before which copy to keep
  const run = page.getByRole("button", { name: "Run the experiment" });
  await expect(run).toBeDisabled();
  await page.getByRole("button", { name: "Use them as blanks (left out of the samples)" }).click();
  // left out as blanks, they are no copies to ask about; the notes the question folded show again
  await expect(page.getByText("A stack is in both Control and Treated, as byte-identical copies: keep it in one condition.")).toHaveCount(0);
  await expect(page.getByText(/\w+\.tif is a z-stack of \d+ slices, and 2D coverage reads single-slice images: choose 3D network and coverage for z-stacks\.$/)).toBeVisible();
  await expect(run).toBeEnabled();

  await page.getByRole("button", { name: /more settings/ }).click();
  await page.getByRole("textbox", { name: "Stacks at once" }).fill("0");
  const problem = "Stacks at once: type auto, or a whole number of 1 or more.";
  await expect(page.getByRole("alert").filter({ hasText: problem })).toBeVisible();
  await expect(page.locator("#run-blocked")).toHaveText(problem);
  await expect(run).toBeDisabled();
  await page.getByRole("textbox", { name: "Stacks at once" }).fill("2");
  await expect(run).toBeEnabled();

  // once another analysis is chosen, the menu greys 2D coverage for these z-stacks, saying why
  await page.getByRole("button", { name: /^Analysis: / }).click();
  await page.getByRole("menuitemradio", { name: "3D network and coverage" }).click();
  await page.getByRole("button", { name: /^Analysis: / }).click();
  await expect(page.getByRole("menuitemradio", { name: "2D coverage (needs 2D images)" })).toBeDisabled();
});
