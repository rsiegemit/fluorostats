// The settings column as one kind of row and a few labelled groups (design review v0.11, H2 and H3): a label is nearer
// its own control than the one above, the advanced settings fold into groups in a sensible order that keep their values
// and tab order, a size set in pixels or in µm is one row that can never send both, and "Off" says what 0 does.

import type { Page, Request } from "@playwright/test";
import path from "node:path";
import { dataRoot, expect, login, openSettingGroups, openStack, test, violations } from "./fixtures";

const inspector = (page: Page) => page.getByRole("complementary", { name: "Inspector" });
const previewBody = (r: Request) => r.postDataJSON() as Record<string, unknown>;
const isPreview = (r: Request) => r.url().endsWith("/api/preview/quant3d");

async function openDense(page: Page) {
  await login(page);
  await openStack(page, ["dense", "Packed"], "p1.tif");
  const panel = inspector(page);
  await panel.getByRole("combobox", { name: "Change analysis" }).selectOption("quant3d");
  await expect(panel.getByText("Up to date", { exact: true })).toBeVisible({ timeout: 30_000 });
  return panel;
}

test("the advanced settings are in labelled groups of three or more, shut at first, in the order a person works down them", async ({ page }) => {
  test.setTimeout(90_000);
  const panel = await openDense(page);
  const heads = panel.getByRole("button", { name: /^(Image preparation|Threshold|Splitting touching objects|Depth|Object measures|Coverage uniformity|Output|Reading and running)/ });
  // a group of fewer than three settings has no header: its rows are shown (design r2 N2)
  await expect(heads).toHaveText([/^Image preparation/, /^Splitting touching objects/, /^Object measures/, /^Output/, /^Reading and running/]);
  for (const head of await heads.all()) await expect(head).toHaveAttribute("aria-expanded", "false");
  for (const name of ["Local threshold", "Speck removal", "Correct for dimming with depth", "Tiles for coverage uniformity", "Coverage per tile"]) await expect(panel.getByText(name, { exact: true }).first()).toBeVisible();
  // one group alone opens, and holds what belongs with it
  await panel.getByRole("button", { name: /^Splitting touching objects/ }).click();
  await expect(panel.getByRole("combobox", { name: "Split from" })).toBeVisible();
  await expect(panel.getByLabel("Smoothing value")).toHaveCount(0);
  // Tab goes from a group's header into the group, then on to the next header: the order on the page
  await panel.getByRole("button", { name: /^Splitting touching objects/ }).focus();
  await page.keyboard.press("Tab");
  await expect(panel.getByRole("combobox", { name: "Split from" })).toBeFocused();
  // the groups keep what was set while they are shut
  await panel.getByRole("combobox", { name: "Split from" }).selectOption("log");
  await panel.getByRole("button", { name: /^Splitting touching objects/ }).click();
  await expect(panel.getByRole("combobox", { name: "Split from" })).toHaveCount(0);
  await panel.getByRole("button", { name: /^Splitting touching objects/ }).click();
  await expect(panel.getByRole("combobox", { name: "Split from" })).toHaveValue("log");
  await expect(panel.getByLabel("Blob size value")).toBeVisible();
});

// design r2 N3: what only means something beside a switch is under it, indented, while it is on; the tile grid is rows and columns
test("the settings of a switch sit under it while it is on, and the tiles are rows and columns", async ({ page }) => {
  test.setTimeout(90_000);
  const panel = await openDense(page);
  const branches = panel.getByRole("switch", { name: "Measure network branches" });
  const prune = panel.getByRole("switch", { name: "Prune short spurs" });
  await expect(branches).toBeChecked();
  const [a, b] = [await panel.getByText("Measure network branches", { exact: true }).boundingBox(), await panel.getByText("Prune short spurs", { exact: true }).boundingBox()];
  // the next row after the switch, its label indented under the switch's, with no header between
  expect(b!.y).toBeGreaterThan(a!.y);
  expect(b!.y - a!.y).toBeLessThan(80);
  expect(b!.x).toBeGreaterThan(a!.x);
  expect(await panel.getByRole("button", { name: /Prune/ }).count()).toBe(0);
  await expect(panel.getByRole("slider", { name: "Shortest branch kept" })).toBeVisible();
  await branches.click();
  await expect(prune).toHaveCount(0);
  await expect(panel.getByRole("slider", { name: "Shortest branch kept" })).toHaveCount(0);
  // the tiles: two small numbers, sent as the one text the command takes
  const rows = panel.getByRole("textbox", { name: "Tiles for coverage uniformity, rows" });
  const columns = panel.getByRole("textbox", { name: "Tiles for coverage uniformity, columns" });
  await expect(rows).toHaveValue("5");
  await expect(columns).toHaveValue("5");
  const seen = page.waitForRequest((r) => isPreview(r) && previewBody(r).tile_grid === "3,5");
  await rows.fill("3");
  await seen;
  expect(await violations(page)).toEqual([]);
});

