// The dense-nuclei options (depth correction, local threshold, intensity seeds): Explore's preview takes each one
// and updates live; a run with them on is the command line's, byte for byte, and its Record and Methods say
// what was used. Fixture: dense/{Sparse,Packed} stacks and dense2d/ images of touching nuclei with no neck.

import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import type { Page, Request } from "@playwright/test";
import { apiClient, dataRoot, expect, login, openStack, resultPanel, resultTab, runJob, test } from "./fixtures";
import { E2E_BASE } from "./env";

const here = path.dirname(fileURLToPath(import.meta.url));
const SRC = path.resolve(here, "..", "..", "src");
const inspector = (page: Page) => page.getByRole("complementary", { name: "Inspector" });

/** The next quant preview the page sends whose body holds `want`, and its summary. */
async function previewWith(page: Page, kind: string, want: Record<string, unknown>): Promise<Record<string, number>> {
  const matches = (r: Request) => r.url().endsWith(`/api/preview/${kind}`) && Object.entries(want).every(([k, v]) => (r.postDataJSON() as Record<string, unknown>)[k] === v);
  const response = await page.waitForResponse((r) => matches(r.request()) && r.ok(), { timeout: 30_000 });
  return ((await response.json()) as { summary: Record<string, number> }).summary;
}

test("Explore previews each dense-nuclei setting of a z-stack live", async ({ page }) => {
  test.setTimeout(120_000);
  await login(page);
  await openStack(page, ["dense", "Packed"], "p1.tif");
  const panel = inspector(page);
  await panel.getByRole("combobox", { name: "Change analysis" }).selectOption("quant3d");
  await expect(panel.getByText("Up to date", { exact: true })).toBeVisible({ timeout: 30_000 });
  await panel.getByRole("button", { name: /more settings?,/ }).click();

  // intensity seeds split the nuclei whose union has no neck, and count them
  const blobs = previewWith(page, "quant3d", { split_seeds: "log" });
  await panel.getByRole("combobox", { name: "Split from" }).selectOption("log");
  expect((await blobs).n_objects).toBeGreaterThan(1);
  await expect(panel.getByLabel("Blob size value")).toBeVisible();
  await expect(panel.getByLabel("Peak height value")).toHaveCount(0);
  // the split distance is the Shape seeds': Blobs and Bright peaks ignore it, so it is not offered beside them
  await expect(panel.getByLabel("Split touching objects value")).toHaveCount(0);
  const peaks = previewWith(page, "quant3d", { split_seeds: "hmax" });
  await panel.getByRole("combobox", { name: "Split from" }).selectOption("hmax");
  const seeded = await peaks;
  expect(seeded.n_objects).toBeGreaterThan(1);

  // the depth correction and the local threshold each change what counts as signal
  const corrected = previewWith(page, "quant3d", { attenuation_correction: "max" });
  await panel.getByRole("combobox", { name: "Correct for dimming with depth" }).selectOption("max");
  const fraction = (await corrected).volume_fraction;
  expect(fraction).toBeGreaterThan(seeded.volume_fraction!);
  const local = previewWith(page, "quant3d", { local_block_um: 10 });
  const box = panel.getByLabel("Local threshold value");
  await box.fill("10");
  await box.blur();
  expect((await local).volume_fraction).toBeLessThan(fraction);
  await expect(panel.getByText("Up to date", { exact: true })).toBeVisible({ timeout: 30_000 });
});

test("2D coverage previews the local threshold and the seeds of a 2D image", async ({ page }) => {
  test.setTimeout(120_000);
  await login(page);
  await openStack(page, ["dense2d", "Packed"], "p1.tif");
  const panel = inspector(page);
  await panel.getByRole("combobox", { name: "Change analysis" }).selectOption("quant2d");
  await expect(panel.getByText("Up to date", { exact: true })).toBeVisible({ timeout: 30_000 });
  await panel.getByRole("button", { name: /more settings?,/ }).click();
  // a 2D image has no depth to correct along
  await expect(panel.getByRole("combobox", { name: "Correct for dimming with depth" })).toHaveCount(0);
  const blobs = previewWith(page, "quant2d", { split_seeds: "log" });
  await panel.getByRole("combobox", { name: "Split from" }).selectOption("log");
  expect((await blobs).n_objects).toBeGreaterThan(1);
  const local = previewWith(page, "quant2d", { local_block_um: 10 });
  const box = panel.getByLabel("Local threshold value");
  await box.fill("10");
  await box.blur();
  expect((await local).area_fraction).toBeGreaterThan(0);
});

const OPTIONS = { attenuation_correction: "max", local_block_um: 10, split_seeds: "log", seed_sigma_um: 2.5 };
const CLI_ARGS = ["--attenuation-correction", "max", "--local-block-um", "10", "--split-seeds", "log", "--seed-sigma-um", "2.5"];

