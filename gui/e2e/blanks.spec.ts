// Files whose names look like blanks are never taken for blanks or samples from the name:
// Run asks first. A folder of a "Control" condition ("Control 1", "Control 2") and a
// blank beside the Treated samples: for an analysis without blanks only the blank is asked
// about (a Control group's stacks are samples); kept as a sample, the run measures it and
// says so; used as a blank, the run leaves it out and says so. Filling an experiment for an
// analysis that takes blanks keeps the numbered Control stacks as samples and asks there.

import path from "node:path";
import { dataRoot, expect, login, test } from "./fixtures";
import type { Page } from "@playwright/test";

const JOB_TIMEOUT = 120_000;
const side = (page: Page) => page.getByRole("complementary", { name: "Analysis and run" });
const named = () => path.join(dataRoot(), "named");

/** Open the folder in Experiment with 3D network and coverage, name the run and press Run. The
    folder fills the experiment (Treated's blank.tif becomes its condition's blank), and the
    folder analysis runs on those conditions. */
async function pressRun(page: Page, label: string) {
  await login(page, `/experiment?folder=${encodeURIComponent(named())}`);
  await page.getByRole("button", { name: /^Analysis: / }).click();
  await page.getByRole("menuitemradio", { name: "3D network and coverage" }).click();
  // an analysis without blanks fills again: Treated's blank.tif is one of its stacks, for Run to ask about
  await expect(page.getByRole("region", { name: /^Condition Treated/ }).getByRole("button", { name: /^blank(, extra field)?$/ })).toBeVisible();
  await side(page).getByRole("textbox", { name: "Run name" }).fill(label);
  const run = side(page).getByRole("button", { name: "Run the experiment" });
  await expect(run).toBeEnabled({ timeout: 15_000 });
  await run.click();
}

/** The run finishes and Results opens on it, on its Record (the Methods paragraph). */
async function finishOnRecord(page: Page) {
  await expect(page).toHaveURL(/\/experiment\?job=[^&]+/);
  const jobId = new URL(page.url()).searchParams.get("job")!;
  await expect(page).toHaveURL(new RegExp(`/results\\?job=${jobId}`), { timeout: JOB_TIMEOUT });
  await page.getByRole("tablist", { name: "Result views" }).getByRole("tab", { name: /^Record/ }).click();
  return page.getByRole("region", { name: "Run" });
}

// run names never say "blanks": the palette spec searches that word and must find the action, not a run
test.describe("a folder run whose files look like blanks", () => {
  test.setTimeout(JOB_TIMEOUT + 60_000);

  test("asks first, keeping them as samples is offered first, and the run measures them and says so", async ({ page }) => {
    await pressRun(page, `E2E kept ${Date.now()}`);
    await expect(page).toHaveURL(/\/experiment\?folder=/); // nothing runs before the answer
    await expect(side(page).getByText("One question before the run:")).toBeVisible();
    await expect(side(page).getByText("1 file looks like a blank (blank.tif).")).toBeVisible();
    await expect(side(page).getByText("Blanks or samples? Nothing is assumed from a name.")).toBeVisible();
    // 3D network and coverage takes no blanks: the Control group's stacks are samples, never asked about
    await expect(side(page).getByRole("list", { name: "Files that look like blanks" }).getByRole("listitem")).toHaveText(["Treated/blank.tif"]);
    await expect(side(page).getByRole("list", { name: "Samples per condition" }).getByRole("listitem")).toHaveText([
      "Treated: 3 samples if kept, 2 samples if used as blanks",
    ]);
    const keep = side(page).getByRole("button", { name: /^Keep (it|them) as (a )?samples?$/ });
    await expect(keep).toBeFocused();
    await page.keyboard.press("Enter");

    const run = await finishOnRecord(page);
    const notice = run.getByRole("note").filter({ hasText: "measured as a sample" });
    await expect(notice).toContainText("1 file named like a blank, measured as a sample");
    await notice.getByRole("button", { name: "Show" }).click();
    await expect(notice.getByRole("listitem")).toHaveText(["Treated/blank.tifmeasured as a sample"]);
    await expect(run.getByRole("tabpanel").getByText(/^Three-dimensional structure was quantified with fluorostats /)).toContainText(
      "One file named like a blank (blank.tif) was measured as a sample, not as a blank.",
    );
  });

  test("used as blanks, the run leaves them out of the samples and says so, above every view and in Methods", async ({ page }) => {
    await pressRun(page, `E2E left out ${Date.now()}`);
    await side(page).getByRole("button", { name: /^Use (it|them) as (a )?blanks? \(left out of the samples\)$/ }).click();

    const run = await finishOnRecord(page);
    const notice = run.getByRole("note").filter({ hasText: "left out as a blank" });
    await expect(notice).toContainText("1 file left out as a blank");
    await notice.getByRole("button", { name: "Show" }).click();
    await expect(notice.getByRole("list", { name: "Files left out as blanks" }).getByRole("listitem")).toHaveText(["Treated/blank.tifchosen as a blank"]);
    await expect(run.getByRole("tabpanel").getByText(/^Three-dimensional structure was quantified with fluorostats /)).toContainText(
      "on 4 z-stacks",
    );
    await expect(run.getByRole("tabpanel")).toContainText("One file (blank.tif) was chosen as a blank (no-dye control) and left out of the samples.");
  });
});

test("filling an experiment keeps the numbered Control stacks as samples, and Run asks about them", async ({ page }) => {
  await login(page, `/experiment?folder=${encodeURIComponent(named())}`);
  const control = page.getByRole("region", { name: /^Condition Control/ });
  for (const name of ["Control 1", "Control 2"]) await expect(control.getByRole("button", { name: new RegExp(`^${name}(, extra field)?$`) })).toBeVisible();
  await expect(control).toContainText("No blank");
  await side(page).getByRole("textbox", { name: "Run name" }).fill(`E2E fill ${Date.now()}`);
  const run = side(page).getByRole("button", { name: "Run the experiment" });
  await expect(run).toBeEnabled({ timeout: 15_000 });
  await run.click();
  await expect(side(page).getByText("2 files look like blanks (Control 1.tif, Control 2.tif).")).toBeVisible();
  await expect(side(page).getByText("Blanks or samples? Nothing is assumed from a name.")).toBeVisible();
  await expect(side(page).getByRole("button", { name: "Keep them as samples" })).toBeFocused();
  await expect(page).toHaveURL(/\/experiment\?folder=/); // nothing runs before the answer
  // used as blanks, they become the Control condition's blanks; that leaves Control with no samples, so the run
  // the answer would go on to waits on the check instead of starting (M4)
  await side(page).getByRole("button", { name: "Use them as blanks (subtracted as their condition's background)" }).click();
  await expect(control).toContainText("The control, no stacks yet");
  await expect(side(page).getByText("One question before the run:")).toHaveCount(0);
  await expect(page).toHaveURL(/\/experiment\?folder=/);
});
