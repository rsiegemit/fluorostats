// Analyze: live previews on the open stack, the overlay, and the methods sentence.

import type { Locator, Page } from "@playwright/test";
import { expect, login, openStack, test, waitForApi, image } from "./fixtures";

const inspector = (page: Page) => page.getByRole("complementary", { name: "Inspector" });
const toolbar = (page: Page) => page.getByRole("region", { name: "Viewer" }).getByRole("toolbar", { name: "View" });
/** One result row ("Structures found 2"): its label and value, as one text. */
const stat = (scope: Locator, label: string) => scope.getByText(label, { exact: true }).locator("xpath=..");
const structures = (page: Page) => inspector(page).getByRole("group", { name: "Structures summary" });
/** The four numbers pinned under the analysis's name. */
const readout = (page: Page) => inspector(page).getByLabel("Live results");
const PREVIEW_DONE = /^Up to date$/;

test.beforeEach(async ({ page }) => login(page));

test("Bright regions in a material previews on b1: 2 structures, their share of the gel, the overlay and the methods", async ({ page }) => {
  const preview = waitForApi(page, "/api/preview/domains");
  await openStack(page, ["B"], "b1.tif");
  const panel = inspector(page);
  await expect(panel.getByRole("combobox", { name: "Change analysis" })).toHaveValue("domains");

  // It runs on its own, without pressing anything.
  const body = (await preview).request().postDataJSON() as { path: string };
  expect(body.path).toMatch(/\/B\/b1\.tif$/);
  await expect(panel.getByText(PREVIEW_DONE)).toBeVisible({ timeout: 30_000 });
  await expect(stat(readout(page), "Structures found")).toHaveText(/^Structures found\s*2$/);
  await expect(stat(readout(page), "Share of material volume")).toHaveText(/^Share of material volume\s*\d+(\.\d+)?\s*%$/);
  const share = Number((await stat(readout(page), "Share of material volume").innerText()).match(/([\d.]+)\s*%/)![1]);
  expect(share).toBeGreaterThan(0);
  expect(share).toBeLessThan(100);
  // The Results list below gives the other numbers, not the readout's again.
  await expect(stat(structures(page), "Roundness")).toBeVisible();
  await expect(structures(page).getByText("Structures found", { exact: true })).toHaveCount(0);
  await expect(panel.getByRole("heading", { name: "Each structure" })).toBeVisible();

  // The outlines of what was found join the viewer's tools and toggle, by click or with O.
  const outlines = toolbar(page).getByRole("switch", { name: "Outlines" });
  await expect(outlines).toHaveAttribute("aria-checked", "true");
  await outlines.click();
  await expect(outlines).toHaveAttribute("aria-checked", "false");
  await image(page).press("o");
  await expect(outlines).toHaveAttribute("aria-checked", "true");
  // The depth column beside the image counts what each slice cuts through.
  await expect(page.getByRole("region", { name: "Viewer" }).getByText("Found per depth", { exact: true })).toBeVisible();
  // a six-digit count still fits beside the column's axis, never cut by the inspector (r40 extrusion N-2: "12072 in this slic…")
  const found = page.getByRole("region", { name: "Viewer" }).getByText(/^\d+ found$/);
  const overflow = await found.evaluate((el) => {
    el.textContent = "120720 found";
    const column = el.closest("[class*='column']")!.getBoundingClientRect();
    return el.getBoundingClientRect().right - column.right;
  });
  expect(overflow).toBeLessThanOrEqual(0);

  // The methods sentence states the settings and the version.
  const methods = panel.getByText(/^Regions brighter than the material around them were segmented with fluorostats \S+ using its bright-region analysis\./);
  await expect(methods).toBeVisible();
  // the channel by its dye, or "first channel" when the file names none; never "channel 0"
  await expect(methods).toContainText(/Each z-stack \([^)]+\)/);
  await expect(methods).not.toContainText("channel 0");
  await expect(methods).toContainText("brighter than surroundings by 1.5×");
  await expect(panel.getByRole("button", { name: "Copy methods" })).toBeVisible();

  // The foot with Set up the experiment stays above the structure table's sticky header as it scrolls under it.
  const foot = panel.getByRole("button", { name: "Set up the experiment" }).locator("xpath=../.."); // its tooltip wraps it
  const header = panel.getByRole("columnheader").first();
  const [footZ, headerZ] = [Number(await foot.evaluate((el) => getComputedStyle(el).zIndex)), Number(await header.evaluate((el) => getComputedStyle(el).zIndex))];
  expect(footZ).toBeGreaterThan(headerZ);
});

