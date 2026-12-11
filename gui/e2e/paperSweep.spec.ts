// The paper's sweeps as a scientist reaches them from the run on screen: a scored 2D run
// repeated at other threshold methods, each repeat scored against the same ground truth,
// the best one named on the Sweep tab; the folders beside the one it read offered too; and
// the score run's figures, its charts.

import path from "node:path";
import type { Page } from "@playwright/test";
import { dataRoot, expect, login, runJob, test } from "./fixtures";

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
    // on the board, not only in Record: the footer acts on the run on screen and names it
    await page.getByRole("region", { name: "Run" }).getByRole("button", { name: "Repeat at other values…" }).last().click();
    const dialog = page.getByRole("dialog", { name: `Repeat “${LABEL}” at other values` });
    await dialog.getByRole("combobox", { name: "Setting" }).selectOption({ label: "Signal threshold" });
    const choices = dialog.getByRole("group", { name: "Choices" });
    await choices.getByLabel(/^Otsu/).check();
    await choices.getByLabel(/^Triangle/).check();
    await expect(dialog).toContainText(/This run uses Li .*; this starts 2 linked runs, at Otsu .* and Triangle/);
    await expect(dialog.getByRole("switch", { name: "Score each repeat against the ground truth" })).toHaveAttribute("aria-checked", "true");
    await expect(dialog).toContainText("This run was scored against cells2d truth");
    // the folders beside the one it read are offered as a setting too
    await dialog.getByRole("combobox", { name: "Setting" }).selectOption({ label: "Folder (the same analysis on other folders)" });
    await expect(dialog.getByRole("group", { name: "Folders beside the one this run read" }).getByLabel("cells2d truth")).toBeVisible();
    await dialog.getByRole("combobox", { name: "Setting" }).selectOption({ label: "Signal threshold" });
    await dialog.getByRole("group", { name: "Choices" }).getByLabel(/^Otsu/).check();
    await dialog.getByRole("group", { name: "Choices" }).getByLabel(/^Triangle/).check();
    await dialog.getByRole("button", { name: "Start 2 runs" }).click();
    await expect(dialog).toBeHidden();

    await expect(tab(page, "Sweep")).toHaveAttribute("aria-selected", "true");
    await expect(panel(page).getByRole("heading", { name: "3 values of “Signal threshold”" })).toBeVisible();
    const scores = panel(page).getByRole("region", { name: "Scored against the ground truth" });
    await expect(scores.getByText(/scores are still being computed/)).toBeHidden({ timeout: 4 * JOB_TIMEOUT });
    await expect(scores.getByRole("listitem").filter({ hasText: /^F1 \(objects found\) Highest at / })).toBeVisible();
    await expect(scores.getByRole("table").getByRole("row")).toHaveCount(4);
  });

  test("has its score's figures as charts to save", async ({ page }) => {
    await login(page, `/results?job=${score.id}&tab=figures`);
    await expect(panel(page).getByText(/its figures are these charts of them/)).toBeVisible();
    // their legend: the run's Methods
    await expect(panel(page).getByRole("region", { name: "Methods of these figures" })).not.toBeEmpty();
    await expect(panel(page).getByRole("button", { name: /^Save .* as SVG$/ }).first()).toBeVisible();
  });
});
