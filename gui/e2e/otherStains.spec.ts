// A Live/Dead experiment with one stack on other stains (a nuclear and a far-red dye, no live or dead
// one): Run asks about it first. Kept out, it leaves the run with why, and the other stacks run to the
// end; counted anyway, the run skips it (the engine refuses a nuclear stain for dead), measures the
// rest, and says why in words: never a Python list or a setting's key.

import { readFileSync } from "node:fs";
import path from "node:path";
import type { Page } from "@playwright/test";
import { dataRoot, expect, login, runJob, test } from "./fixtures";

const JOB_TIMEOUT = 120_000;
const side = (page: Page) => page.getByRole("complementary", { name: "Analysis and run" });
const stains = () => path.join(dataRoot(), "stains");
const ODD = /b3 has no live or dead dye \(DAPI, Alexa Fluor 647\)\. If counted, the run skips it\./;

/** Open the stains folder in Experiment for Live/Dead, name the run and press Run once the channels are read. */
async function pressRun(page: Page, label: string) {
  await login(page, `/experiment?folder=${encodeURIComponent(stains())}`);
  await page.getByRole("button", { name: /^Analysis: / }).click();
  await page.getByRole("menuitemradio", { name: "Live/Dead viability" }).click();
  await expect(page.getByRole("region", { name: /^Condition Day5/ }).getByRole("button", { name: /^b3(, extra field)?$/ })).toBeVisible();
  // the stack's channels are read before Run: its note says so
  // and say what the run will do: refuse it, never take its channels by position
  const note = side(page).getByText(/b3: no channel name shows a live or dead dye/).first();
  await expect(note).toBeAttached({ timeout: 15_000 });
  // the channel note, and any other, fold under one line: open it to read them
  const fold = side(page).getByText(/^\d+ notes? on the stacks$/);
  if (await fold.isVisible()) await fold.click();
  await expect(note).toBeVisible();
  await expect(note).toContainText("so it cannot be measured until its dead channel is chosen");
  await expect(note).not.toContainText("taken by position");
  await side(page).getByRole("textbox", { name: "Run name" }).fill(label);
  const run = side(page).getByRole("button", { name: "Run the experiment" });
  await expect(run).toBeEnabled({ timeout: 15_000 });
  await run.click();
  await expect(side(page).getByText(ODD)).toBeVisible();
  await expect(page).toHaveURL(/\/experiment\?folder=/); // nothing runs before the answer
}

