// A named preset (Dense nuclei (spheroids)): one menu at the top of the settings that fills them, each staying
// editable, in Explore (the preview takes the filled values) and in Experiment; a run with it is `--preset`'s on the
// command line, byte for byte, and its Record and Methods name it, its values and where they were chosen.

import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import type { Page, Request } from "@playwright/test";
import { apiClient, dataRoot, expect, login, openSettingGroups, openStack, resultPanel, resultTab, runJob, test, violations } from "./fixtures";
import { E2E_BASE } from "./env";

const here = path.dirname(fileURLToPath(import.meta.url));
const SRC = path.resolve(here, "..", "..", "src");
const inspector = (page: Page) => page.getByRole("complementary", { name: "Inspector" });
// the dense_nuclei preset (`presets.PRESETS`), as the catalog serves it
const DENSE = { threshold: "consensus", threshold_scale: 1, sigma: 0, bg_radius: 0, bg_radius_um: 8, opening: "none", min_size_um3: 50, split_min_distance_um: 1, split_seeds: "distance", attenuation_correction: "none", local_block_um: 0, noise_guard: true, split_flood: "intensity", split_core_fraction: 0.3, extent_local_otsu_um: 3, object_opening: "plane", z_trim: 0.2 };

const sends = (want: Record<string, unknown>) => (r: Request) =>
  r.url().endsWith("/api/preview/quant3d") && Object.entries(want).every(([k, v]) => (r.postDataJSON() as Record<string, unknown>)[k] === v);

test("Explore's preset fills the settings the preview takes, each stays editable, and a change is named", async ({ page }) => {
  test.setTimeout(120_000);
  await login(page);
  await openStack(page, ["dense", "Packed"], "p1.tif");
  const panel = inspector(page);
  await panel.getByRole("combobox", { name: "Change analysis" }).selectOption("quant3d");
  await expect(panel.getByText("Up to date", { exact: true })).toBeVisible({ timeout: 30_000 });
  // the first setting, under the analysis it fills
  const preset = panel.getByRole("combobox", { name: "Preset" });
  await expect(preset).toHaveValue("none");
  const filled = page.waitForRequest(sends(DENSE));
  await preset.selectOption("dense_nuclei");
  await filled;
  // the note says how many of the 17 differ (the change sentence below counts the same), and where it was chosen is one click down
  await expect(panel.getByText(/^It fills 17 settings below, \d+ of them different from the defaults; each stays editable\./)).toBeVisible();
  // the preview's change sentence lands above the settings when it is up to date and moves them down: opened after it,
  // never under a pointer aimed before it
  await expect(panel.getByText("Up to date", { exact: true })).toBeVisible({ timeout: 30_000 });
  await panel.getByText("About this preset").click();
  await expect(panel.getByText(/^Tuned on CellTouch MaCS spheroids \(training and validation volumes\)\.$/)).toBeVisible();
  await expect(panel.getByRole("combobox", { name: "Signal threshold" })).toHaveValue("consensus");
  expect(await violations(page)).toEqual([]);

  // the groups say where the preset moved settings: Image preparation holds the radius it set
  await expect(panel.getByRole("button", { name: /^Image preparation \d+ changed$/ })).toBeVisible();
  await openSettingGroups(panel, "Image preparation");
  const radius = panel.getByLabel("Background correction radius value");
  await expect(radius).toHaveValue("8");
  const edited = page.waitForRequest(sends({ bg_radius_um: 5, threshold: "consensus" }));
  await radius.fill("5");
  await radius.blur();
  await edited;
  await expect(panel.getByText(/Changed since: Background correction radius\./)).toBeVisible();
  await expect(preset).toHaveValue("dense_nuclei");
});

