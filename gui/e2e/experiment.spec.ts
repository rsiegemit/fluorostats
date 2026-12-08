// Experiment: carry tuned settings from Analyze, fill conditions from a folder, run, and follow the job.

import path from "node:path";
import type { Page } from "@playwright/test";
import { dataRoot, expect, login, openStack, test } from "./fixtures";

const JOB_TIMEOUT = 120_000;
const jobsButton = (page: Page) => page.getByRole("banner").getByRole("button", { name: /^Jobs/ });
const condition = (page: Page, name: string) => page.getByRole("region", { name: `Condition ${name}` });

test("Run on experiment from Analyze fills two conditions from a folder, runs them and finishes", async ({ page }) => {
  test.setTimeout(JOB_TIMEOUT + 60_000);
  // No "experiment" in the label: palette.spec searches for that word among recent runs.
  const label = `E2E run ${Date.now()}`;
  await login(page);

  // Tune on one stack of the experiment, then take the settings to Experiment.
  await openStack(page, ["experiment", "Control"], "c1.tif");
  await page.getByRole("complementary", { name: "Inspector" }).getByRole("button", { name: "Run on experiment" }).click();
  await expect(page).toHaveURL(/\/experiment$/);
  await expect(page.getByText("Using the settings you tuned on c1.tif.")).toBeVisible();
  const analysis = page.getByRole("complementary", { name: "Analysis and run" }).getByRole("radio", { name: /Find rounded structures/ });
  await expect(analysis).toHaveAttribute("aria-checked", "true");

  // Fill from the experiment folder: one condition per sub-folder.
  await page.getByRole("button", { name: "Fill from a folder" }).click();
  const picker = page.getByRole("group", { name: "Folder with one sub-folder per condition" });
  await expect(picker.getByRole("listbox", { name: "Folders in experiment" })).toBeVisible();
  await picker.getByRole("button", { name: "Fill from “experiment”" }).click();

  for (const [name, files] of [
    ["Control", ["c1.tif", "c2.tif"]],
    ["Treated", ["t1.tif", "t2.tif"]],
  ] as const) {
    const block = condition(page, name);
    await expect(block.getByRole("textbox", { name: "Condition name" })).toHaveValue(name);
    await expect(block).toContainText("2 samples, blank: blank.tif");
    const rows = block.getByRole("table").getByRole("row");
    await expect(rows).toHaveCount(3); // header + 2 stacks
    for (const file of files) await expect(block.getByRole("table")).toContainText(file);
    await expect(block.getByRole("table")).not.toContainText("blank.tif");
  }
  await expect(page.getByRole("region", { name: /^Condition / })).toHaveCount(2);

  const side = page.getByRole("complementary", { name: "Analysis and run" });
  await expect(side.getByText("4 samples in 2 conditions, 2 blanks")).toBeVisible();
  await expect(side.getByText("Ready to run")).toBeVisible({ timeout: 15_000 });

  // Name the run so it can be told apart in the job list, then run it.
  await page.getByRole("textbox", { name: "Experiment title" }).fill(label);
  const run = side.getByRole("button", { name: "Run on 4 stacks" });
  await expect(run).toBeEnabled();
  await run.click();
  await expect(page).toHaveURL(/\/results\?job=[^&]+/);
  const jobId = new URL(page.url()).searchParams.get("job")!;
  expect(jobId).toBeTruthy();

  const header = page.getByRole("region", { name: "Run" }).locator("header");
  await expect(header.getByRole("heading", { level: 1 })).toHaveText(label);
  await expect(header.getByText("Finished", { exact: true })).toBeVisible({ timeout: JOB_TIMEOUT });
  await expect(page.getByRole("tablist", { name: "Result views" })).toBeVisible();
});

test("the Jobs control shows progress while a run is going, and lists it as finished afterwards", async ({ page }) => {
  test.setTimeout(JOB_TIMEOUT + 60_000);
  const label = `E2E jobs ${Date.now()}`;
  // Start from the experiment folder through the library's "Use as experiment" link (?folder=).
  await login(page, `/experiment?folder=${encodeURIComponent(path.join(dataRoot(), "experiment"))}`);
  const side = page.getByRole("complementary", { name: "Analysis and run" });
  await expect(side.getByText("4 samples in 2 conditions, 2 blanks")).toBeVisible();
  await page.getByRole("textbox", { name: "Experiment title" }).fill(label);
  await expect(side.getByText("Ready to run")).toBeVisible({ timeout: 15_000 });
  await side.getByRole("button", { name: "Run on 4 stacks" }).click();
  await expect(page).toHaveURL(/\/results\?job=/);

  // While it is queued or running the button names the work and shows a progress line.
  await expect(jobsButton(page)).toHaveAccessibleName(/^Jobs: .+/, { timeout: 15_000 });
  await jobsButton(page).click();
  const popover = page.getByRole("dialog", { name: "Jobs" });
  const row = popover.getByRole("listitem").filter({ hasText: label });
  await expect(row).toBeVisible();

  // When it ends, the row says Finished and offers the results.
  await expect(row.getByText("Finished", { exact: true })).toBeVisible({ timeout: JOB_TIMEOUT });
  await expect(row.getByRole("button", { name: "Open results" })).toBeVisible();
  await expect(row).toContainText("Find rounded structures");
  await page.keyboard.press("Escape");
  await expect(popover).toHaveCount(0);
});