test.describe("a Live/Dead run with a stack on other stains", () => {
  test.setTimeout(JOB_TIMEOUT + 60_000);

  test("Keep out leaves it out of the run with why, and the run measures the rest to the end", async ({ page }) => {
    await pressRun(page, `E2E stains kept out ${Date.now()}`);
    const sent = page.waitForResponse((r) => r.url().endsWith("/api/jobs") && r.request().method() === "POST");
    const keepOut = side(page).getByRole("button", { name: "Keep out" });
    await expect(keepOut).toBeFocused();
    await keepOut.click();
    const response = await sent;
    const body = response.request().postDataJSON() as { manifest: { groups: { name: string; stacks: { path: string; role?: string }[] }[] } };
    // never measured, not even as an extra field
    expect(body.manifest.groups.map((g) => [g.name, g.stacks.map((s) => path.basename(s.path))])).toEqual([
      ["Day1", ["a1.tif", "a2.tif"]],
      ["Day5", ["b1.tif", "b2.tif"]],
    ]);
    const job = (await response.json()) as { id: string; output_dir: string };
    await expect(page).toHaveURL(new RegExp(`/results\\?job=${job.id}`), { timeout: JOB_TIMEOUT });
    const record = JSON.parse(readFileSync(path.join(job.output_dir, "run_config.json"), "utf-8")) as Record<string, unknown>;
    expect(record.status).toBe("complete");
    expect(record.left_out_why).toEqual({ [path.join(stains(), "Day5", "b3.tif")]: "no live or dead dye in its channel names" });
    expect(record.failures).toBeUndefined();
  });

  test("counted anyway, the run skips it, measures the rest, and says why in words", async ({ page }) => {
    await pressRun(page, `E2E stains counted ${Date.now()}`);
    await side(page).getByRole("button", { name: "Count anyway" }).click();
    await expect(page).toHaveURL(/\/experiment\?job=[^&]+/);
    const main = page.getByRole("main");
    await expect(main.getByRole("heading", { level: 1, name: "Measured 4 of 5 stacks" })).toBeVisible({ timeout: JOB_TIMEOUT });
    const notice = main.getByRole("listitem").filter({ hasText: "Day5/b3.tif" });
    await expect(notice).toHaveText(
      "Day5/b3.tif: No channel name shows a dead dye, and the channel left, DAPI, is a nuclear stain or transmitted light, which marks every cell or none: choose the dead channel in the settings, or leave the stack out.",
    );
    await expect(main).not.toContainText("['");
    await expect(main).not.toContainText("dead_channel");
    // its results say the same, above every view
    await main.getByRole("button", { name: "Open the results" }).click();
    const failed = page.getByRole("list", { name: "Files not measured" }).getByRole("listitem");
    await expect(failed).toHaveCount(1);
    await expect(failed).toContainText("No channel name shows a dead dye");
    await expect(failed).not.toContainText("['");
  });

  test("Run waits for the channel check: pressed early, it never measures the stack it would refuse unasked", async ({ page }) => {
    // the headers the channel check reads arrive late; the pictures do not wait for them
    let release = () => {};
    const held = new Promise<void>((resolve) => (release = resolve));
    await page.route(/\/api\/stack\/headers/, async (route) => {
      const body = route.request().postDataJSON() as { paths: string[] };
      if (body.paths.some((p) => p.startsWith(stains()))) await held;
      return route.continue();
    });
    const pictured = new Set<string>();
    page.on("response", (r) => {
      const asked = new URL(r.url()).searchParams.get("path") ?? "";
      if (r.url().includes("/api/stack/thumb") && r.ok() && asked.startsWith(stains())) pictured.add(asked);
    });
    await login(page, `/experiment?folder=${encodeURIComponent(stains())}`);
    // the analysis the stacks open on waits for their headers, held here: the menu names none until one is chosen
    await page.getByRole("button", { name: "Analysis, Change" }).click();
    await page.getByRole("menuitemradio", { name: "Live/Dead viability" }).click();
    const day5 = page.getByRole("region", { name: /^Condition Day5/ });
    await expect(day5.getByRole("button", { name: /^b3(, extra field)?$/ })).toBeVisible();
    await side(page).getByRole("textbox", { name: "Run name" }).fill(`E2E stains early ${Date.now()}`);
    const run = side(page).getByRole("button", { name: "Run the experiment" });
    // every stack pictured (as before, when Run unlocked here), the channels not yet checked: Run stays shut
    await expect.poll(() => pictured.size, { timeout: 30_000 }).toBe(5);
    await expect(run).toBeDisabled();
    await page.waitForTimeout(1_000);
    await expect(run).toBeDisabled();
    release();
    await expect(run).toBeEnabled({ timeout: 15_000 });
    await run.click();
    await expect(side(page).getByText(ODD)).toBeVisible();
    await expect(page).toHaveURL(/\/experiment\?folder=/); // asked first, nothing measured
  });

  test("a run sent with it as an extra field completes, noting it was not measured", async () => {
    // as an earlier version of the app sent it: role "aux", channels left to the names
    const group = (name: string, stacks: [string, string?][]) => ({
      name,
      stacks: stacks.map(([s, role]) => ({ label: s, path: path.join(stains(), name, `${s}.tif`), ...(role ? { role } : {}) })),
    });
    const manifest = { groups: [group("Day1", [["a1"], ["a2"]]), group("Day5", [["b1"], ["b2"], ["b3", "aux"]])] };
    const job = await runJob({ kind: "viability", label: `E2E stains extra field ${Date.now()}`, manifest });
    expect(job.status).toBe("succeeded");
    const record = JSON.parse(readFileSync(path.join(job.output_dir, "run_config.json"), "utf-8")) as Record<string, unknown>;
    expect(record.status).toBe("complete");
    expect(record.extra_fields_not_measured).toEqual([expect.objectContaining({ file: "b3.tif", condition: "Day5", stack: "b3" })]);
  });
});
