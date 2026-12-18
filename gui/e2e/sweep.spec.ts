// A setting sweep: a finished domains run repeated at other values of one setting from
// its Record tab, and the Sweep tab that reads the runs back as one chart and table; and a sweep of
// many conditions, whose verdict reads the test across all of them.

import path from "node:path";
import type { Page } from "@playwright/test";
import { apiClient, dataRoot, expect, login, runExperimentJob, runJob, test } from "./fixtures";

const LABEL = `E2E sweep ${Date.now()}`;

const tab = (page: Page, name: string) => page.getByRole("tablist", { name: "Result views" }).getByRole("tab", { name, exact: true });
const tabPanel = (page: Page) => page.getByRole("region", { name: "Run" }).getByRole("tabpanel");

test("a run repeated at two other values shows each measure against the setting", async ({ page }) => {
  test.setTimeout(420_000);
  const jobId = await runExperimentJob(LABEL, 150_000);
  await login(page, `/results?job=${jobId}&tab=record`);
  // no sweep yet: no Sweep tab
  await expect(tab(page, "Record")).toHaveAttribute("aria-selected", "true");
  await expect(tab(page, "Sweep")).toHaveCount(0);

  await tabPanel(page).getByRole("button", { name: "Repeat at other values…" }).click();
  // the dialog names the run it repeats: the one on screen
  const dialog = page.getByRole("dialog", { name: `Repeat “${LABEL}” at other values` });
  await expect(dialog.getByRole("combobox", { name: "Setting" })).toHaveValue("enrich");
  await dialog.getByRole("textbox", { name: "Values" }).fill("1.3, 1.5, 2");
  await expect(dialog).toContainText("This run uses 1.5 ×; this starts 2 linked runs, at 1.3 and 2 ×.");
  await dialog.getByRole("button", { name: "Start 2 runs" }).click();
  await expect(dialog).toBeHidden();

  // the Sweep tab opens, and fills in as the repeats finish
  await expect(tab(page, "Sweep")).toHaveAttribute("aria-selected", "true");
  const panel = tabPanel(page);
  await expect(panel.getByRole("heading", { name: "3 values of “Brighter than surroundings by”" })).toBeVisible();
  const runs = panel.getByRole("list", { name: "The runs of this sweep" });
  await expect(runs.getByRole("listitem")).toHaveText(["1.3 ×", "1.5 × original", "2 ×"]);
  await expect(panel.getByText(/runs? ha(ve|s) finished/)).toBeHidden({ timeout: 300_000 });
  const share = panel.getByRole("region", { name: "Share of material volume" });
  await expect(share.getByRole("img", { name: /against “Brighter than surroundings by” for Control, Treated/ })).toBeVisible();
  await expect(share.getByText(/^The conclusion \(|^There is no conclusion|^No pair of conditions differs clearly/)).toBeVisible();
  // Regression (corr L8, L9.1): a value with no clear pair states its Kruskal–Wallis q, or has none to state (two conditions)
  const noPair = share.getByText(/^No pair of conditions differs clearly/);
  if (await noPair.count()) await expect(noPair).toHaveText(/^No pair of conditions differs clearly at this run's own value \((the two conditions|the highest mean against the lowest|.+ against .+), q [=<] [^;)]+(; Kruskal–Wallis q [=<] [^;)]+)?\)/);
  await expect(panel.getByText(/Settings tried after seeing the data are not independent tests/)).toBeVisible();
  await expect(share.getByRole("table").getByRole("row")).toHaveCount(4);
  // as wide as its numbers, never spread over the panel (r13 walk-3 N7)
  const [tableBox, shareBox] = [await share.getByRole("table").boundingBox(), await share.boundingBox()];
  expect(tableBox!.width).toBeLessThan(shareBox!.width * 0.75);

  // a repeat opens from the list, and has the Sweep tab too
  await runs.getByRole("link", { name: "2 ×" }).click();
  await expect(page.getByRole("region", { name: "Run" }).locator("header").getByRole("heading", { level: 1 })).toHaveText(`${LABEL} · Brighter than surroundings by 2`);
  await tab(page, "Sweep").click();
  await expect(tabPanel(page).getByRole("list", { name: "The runs of this sweep" }).getByText("2 ×", { exact: true })).toBeVisible();

  // Regression (r13 walk-3 R13-7): the repeat's record says in words what it changed, and names the run it repeats
  await tab(page, "Record").click();
  const about = tabPanel(page).locator("dl").first();
  await expect(about).toContainText(/Repeated at\s*Brighter than surroundings by 2/);
  await expect(about).toContainText(`Repeat of${LABEL}`);
  await expect(tabPanel(page)).not.toContainText("(sweep)");

  // Regression (r13 walk-3 L9): the Runs list keeps each repeat's value, its title fitted by the width its row draws
  await page.getByRole("banner").getByRole("button", { name: /^Runs/ }).click();
  for (const value of ["1.3", "2"]) {
    const row = page.getByRole("button", { name: `Open results: ${LABEL} · Brighter than surroundings by ${value}` }).first();
    await expect(row).toHaveText(new RegExp(`by ${value.replace(".", "\\.")}$`));
    expect(await row.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
  }
});

// Regression (design review v0.11): the dialog was drawn by the footer's button, which goes with the run index when the
// window is narrow (1100 px, 200 % zoom): the Record's own button then opened nothing
test("the Record's Repeat button opens its dialog when the run index has folded away", async ({ page }) => {
  test.setTimeout(240_000);
  const jobId = await runExperimentJob(`${LABEL} narrow`, 150_000);
  await page.setViewportSize({ width: 1100, height: 750 });
  await login(page, `/results?job=${jobId}&tab=record`);
  await tabPanel(page).getByRole("button", { name: "Repeat at other values…" }).click();
  await expect(page.getByRole("dialog", { name: `Repeat “${LABEL} narrow” at other values` })).toBeVisible();
});

test("a sweep of many conditions reads each value's test across all of them", async ({ page }) => {
  // Regression (corr L8, L9.1): with no clear pair among many conditions, the verdict states the run's own
  // Kruskal–Wallis q (or that the conditions differ overall), never only the pair's
  test.setTimeout(420_000);
  const run = await runJob({ kind: "quant2d", label: `E2E many sweep ${Date.now()}`, input_dir: path.join(dataRoot(), "many"), params: { no_overlays: true, workers: "1" } }, 150_000);
  expect(run.status).toBe("succeeded");
  const api = await apiClient();
  try {
    // a value that moves the fixture's masks: 0.7 leaves them as they were once background subtraction is off by default, and
    // a measure the setting cannot change is said once, with no verdict to read
    const res = await api.post(`/api/jobs/${run.id}/sweep`, { data: { setting: "threshold_scale", values: [2] } });
    expect(res.status(), await res.text()).toBe(201);
    const [repeat] = (await res.json()) as { id: string }[];
    await expect.poll(async () => ((await (await api.get(`/api/jobs/${repeat!.id}`)).json()) as { status: string }).status, { timeout: 150_000 }).toBe("succeeded");
  } finally {
    await api.dispose();
  }
  await login(page, `/results?job=${run.id}&tab=sweep`);
  const panel = tabPanel(page);
  await expect(panel.getByRole("heading", { name: /^2 values of / })).toBeVisible({ timeout: 60_000 });
  await expect(panel.getByText(/runs? ha(ve|s) finished/)).toBeHidden({ timeout: 60_000 });
  const verdicts = panel.getByText(/^(The conclusion \(|There is no conclusion|No pair of conditions differs clearly)/);
  await expect(verdicts.first()).toBeVisible();
  await expect(panel.getByText(/Kruskal–Wallis q|the conditions differ overall/).first()).toBeVisible();
});