test("changing Brighter than surroundings by re-runs the preview with the new value", async ({ page }) => {
  await openStack(page, ["B"], "b1.tif");
  const panel = inspector(page);
  await expect(panel.getByText(PREVIEW_DONE)).toBeVisible({ timeout: 30_000 });

  const enrich = panel.getByRole("textbox", { name: "Brighter than surroundings by value" });
  const rerun = page.waitForResponse(
    (r) => r.url().endsWith("/api/preview/domains") && r.ok() && r.request().postDataJSON()?.params?.enrich === 3,
  );
  await enrich.fill("3");
  await enrich.press("Enter");
  await rerun;
  await expect(panel.getByRole("slider", { name: "Brighter than surroundings by" })).toHaveValue("3");
  await expect(panel.getByText(/Regions brighter than the material around them/)).toContainText("brighter than surroundings by 3×");
  await expect(panel.getByText(PREVIEW_DONE)).toBeVisible({ timeout: 30_000 });
  await expect(stat(readout(page), "Structures found")).toHaveText(/^Structures found\s*\d+$/);
  // One sentence says what the change did, with the old and new values.
  await expect(panel.getByText(/^With brighter than surroundings by 3\u202f× instead of 1\.5\u202f×/)).toBeVisible();
});

test("a1, which has no droplets, reports 0 structures", async ({ page }) => {
  await openStack(page, ["A"], "a1.tif");
  await expect(inspector(page).getByText(PREVIEW_DONE)).toBeVisible({ timeout: 30_000 });
  await expect(stat(readout(page), "Structures found")).toHaveText(/^Structures found\s*0$/);
  await expect(inspector(page).getByRole("heading", { name: "Each structure" })).toHaveCount(0);
});

test("Dye penetration with depth on b1 draws the depth profile and reports AUC values", async ({ page }) => {
  await openStack(page, ["B"], "b1.tif");
  const panel = inspector(page);
  const preview = waitForApi(page, "/api/preview/depth");
  await panel.getByRole("combobox", { name: "Change analysis" }).selectOption("depth");
  await preview;
  await expect(panel.getByText(PREVIEW_DONE)).toBeVisible({ timeout: 30_000 });

  // 24 slices, 4.8 µm apart: the last is at 110.4 µm, named as the panel names a depth (three figures: the "0–110 µm" window below)
  // a slider over the slices: its value, and the readout there from the start, say the values in words
  const chart = panel.getByRole("slider", { name: /^Intensity against depth, 24 slices to 110 µm\./ });
  await expect(chart).toBeVisible();
  await expect(chart).toHaveAttribute("aria-valuetext", "No slice read yet");
  await chart.focus();
  await page.keyboard.press("ArrowRight");
  await expect(chart).toHaveAttribute("aria-valuetext", /^[\d.,]+ µm deep, [\d.,−-]+ measured/);
  await expect(panel.getByRole("status").filter({ hasText: / µm deep, / })).toHaveCount(1);
  const auc = panel.getByRole("group", { name: "Area under the normalised curve" });
  // the windows fit the stack (110.4 µm deep): half its depth and its depth in tidy values, never 0–200 µm
  // half the depth to the nearest ten (55.2 µm → 60), the whole depth down to ten (110)
  for (const window of ["0–60 µm", "0–110 µm", "Full depth"]) {
    await expect(stat(auc, window)).toHaveText(new RegExp(`^${window}\\s*\\d[\\d,.]*\\s*µm$`));
  }
  await expect(panel.getByText(/The stack covers only/)).toHaveCount(0);
  await expect(panel.getByText(/^Signal intensity against depth was quantified with fluorostats/)).toBeVisible();
});

test("every setting of every analysis shows its whole label in a 1280 px window, and the picker is named by its word", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await openStack(page, ["livedead", "Day1"], "d1_1.tif");
  const panel = inspector(page);
  // the word it shows is in its name (WCAG 2.5.3), so "click Change" reaches it
  const picker = panel.getByRole("combobox", { name: "Change analysis" });
  // the inspector loads after the stack: its options are read once it shows
  await expect(picker).toBeVisible();
  const ids = await picker.locator("option:not([disabled])").evaluateAll((os) => os.map((o) => (o as HTMLOptionElement).value));
  expect(ids.length).toBeGreaterThan(1);
  for (const id of ids) {
    await picker.selectOption(id);
    const more = panel.getByRole("button", { name: /more settings?,/ });
    if (await more.count()) await more.click();
    // no label of a row or a slider is cut: a long one wraps under itself, inside its box
    // (an inline label has no scroll box of its own in Firefox: its text must lie inside its parent's)
    const cut = await panel.evaluate((root) =>
      Array.from(root.querySelectorAll("label, legend"))
        .filter((el) => {
          if (!(el as HTMLElement).offsetParent) return false;
          const own = getComputedStyle(el).display !== "inline" && (el.scrollWidth > el.clientWidth + 1 || el.scrollHeight > el.clientHeight + 1);
          const r = el.getBoundingClientRect();
          const box = el.parentElement!.getBoundingClientRect();
          return own || r.right > box.right + 1 || r.bottom > box.bottom + 1 || r.left < box.left - 1;
        })
        .map((el) => el.textContent),
    );
    expect(cut, id).toEqual([]);
  }
});
