// A results folder the user opened from their own data is data: a side run on it ("Test …")
// writes with FluoroStats's runs, never beside it, and the server refuses a folder inside it unasked.

import { cpSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { apiClient, dataRoot, expect, login, runJob, test } from "./fixtures";

const JOB_TIMEOUT = 120_000;

test("Test on an opened results folder writes to FluoroStats's runs, and a folder inside the data is asked about", async ({ page }) => {
  test.setTimeout(3 * JOB_TIMEOUT);
  const params = { count_objects: true, object_homogeneity: true };
  const made = await runJob({ kind: "quant2d", label: `E2E opened ${Date.now()}`, input_dir: path.join(dataRoot(), "cells2d"), params }, JOB_TIMEOUT);
  expect(made.status).toBe("succeeded");
  // the run as the user keeps it among their data: a results folder FluoroStats did not write there
  const results = path.join(dataRoot(), `Lab analysis ${Date.now()}`, "results");
  const opened = path.join(results, "spread run");
  cpSync(made.output_dir, opened, { recursive: true });
  try {
    await login(page, `/results?path=${encodeURIComponent(opened)}`);
    const summary = page.getByRole("tabpanel", { name: "summary" });
    const gini = summary.getByRole("region", { name: /^Unevenness of object spread \(Gini\)/ });
    await expect(gini).toBeVisible({ timeout: JOB_TIMEOUT });
    await gini.getByRole("button", { name: /^Test/ }).first().click();
    const dialog = page.getByRole("dialog");
    await expect(dialog.getByRole("textbox", { name: "Output folder" })).toHaveValue("");
    const submitted = page.waitForRequest((r) => r.url().endsWith("/api/jobs") && r.method() === "POST");
    const answered = page.waitForResponse((r) => r.url().endsWith("/api/jobs") && r.request().method() === "POST");
    await dialog.getByRole("button", { name: "Run" }).click();
    expect((await submitted).postDataJSON()).toMatchObject({ kind: "stats", output_dir: null });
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
      expect(detail.message).toContain("‘mine’ is inside ‘results’, a folder this run reads its data from");
      expect(readdirSync(results)).toEqual(["spread run"]);
    } finally {
      await api.dispose();
    }
  } finally {
    rmSync(path.dirname(results), { recursive: true, force: true });
  }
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
    await expect(refused).toContainText("This run cannot be repeated");
    await expect(refused).toContainText("The folder it read, no such folder, is not there.");
    await expect(refused.getByRole("button", { name: "Start" })).toBeDisabled();
  } finally {
    rmSync(path.dirname(results), { recursive: true, force: true });
  }
});
