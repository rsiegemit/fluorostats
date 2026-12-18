// Inputs the analyses refuse or flag, file by file, in plain words: a depth experiment
// whose blank is all zero is held back before Run, naming the condition; a folder run
// leaves out the blank it is told to (--leave-out) and names a truncated stack and a 2D
// image it could not measure, above every view and in Methods.

import path from "node:path";
import { dataRoot, expect, login, runJob, test } from "./fixtures";

const JOB_TIMEOUT = 120_000;

// The point of these tests: the server refuses the all-zero blank's run and the truncated
// stack (HTTP 422), which Chromium and WebKit log as failed loads.
test.use({ expectedConsoleErrors: [/status of 422/] });

test("a depth experiment with an all-zero blank is refused before it starts, naming the condition", async ({ page }) => {
  await login(page, `/experiment?folder=${encodeURIComponent(path.join(dataRoot(), "edge", "depth"))}`);
  const side = page.getByRole("complementary", { name: "Analysis and run" });
  await expect(page.getByRole("region", { name: /^Condition / })).toHaveCount(2);
  await page.getByRole("button", { name: /^Analysis: / }).click();
  await page.getByRole("menuitemradio", { name: "Dye penetration with depth" }).click();
  await side.getByRole("textbox", { name: "Run name" }).fill(`E2E zero blank ${Date.now()}`);
  // the pre-check says what the run would refuse, so Run is held back before it is pressed
  const zero = page.getByText("The blank of “All zero” (blank.tif) is empty or all zero, so there is no background to subtract.");
  await expect(zero.first()).toBeVisible({ timeout: 15_000 });
  await expect(page.getByText(/The blank of “Normal”/)).toHaveCount(0);
  await expect(side.getByRole("button", { name: "Run the experiment" })).toBeDisabled();
  await expect(page).toHaveURL(/\/experiment\?folder=/); // no run started
});

test("an unreadable stack is named on its tile, in its condition and by Run, with why", async ({ page }) => {
  await login(page, `/experiment?folder=${encodeURIComponent(path.join(dataRoot(), "edge", "quant"))}`);
  // the 2D image beside it is named too: an analysis of depth cannot measure one slice (said before the run, not after); a reader's byte offset is machine detail, left out
  const why =
    /^2 files cannot be used: (?=.*cut\.tif \(the file is cut short or damaged\))(?=.*flat\.tif \(it is a single 2D image, and this analysis measures z-stacks\)).*\. Leave them out to run the rest\.$/; // both named with why, in either order
  const row = page.getByRole("region", { name: /^Condition B/ });
  const tile = row.getByRole("button", { name: "cut, unreadable" });
  await expect(tile).toBeVisible({ timeout: 15_000 });
  await expect(tile).toContainText("Unreadable");
  // the tile is described by its condition's note, so a screen reader hears why
  const described = await tile.getAttribute("aria-describedby");
  await expect(page.locator(`[id="${described}"]`)).toHaveText(why);
  const side = page.getByRole("complementary", { name: "Analysis and run" });
  await expect(side.getByText("2 files cannot be used. Leave them out to run the rest.")).toBeVisible();
  // the 2D image was read: its tile says it cannot be measured, never that it cannot be read; a readable stack is not flagged
  await expect(page.getByRole("button", { name: /, unreadable$/ })).toHaveCount(1);
  await expect(row.getByRole("button", { name: "flat, cannot be measured" })).toContainText("Not measurable");
});

test.describe("a folder run with a blank, a truncated stack and a 2D image", () => {
  let outputDir = "";
  test.beforeAll(async () => {
    test.setTimeout(JOB_TIMEOUT + 30_000);
    const quant = path.join(dataRoot(), "edge", "quant");
    const params = { leave_out: [path.join(quant, "A", "blank.tif")] };
    const job = await runJob({ kind: "quant3d", label: `E2E edge ${Date.now()}`, input_dir: quant, params }, JOB_TIMEOUT);
    expect(job.status).toBe("failed"); // files it could not measure: every result written, then an error
    outputDir = job.output_dir;
  });

  test.beforeEach(async ({ page }) => {
    await login(page, `/results?path=${encodeURIComponent(outputDir)}`);
    await expect(page.getByRole("region", { name: "Run" }).locator("header")).toContainText("3D network and coverage");
  });

  test("names the truncated stack and the 2D image, each with its reason", async ({ page }) => {
    const notice = page.getByRole("region", { name: "Run" }).getByRole("note").filter({ hasText: "Incomplete" });
    await expect(notice).toContainText("Incomplete: 2 files could not be measured");
    const files = notice.getByRole("list", { name: "Files not measured" }).getByRole("listitem");
    await expect(files).toHaveCount(2);
    await expect(files.filter({ hasText: "B/cut.tif" })).toContainText(/^B\/cut\.tifthe file is truncated or damaged/);
    await expect(files.filter({ hasText: "B/flat.tif" })).toContainText("a single 2D plane, not a z-stack");
  });

  test("leaves the blank chosen out of the samples and says so, above every view and in Methods", async ({ page }) => {
    const notice = page.getByRole("region", { name: "Run" }).getByRole("note").filter({ hasText: "left out as a blank" });
    await expect(notice).toContainText("1 file left out as a blank");
    await notice.getByRole("button", { name: "Show" }).click();
    await expect(notice.getByRole("list", { name: "Files left out as blanks" }).getByRole("listitem")).toHaveText(["A/blank.tifchosen as a blank"]);
    await page.getByRole("tablist", { name: "Result views" }).getByRole("tab", { name: /^Record/ }).click();
    await expect(notice).toBeVisible();
    const panel = page.getByRole("region", { name: "Run" }).getByRole("tabpanel");
    // Methods is paragraphs now: the sentence on the blank is one of them, not part of the first
    await expect(panel).toContainText("One file (blank.tif) was chosen as a blank (no-dye control) and left out of the samples.");
  });
});
