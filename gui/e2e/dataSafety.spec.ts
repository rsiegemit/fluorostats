// A results folder the user opened from their own data is data: a side run on it ("Test …")
// writes with FluoroStats's runs, never beside it, and the server refuses a folder inside it unasked.

import { cpSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { apiClient, dataRoot, expect, login, panelAction, runJob, test } from "./fixtures";

const JOB_TIMEOUT = 120_000;

test("Test on an opened results folder writes to FluoroStats's runs, and a folder inside the data is asked about", async ({ page }) => {
  test.setTimeout(3 * JOB_TIMEOUT);
  // the objects' main direction is an angle: never ranked or tested (r13 corr M-new1), so a side run here is an agreement
  const params = { count_objects: true, object_shape: true };
  const made = await runJob({ kind: "quant2d", label: `E2E opened ${Date.now()}`, input_dir: path.join(dataRoot(), "cells2d"), params }, JOB_TIMEOUT);
  expect(made.status).toBe("succeeded");
  // the run as the user keeps it among their data: a results folder FluoroStats did not write there
  const results = path.join(dataRoot(), `Lab analysis ${Date.now()}`, "results");
  const opened = path.join(results, "spread run");
  cpSync(made.output_dir, opened, { recursive: true });
  try {
    await login(page, `/results?path=${encodeURIComponent(opened)}`);
    const summary = page.getByRole("tabpanel", { name: "summary" });
    const direction = summary.getByRole("region", { name: /^Main object direction/ });
    await expect(direction).toBeVisible({ timeout: JOB_TIMEOUT });
    await expect(direction.getByText(/^An angle: not ranked or tested/)).toBeVisible();
    await expect(direction.getByRole("button", { name: /^Test/ })).toHaveCount(0);
    await panelAction(summary.getByRole("region", { name: /^Area fraction/ }), "Agree with another measure…");
    const dialog = page.getByRole("dialog");
    await expect(dialog.getByRole("radio", { name: "FluoroStats runs" })).toBeChecked();
    await dialog.getByRole("combobox", { name: "Second method" }).selectOption("n_components");
    const submitted = page.waitForRequest((r) => r.url().endsWith("/api/jobs") && r.method() === "POST");
    const answered = page.waitForResponse((r) => r.url().endsWith("/api/jobs") && r.request().method() === "POST");
    await dialog.getByRole("button", { name: "Run" }).click();
    expect((await submitted).postDataJSON()).toMatchObject({ kind: "agreement", output_dir: null });
    const job = (await (await answered).json()) as { output_dir: string };
    // E2E_BASE/work: the server's work folder beside its data root (env.ts)
    expect(job.output_dir.startsWith(path.join(path.dirname(dataRoot()), "work") + path.sep)).toBe(true);
    expect(readdirSync(results)).toEqual(["spread run"]); // nothing written beside the opened run

    // the server itself refuses a folder inside that data, in plain words, until the user agrees to that folder
    const api = await apiClient();
    try {
      const body = { kind: "stats", input_file: path.join(opened, "per_file.csv"), params: { metrics: ["area_fraction"] }, output_dir: path.join(results, "mine") };
      const refused = await api.post("/api/jobs", { data: body });
      expect(refused.status()).toBe(409);
      const detail = ((await refused.json()) as { detail: { reason: string; message: string } }).detail;
      expect(detail.reason).toBe("data_folder");
      expect(detail.message).toContain("“mine” is inside “results”, a folder this run reads its data from");
      expect(readdirSync(results)).toEqual(["spread run"]);
    } finally {
      await api.dispose();
    }
  } finally {
    rmSync(path.dirname(results), { recursive: true, force: true });
  }
});

// the server's refusal of a folder inside the data is the point: the browser logs its 409
test.describe("Experiment's output folder", () => {
  test.use({ expectedConsoleErrors: [/status of 409/] });

  test("is never offered inside the data, is asked about in view, and is the folder shown", async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    const dataset = path.join(dataRoot(), "experiment");
    const before = readdirSync(dataset).sort();
    await login(page, `/experiment?folder=${encodeURIComponent(dataset)}`);
    const side = page.getByRole("complementary", { name: "Analysis and run" });
    await side.getByRole("textbox", { name: "Run name" }).fill(`E2E guard ${Date.now()}`);
    const run = side.getByRole("button", { name: "Run the experiment" });
    await expect(run).toBeEnabled({ timeout: 15_000 });

    // the picker opens on no folder of the data, not even the library of datasets the root is: on the list of folders to
    // choose from; inside the dataset, saving there is possible but never the suggested button
    const saveIn = side.getByRole("radiogroup", { name: "Save results in" });
    await saveIn.getByRole("radio", { name: "A folder…" }).click();
    const picker = side.getByRole("group", { name: "Save results in" });
    const roots = picker.getByRole("listbox", { name: "Folders FluoroStats may read" });
    await expect(roots).toBeVisible();
    await expect(picker.getByRole("button", { name: "Save in this folder" })).toBeDisabled();
    await roots.getByRole("option", { name: /^data/ }).dblclick();
    const list = picker.getByRole("listbox", { name: "Folders in data" });
    // a library of datasets is data too: said before it is chosen, and never the suggested button
    await expect(picker.getByRole("note")).toContainText(/^“data” holds .+: FluoroStats asks before writing into it\.$/);
    await expect(picker.getByRole("button", { name: "Save in “data”" })).not.toHaveClass(/primary/);
    await list.getByRole("option", { name: /^experiment/ }).dblclick();
    await expect(picker.getByRole("note")).toHaveText("“experiment” holds the data this run reads: FluoroStats asks before writing into it.");
    await picker.getByRole("button", { name: "Save in “experiment”" }).click();
    const shown = (await side.locator("[title^='/']").filter({ hasText: /^experiment \/ ./ }).getAttribute("title"))!;
    expect(path.dirname(shown)).toBe(dataset);

    // Run: the server's question is in view and focused on its safe answer; the folder asked about is the one shown
    const submitted = page.waitForRequest((r) => r.url().endsWith("/api/jobs") && r.method() === "POST");
    await run.click();
    expect((await submitted).postDataJSON()).toMatchObject({ output_dir: shown, confirm_output: null });
    const ask = side.getByRole("alertdialog", { name: "Save into your data?" });
    await expect(ask).toBeInViewport();
    await expect(ask.getByRole("button", { name: "Keep in “FluoroStats runs”" })).toBeFocused();

    // another output folder: the question, and its agreement to the old folder, are gone
    await side.getByRole("button", { name: "Change", exact: true }).click();
    // the picker opens outside the data again, though the folder chosen last is inside it
    await picker.getByRole("listbox", { name: "Folders FluoroStats may read" }).getByRole("option", { name: /^data/ }).dblclick();
    await expect(list).toBeVisible();
    await picker.getByRole("button", { name: "Save in “data”" }).click();
    await expect(ask).toHaveCount(0);
    await saveIn.getByRole("radio", { name: "FluoroStats runs" }).click();
    expect(readdirSync(dataset).sort()).toEqual(before); // nothing written into the data
  });
});