test("a run with every dense-nuclei option is the command line's, and its Record and Methods say what it used", async ({ page }) => {
  test.setTimeout(240_000);
  const input = path.join(dataRoot(), "dense");
  const job = await runJob({ kind: "quant3d", label: `E2E dense ${Date.now()}`, input_dir: input, params: OPTIONS }, 180_000);
  expect(job.status).toBe("succeeded");
  const cli = mkdtempSync(path.join(E2E_BASE, "cli-dense-"));
  const python = process.env.FLUOROSTATS_PYTHON ?? "python3";
  execFileSync(python, ["-m", "fluorostats", "quant3d", "--input", input, "--output", cli, ...CLI_ARGS], { env: { ...process.env, PYTHONPATH: SRC }, stdio: "pipe" });
  for (const table of ["per_file.csv", "objects.csv"]) expect(readFileSync(path.join(cli, table)), table).toEqual(readFileSync(path.join(job.output_dir, table)));

  await login(page, `/results?job=${job.id}`);
  await resultTab(page, /^Record/).click();
  const panel = resultPanel(page);
  for (const [label, value] of [["Correct for dimming with depth", "To the brightest slice"], ["Local threshold", "10 µm"], ["Split from", "Blobs"], ["Blob size", "2.5 µm"]]) {
    await expect(panel.getByText(new RegExp(`${label}\\s*${value}`)).first()).toBeVisible();
  }
  await expect(panel.getByText(/corrected for signal lost with depth \(every z-slice scaled so that its mean intensity matched that of the brightest slice\)/)).toBeVisible();
  // the seeds' other options, which this run did not read, are not listed as though it had
  for (const unread of ["Peak height", "Split touching objects"]) await expect(panel.getByText(unread, { exact: true })).toHaveCount(0);
  await expect(panel.getByText(/Computed on\s*CPU/)).toBeVisible();
  // the seeds counted the objects with Count objects off, as Methods says
  await expect(panel.getByText(/Count objects \(for example nuclei\)\s*On \(counted by another setting\)/)).toBeVisible();
  await expect(panel.getByText(/above the local mean over a block about 10 µm across/)).toBeVisible();
  await expect(panel.getByText(/seeded at the peaks of the scale-normalised Laplacian of Gaussian of the signal \(σ = 2\.5 µm\)/)).toBeVisible();
});

test("the Experiment's settings offer the dense-nuclei options for 3D, 2D and Live/Dead analyses", async ({ page }) => {
  for (const [analysis, title, folder, labels] of [
    ["quant3d", "3D network and coverage", "dense", ["Correct for dimming with depth", "Local threshold value", "Split from"]],
    ["quant2d", "2D coverage", "dense2d", ["Local threshold value", "Split from"]],
    ["viability", "Live/Dead viability", "livedead", ["Local threshold value"]],
  ] as const) {
    await login(page, `/experiment?folder=${encodeURIComponent(path.join(dataRoot(), folder))}`);
    const heading = page.getByRole("heading", { level: 2, name: title });
    await page.getByRole("heading", { level: 2 }).first().waitFor();
    if (!(await heading.count())) {
      await page.getByRole("button", { name: /^Analysis: / }).click();
      await page.getByRole("menuitemradio", { name: new RegExp(`^${title}`) }).click();
    }
    await expect(heading, analysis).toBeVisible();
    // asked again if a click lands while the settings are still settling
    await expect(async () => {
      const more = page.getByRole("button", { name: /more settings/ });
      if (await more.count()) await more.click();
      await expect(page.getByRole("button", { name: "Fewer settings" })).toBeVisible({ timeout: 2000 });
    }).toPass();
    for (const label of labels) await expect(page.getByLabel(label, { exact: true }).first(), `${analysis}: ${label}`).toBeVisible();
  }
});

test("Live/Dead previews take the local threshold, and a run repeats at other local blocks", async () => {
  test.setTimeout(300_000);
  const api = await apiClient();
  try {
    const stack = path.join(dataRoot(), "livedead", "Day1", "d1_1.tif");
    const read = async (block: number) => {
      const res = await api.post("/api/preview/viability", { data: { path: stack, local_block_um: block } });
      expect(res.status(), await res.text()).toBe(200);
      return ((await res.json()) as { summary: Record<string, number> }).summary;
    };
    expect((await read(5)).live_cov_frac).toBeLessThan((await read(0)).live_cov_frac!);

    const run = await runJob({ kind: "quant3d", label: `E2E dense sweep ${Date.now()}`, input_dir: path.join(dataRoot(), "dense"), params: { split_seeds: "log", seed_sigma_um: 2.5, no_overlays: true } }, 180_000);
    expect(run.status).toBe("succeeded");
    for (const [setting, values] of [["local_block_um", [10]], ["seed_sigma_um", [2]]] as const) {
      const res = await api.post(`/api/jobs/${run.id}/sweep`, { data: { setting, values } });
      expect(res.status(), await res.text()).toBe(201);
      const [repeat] = (await res.json()) as { id: string }[];
      await expect.poll(async () => ((await (await api.get(`/api/jobs/${repeat!.id}`)).json()) as { status: string }).status, { timeout: 180_000 }).toBe("succeeded");
    }
  } finally {
    await api.dispose();
  }
});

test("a 2D run with the local threshold and peak seeds is the command line's", async () => {
  test.setTimeout(240_000);
  const input = path.join(dataRoot(), "dense2d");
  const params = { local_block_um: 10, split_seeds: "hmax", seed_h: 0.1 };
  const job = await runJob({ kind: "quant2d", label: `E2E dense 2D ${Date.now()}`, input_dir: input, params }, 180_000);
  expect(job.status).toBe("succeeded");
  const cli = mkdtempSync(path.join(E2E_BASE, "cli-dense2d-"));
  const python = process.env.FLUOROSTATS_PYTHON ?? "python3";
  const args = ["--local-block-um", "10", "--split-seeds", "hmax", "--seed-h", "0.1"];
  execFileSync(python, ["-m", "fluorostats", "quant2d", "--input", input, "--output", cli, ...args], { env: { ...process.env, PYTHONPATH: SRC }, stdio: "pipe" });
  for (const table of ["per_file.csv", "objects.csv"]) expect(readFileSync(path.join(cli, table)), table).toEqual(readFileSync(path.join(job.output_dir, table)));
});
