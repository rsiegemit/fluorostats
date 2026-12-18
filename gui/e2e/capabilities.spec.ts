// The table and stack commands run as jobs (statistics, a figure, a panel export),
// a condition's colour, and the live 2D coverage preview.

import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import type { Page } from "@playwright/test";
import { dataRoot, expect, fileRow, libraryList, login, openStack, showLibrary, showOtherFiles, test, waitForApi } from "./fixtures";

const JOB_TIMEOUT = 120_000;
/** The condition colours' one palette (src/fluorostats/condition_colors.json): the board's and every figure's. */
const PALETTE = JSON.parse(readFileSync(path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..", "src", "fluorostats", "condition_colors.json"), "utf8")) as { series: string[] };
const runHeader = (page: Page) => page.getByRole("region", { name: "Run" }).locator("header");
const summary = (page: Page) => page.getByRole("tabpanel", { name: "summary" });

/** Pick tables/samples.csv in the library and choose what to run on it; resolves to the command's dialog. */
async function openTableCommand(page: Page, action: string, title: string) {
  await login(page);
  await showLibrary(page);
  await fileRow(libraryList(page, "data"), "tables").dblclick();
  await showOtherFiles(page);
  await fileRow(libraryList(page, "tables"), "samples.csv").click();
  await page.getByRole("region", { name: "samples.csv" }).getByRole("button", { name: action }).click();
  const dialog = page.getByRole("dialog", { name: title });
  await expect(dialog).toBeVisible();
  return dialog;
}

/** Run the dialog's command and wait for its results to open, finished. */
async function runAndWait(page: Page, dialog: ReturnType<Page["getByRole"]>) {
  await dialog.getByRole("button", { name: "Run" }).click();
  await expect(page).toHaveURL(/\/results\?job=[^&]+/);
  // a finished run says so by no status at all; the header carries it for tests
  await expect(runHeader(page)).toHaveAttribute("data-status", "succeeded", { timeout: JOB_TIMEOUT });
}

test("Compare groups on a table picked in the library runs the statistics and shows the tests in words", async ({ page }) => {
  test.setTimeout(JOB_TIMEOUT + 60_000);
  const dialog = await openTableCommand(page, "Compare conditions…", "Compare conditions");
  // The group column is preset to the table's "group"; tick one measure and add Welch's test.
  await expect(dialog.getByRole("combobox", { name: "Groups come from" })).toHaveValue("group");
  await dialog.getByRole("switch", { name: "Area fraction" }).check();
  await dialog.getByRole("switch", { name: "Welch t-test (parametric)" }).check();
  const submitted = page.waitForRequest((r) => r.url().endsWith("/api/jobs") && r.method() === "POST");
  await runAndWait(page, dialog);
  const body = (await submitted).postDataJSON() as { kind: string; params: Record<string, unknown> };
  expect(body.kind).toBe("stats");
  expect(body.params).toEqual({ group: "group", metrics: ["area_fraction"], analyses: ["pairs", "welch"] }); // bootstrap settings only with bootstrap

  await expect(runHeader(page).getByRole("heading", { level: 1 })).toHaveText("Compare conditions: Area fraction");
  await expect(summary(page).getByRole("heading", { name: "Every pair of conditions" })).toBeVisible();
  await expect(summary(page).getByRole("heading", { name: "Welch t-test (parametric)" })).toBeVisible();
  // Treated always covers more than Control, read treated against control: Cliff's δ is +1.
  const pairs = summary(page).getByRole("region", { name: "Every pair of conditions" });
  await expect(pairs.getByRole("row").filter({ hasText: "Area fraction" })).toContainText(/\+1(?!\d)/);
  // Welch's test answers with the difference of the means and its interval, not δ
  const welch = summary(page).getByRole("region", { name: "Welch t-test (parametric)" });
  await expect(welch).toContainText(/Area fraction: means differ by Treated − Control [\d.]+ percentage points \(95% CI /);
  await expect(welch.getByRole("img", { name: /^Area fraction: difference of the means\. Treated − Control: q = / })).toBeVisible();
});

test("Make a figure draws a box plot from the table and offers it as PNG, SVG and PDF", async ({ page }) => {
  test.setTimeout(JOB_TIMEOUT + 60_000);
  const dialog = await openTableCommand(page, "Make a figure…", "Make a figure");
  await dialog.getByRole("radio", { name: "Box", exact: true }).click();
  await dialog.getByRole("switch", { name: "Area fraction" }).check();
  await runAndWait(page, dialog);
  const figure = summary(page).getByRole("figure").filter({ hasText: "Area fraction, box plot" });
  await expect(figure.getByRole("img", { name: "Area fraction, box plot" })).toBeVisible();
  for (const format of ["PNG", "SVG", "PDF"]) await expect(figure.getByRole("link", { name: format })).toHaveAttribute("href", /download=true/);
});

test("Export panels from the viewer writes the grey projection of the open stack", async ({ page }) => {
  test.setTimeout(JOB_TIMEOUT + 60_000);
  await login(page);
  await openStack(page, ["B"], "b1.tif");
  await page.getByRole("toolbar", { name: "View" }).getByRole("button", { name: "More view actions" }).click();
  await page.getByRole("menu", { name: "More view actions" }).getByRole("menuitem", { name: "Export panels…" }).click();
  const dialog = page.getByRole("dialog", { name: "Export panels" });
  await dialog.getByRole("switch", { name: "Grey projection (MIP)" }).check();
  await expect(dialog.getByRole("radio", { name: "FluoroStats runs" })).toBeChecked();
  await runAndWait(page, dialog);
  await expect(summary(page).getByRole("img", { name: "mip" })).toBeVisible();
});

test("a condition's chosen colour is the group colour the run is given, the one it has on screen", async ({ page }) => {
  await login(page, `/experiment?folder=${encodeURIComponent(path.join(dataRoot(), "experiment"))}`);
  const control = page.getByRole("region", { name: "Condition Control" });
  await expect(control.getByRole("textbox", { name: "Name of Control" })).toHaveValue("Control");
  await control.getByRole("button", { name: "Colour of Control" }).click();
  const checked = page.waitForRequest((r) => {
    if (!r.url().endsWith("/api/manifests/validate")) return false;
    const groups = (r.postDataJSON() as { manifest: { groups: { name: string; color?: string }[] } }).manifest.groups;
    return groups.find((g) => g.name === "Control")?.color === PALETTE.series[2]; // reddish purple, as on screen (figures follow the screen)
  });
  await control.getByRole("radiogroup", { name: "Colour of Control" }).getByRole("radio", { name: "Reddish purple" }).click();
  await checked;
  await control.getByRole("button", { name: "Colour of Control" }).click();
  await expect(control.getByRole("radio", { name: "Reddish purple" })).toHaveAttribute("aria-checked", "true");
});

test("2D coverage previews a 2D image live: the area fraction and the outline of what it counts", async ({ page }) => {
  await login(page);
  await openStack(page, [], "image.png");
  const panel = page.getByRole("complementary", { name: "Inspector" });
  const preview = waitForApi(page, "/api/preview/quant2d");
  await panel.getByRole("combobox", { name: "Change analysis" }).selectOption("quant2d");
  const body = (await preview).request().postDataJSON() as { path: string; threshold: string };
  expect(body.path).toMatch(/image\.png$/);
  await expect(panel.getByText("Up to date", { exact: true })).toBeVisible({ timeout: 30_000 });
  const readout = panel.getByLabel("Live results");
  await expect(readout.getByText("Area fraction", { exact: true }).locator("xpath=..")).toHaveText(/^Area fraction\s*\d+(\.\d+)?\s*%$/);
  await expect(page.getByRole("toolbar", { name: "View" }).getByRole("switch", { name: "Outlines" })).toHaveAttribute("aria-checked", "true");
});