test("an opened results folder no job ran is repeated at other values among FluoroStats's runs, or says why not", async ({ page }) => {
  test.setTimeout(3 * JOB_TIMEOUT);
  const made = await runJob({ kind: "quant2d", label: `E2E opened repeat ${Date.now()}`, input_dir: path.join(dataRoot(), "cells2d"), params: { no_overlays: true } }, JOB_TIMEOUT);
  expect(made.status).toBe("succeeded");
  const results = path.join(dataRoot(), `Lab repeat ${Date.now()}`, "results");
  const opened = path.join(results, "coverage run");
  const moved = path.join(results, "moved run");
  cpSync(made.output_dir, opened, { recursive: true });
  cpSync(made.output_dir, moved, { recursive: true });
  // a run whose data has moved since: its record names a folder that is not there
  const record = JSON.parse(readFileSync(path.join(moved, "run_config.json"), "utf8")) as Record<string, unknown>;
  writeFileSync(path.join(moved, "run_config.json"), JSON.stringify({ ...record, input_dir: path.join(dataRoot(), "no such folder") }));
  try {
    await login(page, `/results?path=${encodeURIComponent(opened)}`);
    const runRegion = page.getByRole("region", { name: "Run" });
    await runRegion.getByRole("button", { name: "Repeat at other values…" }).last().click();
    const dialog = page.getByRole("dialog", { name: "Repeat “coverage run” at other values" });
    const setting = dialog.getByRole("combobox", { name: "Setting" });
    // it read its folder whole: the folders beside it are offered too
    await expect(setting.locator("option", { hasText: "Folder (the same analysis on other folders)" })).toHaveCount(1);
    await setting.selectOption({ label: "Signal threshold" });
    await dialog.getByRole("group", { name: "Choices" }).getByLabel(/^Otsu/).check();
    const answered = page.waitForResponse((r) => r.url().endsWith("/api/run/sweep") && r.request().method() === "POST");
    await dialog.getByRole("button", { name: "Start 1 run" }).click();
    const [child] = (await (await answered).json()) as { output_dir: string; sweep: { parent: string } }[];
    expect(child!.output_dir.startsWith(path.join(path.dirname(dataRoot()), "work") + path.sep)).toBe(true);
    expect(child!.sweep.parent).toBe(opened);
    await expect(dialog).toBeHidden();
    await expect(page.getByRole("tablist", { name: "Result views" }).getByRole("tab", { name: "Sweep", exact: true })).toBeVisible();
    expect(readdirSync(results).sort()).toEqual(["coverage run", "moved run"]); // nothing written beside the opened run

    await login(page, `/results?path=${encodeURIComponent(moved)}`);
    await runRegion.getByRole("button", { name: "Repeat at other values…" }).last().click();
    const refused = page.getByRole("dialog", { name: "Repeat “moved run” at other values" });
    // it says the folder moved and offers to choose where the stacks are now; nothing starts until the user has
    await expect(refused).toContainText("The folder this run read has moved");
    await expect(refused).toContainText(/The input folder “no such folder” is not there: choose where the stacks are now\./);
    await expect(refused.getByRole("button", { name: "Choose the folder…" })).toBeVisible();
    await expect(refused.getByRole("button", { name: "Start" })).toBeDisabled();
  } finally {
    rmSync(path.dirname(results), { recursive: true, force: true });
  }
});