test("the Experiment's preset heads its settings and fills them", async ({ page }) => {
  await login(page, `/experiment?folder=${encodeURIComponent(path.join(dataRoot(), "dense"))}`);
  const heading = page.getByRole("heading", { level: 2, name: "3D network and coverage" });
  await page.getByRole("heading", { level: 2 }).first().waitFor();
  if (!(await heading.count())) {
    await page.getByRole("button", { name: /^Analysis: / }).click();
    await page.getByRole("menuitemradio", { name: /^3D network and coverage/ }).click();
  }
  await expect(heading).toBeVisible();
  const settings = page.getByRole("region", { name: "Settings" }).or(page.locator("section[aria-labelledby='exp-settings']"));
  const preset = settings.getByRole("combobox", { name: "Preset" });
  await preset.selectOption("dense_nuclei");
  await expect(settings.getByRole("combobox", { name: "Signal threshold" })).toHaveValue("consensus");
  await expect(settings.getByText(/It fills 17 settings below(, \d+ of them different from the defaults)?; each stays editable\./)).toBeVisible();
  expect(await violations(page)).toEqual([]);
});

/** The Experiment on the dense folder with the Dense nuclei preset chosen: its settings column, and the preset menu. */
async function experimentWithPreset(page: Page) {
  await login(page, `/experiment?folder=${encodeURIComponent(path.join(dataRoot(), "dense"))}`);
  const heading = page.getByRole("heading", { level: 2, name: "3D network and coverage" });
  await page.getByRole("heading", { level: 2 }).first().waitFor();
  if (!(await heading.count())) {
    await page.getByRole("button", { name: /^Analysis: / }).click();
    await page.getByRole("menuitemradio", { name: /^3D network and coverage/ }).click();
  }
  await expect(heading).toBeVisible();
  const side = page.getByRole("complementary", { name: "Analysis and run" });
  const preset = side.getByRole("combobox", { name: "Preset" });
  await preset.selectOption("dense_nuclei");
  await expect(side.getByRole("combobox", { name: "Signal threshold" })).toHaveValue("consensus");
  await expect(side.getByLabel("Sensitivity value", { exact: true })).toHaveValue("1");
  return { side, preset };
}

/** A stack opened in Explore from its tile (as Finder opens a file), and Experiment again by the top bar. */
const openTileAndReturn = async (page: Page, inExplore?: () => Promise<void>) => {
  await page.locator("[data-tile] [role=button]").first().dblclick();
  await expect(page.getByRole("heading", { level: 1, name: "p1", exact: true })).toBeVisible();
  await inExplore?.();
  await page.getByRole("banner").getByRole("link", { name: "Experiment" }).click();
};

/** Run what is set up, and the job it submits. */
async function submitted(page: Page, side: ReturnType<Page["locator"]>) {
  await expect(side.getByText("Ready to run.")).toBeVisible();
  const posted = page.waitForRequest((r) => r.url().endsWith("/api/jobs") && r.method() === "POST");
  await side.getByRole("button", { name: "Run the experiment" }).click();
  const body = (await posted).postDataJSON() as { kind: string; params: Record<string, unknown> };
  await page.waitForURL(/\/results\?job=/, { timeout: 180_000 });
  return body;
}

test("an Experiment's preset and the values it filled survive a visit to Explore, and the run is submitted with the preset", async ({ page }) => {
  test.setTimeout(240_000);
  const { side, preset } = await experimentWithPreset(page);
  await openTileAndReturn(page);
  // what was chosen is as it was left: Explore had nothing tuned, so it has nothing to put in its place
  await expect(preset).toHaveValue("dense_nuclei");
  await expect(side.getByRole("combobox", { name: "Signal threshold" })).toHaveValue("consensus");
  await expect(side.getByLabel("Sensitivity value", { exact: true })).toHaveValue("1");
  expect(await submitted(page, side)).toMatchObject({ kind: "quant3d", params: { preset: "dense_nuclei", threshold: "consensus", threshold_scale: 1 } });
});

