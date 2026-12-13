// The paper's sweeps as a scientist reaches them from the run on screen: a scored 2D run
// repeated at other threshold methods, each repeat scored against the same ground truth,
// the best one named on the Sweep tab; the folders beside the one it read offered too; and
// the score run's figures, its charts.

import path from "node:path";
import type { Page } from "@playwright/test";
import { apiClient, dataRoot, expect, login, runJob, test } from "./fixtures";

const JOB_TIMEOUT = 120_000;
const LABEL = `E2E threshold sweep ${Date.now()}`;
const tab = (page: Page, name: string) => page.getByRole("tablist", { name: "Result views" }).getByRole("tab", { name, exact: true });
const panel = (page: Page) => page.getByRole("region", { name: "Run" }).getByRole("tabpanel");

test.describe("a scored 2D run", () => {
  test.describe.configure({ mode: "default" });
  let run = { id: "", output_dir: "" };
  let score = { id: "", output_dir: "" };
  test.beforeAll(async () => {
    test.setTimeout(2 * JOB_TIMEOUT + 30_000);
    run = await runJob({ kind: "quant2d", label: LABEL, input_dir: path.join(dataRoot(), "cells2d"), params: { save_labels: true, no_overlays: true } });
    expect(run).toMatchObject({ status: "succeeded" });
    const truth = path.join(dataRoot(), "cells2d truth");
    score = await runJob({ kind: "validate", input_file: run.output_dir, params: { truth, batch: true, pair_by: "name" } });
    expect(score).toMatchObject({ status: "succeeded" });
  });

  test("is repeated at other threshold methods from its footer, each repeat scored, the best named", async ({ page }) => {
    test.setTimeout(6 * JOB_TIMEOUT);
    await login(page, `/results?job=${run.id}`);
    // the board settled before the dialog opens: the run's views remount the dialog (state and all) while its tables load
    await expect(page.getByRole("region", { name: "Run" }).locator("header")).toHaveAttribute("data-status", "succeeded");
    await expect(tab(page, "Summary")).toHaveAttribute("aria-selected", "true");
    await expect(panel(page).getByRole("region").first()).toBeVisible();
    // on the board, not only in Record: the footer acts on the run on screen and names it
    await page.getByRole("region", { name: "Run" }).getByRole("button", { name: "Repeat at other values…" }).last().click();
    const dialog = page.getByRole("dialog", { name: `Repeat “${LABEL}” at other values` });
    const setting = dialog.getByRole("combobox", { name: "Setting" });
    // what the dialog asks the server (the score's truth, the folders beside) is in before anything is chosen
    await expect(dialog).toContainText("This run was scored against cells2d truth");
    await expect(setting.locator("option", { hasText: "Folder (the same analysis on other folders)" })).toHaveCount(1);
    const choose = async (methods: RegExp[], said: RegExp) => {
      // chosen again until the dialog says it: a remount in between starts it afresh
      await expect(async () => {
        await setting.selectOption({ label: "Signal threshold" });
        const choices = dialog.getByRole("group", { name: "Choices" });
        for (const m of methods) await choices.getByLabel(m).check({ timeout: 2_000 });
        await expect(dialog).toContainText(said, { timeout: 2_000 });
      }).toPass({ timeout: 30_000 });
    };
    await choose([/^Otsu/, /^Triangle/], /This run uses Li .*; this starts 2 linked runs, at Otsu .* and Triangle/);
    await expect(dialog.getByRole("switch", { name: "Score each repeat against the ground truth" })).toHaveAttribute("aria-checked", "true");
    // the folders beside the one it read are offered as a setting too
    await setting.selectOption({ label: "Folder (the same analysis on other folders)" });
    await expect(dialog.getByRole("group", { name: "Folders beside the one this run read" }).getByLabel("cells2d truth")).toBeVisible();
    await choose([/^Otsu/, /^Triangle/], /this starts 2 linked runs/);
    await dialog.getByRole("button", { name: "Start 2 runs" }).click();
    await expect(dialog).toBeHidden();

    await expect(tab(page, "Sweep")).toHaveAttribute("aria-selected", "true");
    await expect(panel(page).getByRole("heading", { name: "3 values of “Signal threshold”" })).toBeVisible();
    const scores = panel(page).getByRole("region", { name: "Scored against the ground truth" });
    await expect(scores.getByText(/scores are still being computed/)).toBeHidden({ timeout: 4 * JOB_TIMEOUT });
    // the best is named once every value's score is read back (the next poll after the last one ends), not at once
    await expect(scores.getByRole("listitem").filter({ hasText: /^F1 \(objects found\) Highest at / })).toBeVisible({ timeout: JOB_TIMEOUT });
    await expect(scores.getByRole("table").getByRole("row")).toHaveCount(4, { timeout: JOB_TIMEOUT });
  });

  test("an experiment run at a threshold other than the default is repeated from the threshold it used", async ({ page }) => {
    test.setTimeout(4 * JOB_TIMEOUT);
    const label = `E2E experiment otsu ${Date.now()}`;
    await login(page, `/experiment?folder=${encodeURIComponent(path.join(dataRoot(), "cells2d"))}`);
    await page.getByRole("button", { name: /^Analysis: / }).click();
    await page.getByRole("menuitemradio", { name: "2D coverage" }).click();
    // a condition of 2D images takes more images, never stacks (r14 hc R6)
    await expect(page.getByRole("button", { name: /^Add images to / }).first()).toBeVisible();
    await expect(page.getByRole("button", { name: /^Add stacks to / })).toHaveCount(0);
    const side = page.getByRole("complementary", { name: "Analysis and run" });
    await side.getByRole("combobox", { name: "Signal threshold" }).selectOption("otsu");
    await side.getByRole("textbox", { name: "Run name" }).fill(label);
    const sent = page.waitForRequest((r) => r.url().endsWith("/api/jobs") && r.method() === "POST");
    const start = side.getByRole("button", { name: "Run the experiment" });
    await expect(start).toBeEnabled({ timeout: 15_000 });
    await start.click();
    // an experiment's run: its conditions sent with it, its threshold not the default
    const body = (await sent).postDataJSON() as { kind: string; groups: unknown[]; params: { threshold?: string } };
    expect(body).toMatchObject({ kind: "quant2d", params: { threshold: "otsu" } });
    expect(body.groups.length).toBeGreaterThan(1);
    await expect(page).toHaveURL(/\/results\?job=/, { timeout: JOB_TIMEOUT });
    await expect(page.getByRole("region", { name: "Run" }).locator("header")).toHaveAttribute("data-status", "succeeded", { timeout: JOB_TIMEOUT });

    await page.getByRole("region", { name: "Run" }).getByRole("button", { name: "Repeat at other values…" }).last().click();
    const dialog = page.getByRole("dialog", { name: `Repeat “${label}” at other values` });
    const setting = dialog.getByRole("combobox", { name: "Setting" });
    // its conditions are its folder's own subfolders: it can be repeated on the folders beside it too
    await expect(setting.locator("option", { hasText: "Folder (the same analysis on other folders)" })).toHaveCount(1);
    await setting.selectOption({ label: "Signal threshold" });
    const choices = dialog.getByRole("group", { name: "Choices" });
    await expect(choices.getByLabel(/^Otsu/)).toHaveCount(0);
    await choices.getByLabel(/^Li/).check();
    await expect(dialog).toContainText(/This run uses Otsu .*; this starts 1 linked run, at Li/);
    const started = page.waitForResponse((r) => /\/api\/jobs\/[^/]+\/sweep$/.test(r.url()) && r.request().method() === "POST");
    await dialog.getByRole("button", { name: "Start 1 run" }).click();
    const [repeat] = (await (await started).json()) as { id: string; sweep: { value: string } }[];
    // the repeat runs at the threshold asked, from the run's own settings
    expect(repeat!.sweep.value).toBe("li");
    await expect(dialog).toBeHidden();

    await expect(tab(page, "Sweep")).toHaveAttribute("aria-selected", "true");
    const runs = panel(page).getByRole("list", { name: "The runs of this sweep" });
    // Regression (supp 7): a named value and "the original run" never in two pairs of parentheses
    await expect(runs.getByRole("listitem").filter({ hasText: "the original run" })).toHaveText(/^Otsu \(.*\), the original run$/);
    await expect(runs.getByRole("listitem").filter({ hasText: /^Li/ })).toHaveCount(1);
    // waits on the repeat's own job ending (never a fixed time: WebKit's slower polling once raced it), then on the
    // Sweep tab reading it back
    const api = await apiClient();
    try {
      await expect.poll(async () => ((await (await api.get(`/api/jobs/${repeat!.id}`)).json()) as { status: string }).status, { timeout: 2 * JOB_TIMEOUT }).toBe("succeeded");
    } finally {
      await api.dispose();
    }
    await expect(panel(page).getByText(/runs? ha(ve|s) finished/)).toBeHidden({ timeout: JOB_TIMEOUT });
    await expect(panel(page).getByText(/at both values|holds at no other value|no conclusion to test|not yet tested at another value/).first()).toBeVisible({ timeout: JOB_TIMEOUT });
    // two methods tried, never joined by a line: the conclusion read at both, and nothing said to hold at one value
    await expect(panel(page).getByText(/holds at all 1 values/)).toHaveCount(0);
  });

  test("has its score's figures as charts to save", async ({ page }) => {
    await login(page, `/results?job=${score.id}&tab=figures`);
    // the figure the score wrote, then its charts of its tables
    await expect(panel(page).getByText(/The figures this run wrote, then its charts of its tables/)).toBeVisible();
    // their legend: the run's Methods
    await expect(panel(page).getByRole("region", { name: "Methods of these figures" })).not.toBeEmpty();
    await expect(panel(page).getByRole("button", { name: /^Save .* as SVG$/ }).first()).toBeVisible();
  });
});