test("a label is nearer its own control than the row above, in every kind of row", async ({ page }) => {
  test.setTimeout(90_000);
  const panel = await openDense(page);
  await openSettingGroups(panel);
  // for each menu, field and slider: the gap from its label to its control, against the gap from the row above's control to its label
  const gaps = await panel.evaluate((root) => {
    const out: { label: string; own: number; above: number }[] = [];
    const rows = Array.from(root.querySelectorAll<HTMLElement>("[class*='stack']"));
    rows.forEach((row, i) => {
      const label = row.querySelector<HTMLElement>("label");
      const control = row.querySelector<HTMLElement>("select, input[type=range], input:not([type=range])");
      const prev = rows[i - 1]?.querySelector<HTMLElement>("select, input[type=range]");
      if (!label || !control || !prev || rows[i - 1]!.parentElement !== row.parentElement) return;
      const own = control.getBoundingClientRect().top - label.getBoundingClientRect().bottom;
      const above = label.getBoundingClientRect().top - prev.getBoundingClientRect().bottom;
      out.push({ label: label.textContent ?? "", own, above });
    });
    return out;
  });
  expect(gaps.length).toBeGreaterThan(5);
  // a slider's track box is taller than its line: its own gap is measured to the box, so compare with room to spare
  for (const g of gaps) expect(g.own, `${g.label}: ${g.own} px to its own control, ${g.above} px to the one above`).toBeLessThan(g.above);
  // one kind of row for a menu and a field: the same height, the same left edge as their label
  const edges = await panel.evaluate((root) =>
    // (a slider's unit menu sits by its value, not under its label; the tiles' columns by their rows)
    Array.from(root.querySelectorAll<HTMLElement>("[class*='stack'] select, [class*='stack'] input[class*='text']")).filter((el) => !el.closest("[class*='valueUnit']") && !el.matches("[aria-label$=', columns']")).map((el) => {
      const box = (el.closest("[class*='select']") ?? el).getBoundingClientRect();
      const label = el.closest("[class*='stack']")!.querySelector("label")!.getBoundingClientRect();
      return { height: Math.round(box.height), left: Math.round(box.left - label.left) };
    }),
  );
  expect(new Set(edges.map((e) => e.height)).size).toBe(1);
  expect(new Set(edges.map((e) => e.left)).size).toBe(1);
  expect(await violations(page)).toEqual([]);
});

test("a radius in pixels set beside the preset's µm one is never an error: one row, one unit at a time", async ({ page }) => {
  test.setTimeout(120_000);
  const panel = await openDense(page);
  await panel.getByRole("combobox", { name: "Preset" }).selectOption("dense_nuclei");
  await expect(panel.getByText("Up to date", { exact: true })).toBeVisible({ timeout: 30_000 });
  await openSettingGroups(panel, "Image preparation");
  // one row, in µm, with the unit to choose
  await expect(panel.getByLabel("Background correction radius value")).toHaveValue("8");
  await expect(panel.getByRole("slider", { name: "Background correction radius" })).toHaveCount(1);
  await expect(panel.getByLabel("Uneven background correction value")).toHaveCount(0);
  const seen: Record<string, unknown>[] = [];
  page.on("request", (r) => isPreview(r) && seen.push(previewBody(r)));
  // the stack's pixels are 0.5 µm: 8 µm is 16 px, the same size in the other unit (not the number 8)
  const px = page.waitForRequest((r) => isPreview(r) && previewBody(r).bg_radius === 16);
  await panel.getByRole("combobox", { name: "Background correction radius unit" }).selectOption("px");
  const body = previewBody(await px);
  // pixels in force: the µm radius is cleared, never sent beside it
  expect(body.bg_radius_um ?? 0).toBe(0);
  await expect(panel.getByText("Up to date", { exact: true })).toBeVisible({ timeout: 30_000 });
  await expect(panel.getByText(/Preview failed/)).toHaveCount(0);
  expect(seen.filter((b) => Number(b.bg_radius) > 0 && Number(b.bg_radius_um) > 0)).toEqual([]);
});