/** In Explore, on what the experiment chose: its preset and the settings it filled are there, and one setting is changed. */
async function changeOneInExplore(page: Page, sensitivity = "1") {
  const panel = inspector(page);
  await expect(panel.getByRole("combobox", { name: "Preset" })).toHaveValue("dense_nuclei");
  await expect(panel.getByRole("combobox", { name: "Signal threshold" })).toHaveValue("consensus");
  const box = panel.getByLabel("Sensitivity value", { exact: true });
  await expect(box).toHaveValue(sensitivity);
  await box.fill("0.8");
  await box.blur();
  await expect(box).toHaveValue("0.8");
  await expect(panel.getByRole("combobox", { name: "Preset" })).toHaveValue("dense_nuclei");
}

/** Back in Experiment, the preset stays with what it filled and the one change is on it, and the run is submitted so. */
async function expectPresetAndChange(page: Page, side: ReturnType<Page["locator"]>) {
  await expect(side.getByRole("combobox", { name: "Preset" })).toHaveValue("dense_nuclei");
  await expect(side.getByRole("combobox", { name: "Signal threshold" })).toHaveValue("consensus");
  await expect(side.getByLabel("Sensitivity value", { exact: true })).toHaveValue("0.8");
  expect(await submitted(page, side)).toMatchObject({ kind: "quant3d", params: { preset: "dense_nuclei", threshold: "consensus", threshold_scale: 0.8 } });
}

test("a setting changed in Explore, on a stack opened from an Experiment's tile, is added to the Experiment's preset, never replaces it", async ({ page }) => {
  test.setTimeout(240_000);
  const { side } = await experimentWithPreset(page);
  // Explore starts from what the experiment chose: its preset and the settings it filled
  await openTileAndReturn(page, () => changeOneInExplore(page));
  await expectPresetAndChange(page, side);
});

test("the same through the top bar's Explore tab, to the stack open there from before", async ({ page }) => {
  test.setTimeout(240_000);
  await login(page);
  await openStack(page, ["dense", "Packed"], "p1.tif");
  const bar = page.getByRole("banner");
  await bar.getByRole("link", { name: "Experiment" }).click();
  await page.getByRole("button", { name: "Fill from dense" }).click();
  await page.getByRole("button", { name: /^Analysis: / }).click();
  await page.getByRole("menuitemradio", { name: /^3D network and coverage/ }).click();
  const side = page.getByRole("complementary", { name: "Analysis and run" });
  await side.getByRole("combobox", { name: "Preset" }).selectOption("dense_nuclei");
  await expect(side.getByRole("combobox", { name: "Signal threshold" })).toHaveValue("consensus");
  await expect(side.getByLabel("Sensitivity value", { exact: true })).toHaveValue("1");
  // the same dataset's stack is open in Explore: it starts from what the experiment chose
  await bar.getByRole("link", { name: "Explore" }).click();
  await changeOneInExplore(page);
  await bar.getByRole("link", { name: "Experiment" }).click();
  await expectPresetAndChange(page, side);
});

test("2D coverage takes the preset with its 2D size limit, and None puts the settings back", async ({ page }) => {
  test.setTimeout(120_000);
  await login(page);
  await openStack(page, ["dense2d", "Packed"], "p1.tif");
  const panel = inspector(page);
  await panel.getByRole("combobox", { name: "Change analysis" }).selectOption("quant2d");
  await expect(panel.getByText("Up to date", { exact: true })).toBeVisible({ timeout: 30_000 });
  const preset = panel.getByRole("combobox", { name: "Preset" });
  const filled = page.waitForRequest((r) => r.url().endsWith("/api/preview/quant2d") && (r.postDataJSON() as Record<string, unknown>).min_size_um2 === 16.4);
  await preset.selectOption("dense_nuclei");
  await filled;
  await expect(panel.getByRole("combobox", { name: "Signal threshold" })).toHaveValue("consensus");
  // one row for the size limit in pixels or in µm², in the unit the preset set
  await expect(panel.getByLabel("Ignore specks smaller than value")).toHaveValue("16.4");
  await expect(panel.getByRole("combobox", { name: "Ignore specks smaller than unit" })).toHaveValue("um");
  const back = page.waitForRequest((r) => r.url().endsWith("/api/preview/quant2d") && (r.postDataJSON() as Record<string, unknown>).threshold === "li");
  await preset.selectOption("none");
  await back;
  await expect(panel.getByRole("combobox", { name: "Signal threshold" })).toHaveValue("li");
  await expect(panel.getByText(/Tuned on/)).toHaveCount(0);
});

