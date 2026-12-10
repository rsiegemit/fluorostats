// Files whose names look like blanks are never taken for blanks or samples from the name:
// Run asks first. A folder of a "Control" condition ("Control 1", "Control 2") and a
// blank beside the Treated samples: kept as samples, the run measures them and says so;
// used as blanks, the run leaves them out and says so. Filling an experiment from it
// keeps the numbered Control stacks as samples and asks there too.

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

test.describe("a folder run whose files look like blanks", () => {
  test.setTimeout(JOB_TIMEOUT + 60_000);

  test("asks first, keeping them as samples is offered first, and the run measures them and says so", async ({ page }) => {
    await pressRun(page, `E2E kept ${Date.now()}`);
    await expect(page).toHaveURL(/\/experiment\?folder=/); // nothing runs before the answer
    await expect(side(page).getByText("One question before the run:")).toBeVisible();
    await expect(side(page).getByText("2 files look like blanks (Control 1.tif, Control 2.tif).")).toBeVisible();
    await expect(side(page).getByText("Blanks or samples? Nothing is assumed from a name.")).toBeVisible();
    await expect(side(page).getByRole("list", { name: "Files that look like blanks" }).getByRole("listitem")).toHaveText([
      "Control/Control 1.tif",
      "Control/Control 2.tif",
    ]);
    await expect(side(page).getByRole("list", { name: "Samples per condition" }).getByRole("listitem")).toHaveText([
      "Control: 2 samples if kept, no samples if used as blanks",
    ]);
    const keep = side(page).getByRole("button", { name: "Keep them as samples" });
    await expect(keep).toBeFocused();
    await page.keyboard.press("Enter");

    const run = await finishOnRecord(page);
    const notice = run.getByRole("note").filter({ hasText: "measured as samples" });
    // Treated's blank.tif is its condition's blank in the experiment, never measured: two files, not three
    await expect(notice).toContainText("2 files named like blanks, measured as samples");
    await notice.getByRole("button", { name: "Show" }).click();
    await expect(notice.getByRole("listitem")).toHaveText(["Control/Control 1.tifmeasured as a sample", "Control/Control 2.tifmeasured as a sample"]);
    await expect(run.getByRole("tabpanel").getByText(/^Three-dimensional structure was quantified with fluorostats /)).toContainText(
      "Two files named like a blank (Control 1.tif and Control 2.tif) were measured as samples, not as blanks.",
    );
  });

  test("used as blanks, the run leaves them out of the samples and says so, above every view and in Methods", async ({ page }) => {
    // no "blanks" in the name: palette.spec searches for that word and expects a command first
    await pressRun(page, `E2E chosen out ${Date.now()}`);
    await side(page).getByRole("button", { name: "Use them as blanks (left out of the samples)" }).click();

    const run = await finishOnRecord(page);
    const notice = run.getByRole("note").filter({ hasText: "left out as blanks" });
    await expect(notice).toContainText("2 files left out as blanks");
    await notice.getByRole("button", { name: "Show" }).click();
    await expect(notice.getByRole("list", { name: "Files left out as blanks" }).getByRole("listitem")).toHaveText([
      "Control/Control 1.tifchosen as a blank",
      "Control/Control 2.tifchosen as a blank",
    ]);
    await expect(run.getByRole("tabpanel").getByText(/^Three-dimensional structure was quantified with fluorostats /)).toContainText(
      "on 2 z-stacks",
    );
    await expect(run.getByRole("tabpanel")).toContainText("Two files (Control 1.tif and Control 2.tif) were chosen as blanks (no-dye control) and left out of the samples.");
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
  // used as blanks, they become the Control condition's blanks, and nothing runs until Run is pressed again
  await side(page).getByRole("button", { name: "Use them as blanks (subtracted as their condition's background)" }).click();
  await expect(control).toContainText("The control, no stacks yet");
  await expect(side(page).getByText("One question before the run:")).toHaveCount(0);
  await expect(page).toHaveURL(/\/experiment\?folder=/);
});
