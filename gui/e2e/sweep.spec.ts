// A setting sweep: a finished domains run repeated at other values of one setting from
// its Record tab, and the Sweep tab that reads the runs back as one chart and table.

import type { Page } from "@playwright/test";
import { expect, login, runExperimentJob, test } from "./fixtures";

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
  await expect(runs.getByRole("listitem")).toHaveText(["1.3 ×", "1.5 × (the original run)", "2 ×"]);
  await expect(panel.getByText(/runs? ha(ve|s) finished/)).toBeHidden({ timeout: 300_000 });
  const share = panel.getByRole("region", { name: "Share of material volume" });
  await expect(share.getByRole("img", { name: /against “Brighter than surroundings by” for Control, Treated/ })).toBeVisible();
  await expect(share.getByText(/^The conclusion \(|^There is no conclusion|^No pair of conditions differs clearly/)).toBeVisible();
  await expect(panel.getByText(/Settings tried after seeing the data are not independent tests/)).toBeVisible();
  await expect(share.getByRole("table").getByRole("row")).toHaveCount(4);

  // a repeat opens from the list, and has the Sweep tab too
  await runs.getByRole("link", { name: "2 ×" }).click();
  await expect(page.getByRole("region", { name: "Run" }).locator("header").getByRole("heading", { level: 1 })).toHaveText(`${LABEL} · Brighter than surroundings by 2`);
  await tab(page, "Sweep").click();
  await expect(tabPanel(page).getByRole("list", { name: "The runs of this sweep" }).getByText("2 ×", { exact: true })).toBeVisible();
});