test("a 2D run with the preset is the command line's, and Methods says how its 2D values were derived", async ({ page }) => {
  test.setTimeout(240_000);
  const input = path.join(dataRoot(), "dense2d");
  const params = { preset: "dense_nuclei", threshold: "consensus", threshold_scale: 1, sigma: 0, bg_radius: 0, bg_radius_um: 8, opening: "none", min_size_um2: 16.4, split_min_distance_um: 1, split_seeds: "distance", local_block_um: 0 };
  const job = await runJob({ kind: "quant2d", label: `E2E preset 2D ${Date.now()}`, input_dir: input, params }, 180_000);
  expect(job.status).toBe("succeeded");
  const cli = mkdtempSync(path.join(E2E_BASE, "cli-preset2d-"));
  const python = process.env.FLUOROSTATS_PYTHON ?? "python3";
  execFileSync(python, ["-m", "fluorostats", "quant2d", "--input", input, "--output", cli, "--preset", "dense_nuclei"], { env: { ...process.env, PYTHONPATH: SRC }, stdio: "pipe" });
  for (const table of ["per_file.csv", "objects.csv"]) expect(readFileSync(path.join(cli, table)), table).toEqual(readFileSync(path.join(job.output_dir, table)));
  await login(page, `/results?job=${job.id}`);
  await resultTab(page, /^Record/).click();
  const panel = resultPanel(page);
  await expect(panel.getByText(/For this analysis, the 2D size limit is the central cross-section of a sphere of the 3D limit's volume \(50 µm³ gives 16\.4 µm²\)/)).toBeVisible();
  await expect(panel.getByText(/objects smaller than 16\.4 µm² were removed/)).toBeVisible();
});

test("a run with the preset is the command line's --preset, and its Record and Methods name it", async ({ page }) => {
  test.setTimeout(240_000);
  const input = path.join(dataRoot(), "dense");
  const job = await runJob({ kind: "quant3d", label: `E2E preset ${Date.now()}`, input_dir: input, params: { preset: "dense_nuclei", ...DENSE } }, 180_000);
  expect(job.status).toBe("succeeded");
  const cli = mkdtempSync(path.join(E2E_BASE, "cli-preset-"));
  const python = process.env.FLUOROSTATS_PYTHON ?? "python3";
  execFileSync(python, ["-m", "fluorostats", "quant3d", "--input", input, "--output", cli, "--preset", "dense_nuclei"], { env: { ...process.env, PYTHONPATH: SRC }, stdio: "pipe" });
  for (const table of ["per_file.csv", "objects.csv"]) expect(readFileSync(path.join(cli, table)), table).toEqual(readFileSync(path.join(job.output_dir, table)));

  await login(page, `/results?job=${job.id}`);
  await resultTab(page, /^Record/).click();
  const panel = resultPanel(page);
  await expect(panel.getByText(/Preset\s*Dense nuclei \(spheroids\)/).first()).toBeVisible();
  await expect(panel.getByText(/Background correction radius\s*8 µm/).first()).toBeVisible();
  await expect(panel.getByText(/Settings were the Dense nuclei \(spheroids\) preset \(.*background correction radius 8 µm.*\), chosen on the CellTouch MaCS training and validation volumes/)).toBeVisible();
  await expect(panel.getByText(/background-corrected \(white top-hat, radius 8 µm in-plane\)/)).toBeVisible();
  await expect(panel.getByText(/objects smaller than 50 µm³ were removed/)).toBeVisible();
});

// Regression: a stack with its pixel size and no z-step took its µm³ size limit at 1 µm per slice while
// Methods said 50 µm³; now the Record says once, in the form's words, what was assumed and the voxels applied
test("on a stack with no z-step, the Record and Methods say the size limit in the voxels it applied", async ({ page }) => {
  test.setTimeout(240_000);
  const job = await runJob({ kind: "quant3d", label: `E2E preset no z-step ${Date.now()}`, input_dir: path.join(dataRoot(), "nozstep"), params: { preset: "dense_nuclei", ...DENSE } }, 180_000);
  expect(job.status).toBe("succeeded");
  await login(page, `/results?job=${job.id}`);
  await resultTab(page, /^Record/).click();
  const panel = resultPanel(page);
  await expect(panel.getByText("1 file with no z-step: “Ignore specks smaller than (volume)”, “Split touching objects” and “Local threshold margin” measured with 1 µm per slice assumed (the 50 µm³ size limit came to 79 voxels)", { exact: false })).toHaveCount(1);
  await expect(panel.getByText(/objects smaller than 79 voxels were removed/)).toBeVisible();
  await expect(panel.getByText(/In one file with no z-step, the settings given in µm \(.*\) were applied with 1 µm per slice assumed/)).toBeVisible();
  await expect(panel.getByText(/objects smaller than 50 µm³ were removed|min_size_um3|split_min_distance_um/)).toHaveCount(0);
});

// Regression: a repeat at Preset None kept every value the preset filled, so it ran the preset again and the
// Sweep tab found nothing it changed; it now runs None's defaults, as the form's menu sets them
test("a run repeated at Preset None runs the defaults, the command line's without --preset", async ({ page }) => {
  test.setTimeout(300_000);
  const input = path.join(dataRoot(), "dense");
  const run = await runJob({ kind: "quant3d", label: `E2E preset sweep ${Date.now()}`, input_dir: input, params: { preset: "dense_nuclei", ...DENSE } }, 180_000);
  expect(run.status).toBe("succeeded");
  const api = await apiClient();
  try {
    const res = await api.post(`/api/jobs/${run.id}/sweep`, { data: { setting: "preset", values: ["none"] } });
    expect(res.status(), await res.text()).toBe(201);
    const [repeat] = (await res.json()) as { id: string; output_dir: string }[];
    await expect.poll(async () => ((await (await api.get(`/api/jobs/${repeat!.id}`)).json()) as { status: string }).status, { timeout: 180_000 }).toBe("succeeded");
    const cli = mkdtempSync(path.join(E2E_BASE, "cli-preset-none-"));
    const python = process.env.FLUOROSTATS_PYTHON ?? "python3";
    execFileSync(python, ["-m", "fluorostats", "quant3d", "--input", input, "--output", cli], { env: { ...process.env, PYTHONPATH: SRC }, stdio: "pipe" });
    expect(readFileSync(path.join(repeat!.output_dir, "per_file.csv"))).toEqual(readFileSync(path.join(cli, "per_file.csv")));
    expect(readFileSync(path.join(repeat!.output_dir, "per_file.csv"))).not.toEqual(readFileSync(path.join(run.output_dir, "per_file.csv")));
  } finally {
    await api.dispose();
  }
  // None counts no objects, and the Sweep tab could not be read ('n_objects'); the objects are compared
  // among the values that counted them, and None is said not to: once, naming the measures
  await login(page, `/results?job=${run.id}`);
  await page.getByRole("tablist", { name: "Result views" }).getByRole("tab", { name: "Sweep", exact: true }).click();
  // of two values, only the preset's counted: said so once, naming the measures, never "finished so far" or a chart still to come
  await expect(page.getByText(/objects counted.* were measured only at Dense nuclei \(spheroids\), so there is nothing to compare\./i)).toHaveCount(1, { timeout: 60_000 });
  await expect(page.getByText(/finished so far|appears once a second value/)).toHaveCount(0);
  await expect(page.getByText(/No chart: only Dense nuclei \(spheroids\) measured it\./).first()).toBeVisible();
  await expect(page.getByText(/could not be read/)).toHaveCount(0);
});
