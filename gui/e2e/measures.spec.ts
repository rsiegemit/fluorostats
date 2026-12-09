// The opt-in measures in Results: a 3D network run of the Live/Dead fixture with object
// spacing, texture, densities and positions round a centre (the measure picker, the
// Objects view and the rings chart), and a Live/Dead run with live and dead by depth.

import path from "node:path";
import type { Page } from "@playwright/test";
import { dataRoot, expect, login, runJob, test } from "./fixtures";

test.describe.configure({ mode: "default" });

const summary = (page: Page) => page.getByRole("tabpanel", { name: "summary" });

test.describe("a 3D network run with the per-object and texture measures", () => {
  let outputDir = "";
  test.beforeAll(async () => {
    test.setTimeout(150_000);
    const params = { channel: 1, object_spacing: true, texture: true, densities: true, radial_centre: "image" };
    const job = await runJob({ kind: "quant3d", label: `E2E measures ${Date.now()}`, input_dir: path.join(dataRoot(), "livedead"), params });
    expect(job.status).toBe("succeeded");
    outputDir = job.output_dir;
  });

  test.beforeEach(async ({ page }) => {
    await login(page, `/results?path=${encodeURIComponent(outputDir)}`);
    await expect(page.getByRole("region", { name: "Run" }).locator("header")).toContainText("3D network and coverage");
  });

  test("offers spacing, texture and densities in the measure picker, in words", async ({ page }) => {
    const panel = summary(page);
    await panel.getByText(/^Choose measures/).click();
    const picker = panel.getByRole("group", { name: "Measures to chart" });
    const names = ["Nearest-neighbour distance (µm)", "Spacing pattern (Clark–Evans R)", "Mesh size (µm)", "Signal alignment", "Network length per mm³ (µm/mm³)", "Junctions per mm³"];
    for (const name of names) await expect(picker.getByRole("checkbox", { name, exact: true })).toBeVisible();
    // a record of the run is not a measure
    await expect(picker.getByRole("checkbox", { name: /^Imaged volume/ })).toHaveCount(0);
    await picker.getByRole("checkbox", { name: "Spacing pattern (Clark–Evans R)" }).check();
    await expect(panel.getByRole("img", { name: /^Spacing pattern \(Clark–Evans R\)\. Day1: mean .*; Day5: mean/ })).toBeVisible();
  });

  test("shows every object's diameter per condition, and where the objects sit ring by ring", async ({ page }) => {
    const panel = summary(page);
    await expect(panel.getByRole("heading", { name: "Objects", exact: true })).toBeVisible();
    await expect(panel.getByRole("img", { name: /^Object diameter\. Day1: \d+ objects, median [\d.,]+ µm; Day5: \d+ objects/ })).toBeVisible();
    await expect(panel.getByRole("heading", { name: "Where objects sit, inner to outer" })).toBeVisible();
    await expect(panel.getByRole("img", { name: "Share of objects against ring for Day1, Day5" })).toBeVisible();
  });
});

test.describe("a Live/Dead run with live and dead by depth", () => {
  let outputDir = "";
  test.beforeAll(async () => {
    test.setTimeout(150_000);
    const dir = path.join(dataRoot(), "livedead");
    const group = (name: string, stacks: string[]) => ({ name, stacks: stacks.map((s) => ({ label: s, path: path.join(dir, name, `${s}.tif`) })) });
    const manifest = { live_channel: 0, dead_channel: 1, depth_profile: true, groups: [group("Day1", ["d1_1", "d1_2"]), group("Day5", ["d5_1", "d5_2"])] };
    const job = await runJob({ kind: "viability", label: `E2E viability depth ${Date.now()}`, manifest });
    expect(job.status).toBe("succeeded");
    outputDir = job.output_dir;
  });

  test("charts viability against depth per condition, and each stack's own line", async ({ page }) => {
    await login(page, `/results?path=${encodeURIComponent(outputDir)}`);
    const panel = summary(page);
    const section = panel.getByRole("region", { name: "Live and dead by depth" });
    await expect(section.getByRole("img", { name: "Viability against depth for Day1, Day5" })).toBeVisible();
    await section.getByRole("radio", { name: "Dead coverage" }).click();
    await expect(section.getByRole("img", { name: "Dead coverage against depth for Day1, Day5" })).toBeVisible();
    await section.getByRole("radio", { name: "Each stack" }).click();
    await expect(section.getByRole("img", { name: /^Dead coverage against depth for d1_1 \(Day1\), d1_2 \(Day1\), d5_1 \(Day5\), d5_2 \(Day5\)$/ })).toBeVisible();
    await expect(section.getByRole("list", { name: "Legend" }).getByRole("listitem").filter({ hasText: "Day5" })).toContainText("n = 2");
  });
});