test("0 reads Off where it switches a setting off, and a value typed over it is the number", async ({ page }) => {
  test.setTimeout(90_000);
  const panel = await openDense(page);
  await openSettingGroups(panel, "Image preparation");
  const block = panel.getByLabel("Local threshold value");
  await expect(block).toHaveValue("Off");
  // smoothing is on by default: it reads its number
  await expect(panel.getByLabel("Smoothing value")).toHaveValue("1");
  await block.focus();
  await expect(block).toHaveValue("0");
  await block.fill("12");
  await block.blur();
  await expect(block).toHaveValue("12");
  expect(await violations(page)).toEqual([]);
});

test("the splitting group draws the objects by Shape or Signal, and only Signal has a core and a margin; the preset fills them", async ({ page }) => {
  test.setTimeout(120_000);
  const panel = await openDense(page);
  await openSettingGroups(panel, "Splitting touching objects");
  const draw = panel.getByRole("combobox", { name: "Draw objects by" });
  const [core, margin] = [panel.getByLabel("Core size value"), panel.getByLabel("Local threshold margin value")];
  // the way the objects are drawn, how they are smoothed and trimmed are always there; the core and the margin belong to Signal
  await expect(draw).toHaveValue("distance");
  await expect(panel.getByRole("combobox", { name: "Smooth object outlines" })).toHaveValue("none");
  await expect(panel.getByLabel("Trim object tops and bottoms value")).toHaveValue("Off");
  await expect(core).toHaveCount(0);
  await expect(margin).toHaveCount(0);
  await draw.selectOption("intensity");
  await expect(core).toHaveValue("0.3");
  await expect(margin).toHaveValue("Off");
  await draw.selectOption("distance");
  await expect(core).toHaveCount(0);
  await expect(margin).toHaveCount(0);
  // the Dense nuclei preset sets all five
  await panel.getByRole("combobox", { name: "Preset" }).selectOption("dense_nuclei");
  await expect(panel.getByText("Up to date", { exact: true })).toBeVisible({ timeout: 30_000 });
  await openSettingGroups(panel, "Splitting touching objects");
  await expect(draw).toHaveValue("intensity");
  await expect(core).toHaveValue("0.3");
  await expect(margin).toHaveValue("3");
  await expect(panel.getByRole("combobox", { name: "Smooth object outlines" })).toHaveValue("plane");
  await expect(panel.getByLabel("Trim object tops and bottoms value")).toHaveValue("0.2");
});

test("Experiment asks for the control condition where the sentence that asks for it is", async ({ page }) => {
  await login(page, `/experiment?folder=${encodeURIComponent(path.join(dataRoot(), "dense"))}`);
  const ask = page.getByText(/No control condition\. Choose one under Control condition/);
  await expect(ask).toBeVisible();
  const select = page.getByRole("button", { name: /^Control/ }).or(page.getByRole("combobox", { name: /^Control/ })).first();
  await expect(select).toBeVisible();
  // under the sentence, beside its label, on the first screen: not far down the settings column
  const [a, s] = [await ask.boundingBox(), await select.boundingBox()];
  expect(s!.y - (a!.y + a!.height)).toBeLessThan(80);
  expect(s!.y).toBeLessThan(400);
  expect(await violations(page)).toEqual([]);
});
