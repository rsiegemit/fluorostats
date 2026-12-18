// Explore at 150 % and 200 % zoom (a 1440 x 900 window at 960 x 600 and 720 x 450): the settings are in view beside the stage, not
// under a strip of it or behind a scroll: the docks stay on either side down to 640 px wide, so the settings have the window's height.

import type { Locator, Page } from "@playwright/test";
import { expect, image, login, openStack, test, violations } from "./fixtures";

const inspector = (page: Page) => page.getByRole("complementary", { name: "Inspector" });

// the rows each size must show whole without scrolling (the first settings of 3D network and coverage, in order), and the least width
// the image is drawn at: it was 104 px at 200 %, a stage of a rail, an inspector, margins and a depth column with a sliver left over
const ZOOMS = [
  { name: "150 %", width: 960, height: 600, rows: ["Preset", "Channel to measure", "Signal threshold", "Sensitivity"], imageWidth: 300 },
  { name: "200 %", width: 720, height: 450, rows: ["Preset", "Channel to measure"], imageWidth: 200 },
];

for (const zoom of ZOOMS) {
  test(`at ${zoom.name} zoom Explore shows its first settings beside the stage, whole, with no scrolling`, async ({ page }) => {
    test.setTimeout(90_000);
    await page.setViewportSize({ width: zoom.width, height: zoom.height });
    await login(page);
    await openStack(page, ["dense", "Packed"], "p1.tif");
    const panel = inspector(page);
    await panel.getByRole("combobox", { name: "Change analysis" }).selectOption("quant3d");
    await expect(panel.getByText("Up to date", { exact: true })).toBeVisible({ timeout: 30_000 });
    // whole: inside the window and above the foot that stays pinned under the list
    const foot = (await panel.getByRole("button", { name: "Set up the experiment" }).boundingBox())!;
    const whole = async (name: string, locator: Locator) => {
      const box = (await locator.boundingBox())!;
      expect(box, name).not.toBeNull();
      expect(box.y, name).toBeGreaterThanOrEqual(0);
      expect(box.y + box.height, name).toBeLessThanOrEqual(foot.y);
    };
    await whole("Settings", panel.getByText("Settings", { exact: true }));
    for (const row of zoom.rows) await whole(row, panel.getByRole("combobox", { name: row }).or(panel.getByRole("slider", { name: row })));
    // the stage and the inspector are side by side, and the stage keeps its image
    const dock = (await panel.boundingBox())!;
    expect(dock.x).toBeGreaterThan(zoom.width / 3);
    expect(dock.height).toBeGreaterThan(zoom.height * 0.8);
    const picture = (await image(page).boundingBox())!;
    expect(picture.width).toBeGreaterThanOrEqual(zoom.imageWidth);
    expect(picture.x + picture.width).toBeLessThanOrEqual(dock.x);
    expect(await violations(page)).toEqual([]);
  });
}

// a square stack (Live/Dead's) in the same window: the depth column is a strip, so the image takes the stage's width, as far as the
// stage's height lets it (it was 62 % of it, 218 px of 350, beside a column of words), its words under it and none over it
test("at 200 % zoom a square stack's image is at least 80 % of the stage's width, the depth column a strip beside it", async ({ page }) => {
  test.setTimeout(90_000);
  await page.setViewportSize({ width: 720, height: 450 });
  await login(page);
  await openStack(page, ["livedead", "Day1"], "d1_1.tif");
  const picture = image(page);
  await expect(picture).toBeVisible();
  const [box, row] = [(await picture.boundingBox())!, (await picture.locator("xpath=..").boundingBox())!];
  expect(box.width).toBeGreaterThanOrEqual(0.8 * row.width);
  // the strip is the plot alone, from the image's top to its bottom; its words are over the image, not beside it
  const depth = page.getByRole("slider", { name: "Depth" });
  const strip = (await depth.boundingBox())!;
  expect(strip.width).toBeLessThanOrEqual(40);
  expect(Math.abs(strip.y - box.y)).toBeLessThanOrEqual(1);
  expect(Math.abs(strip.height - box.height)).toBeLessThanOrEqual(2);
  expect(strip.x).toBeGreaterThanOrEqual(box.x + box.width);
  // nothing of it is over the image: the plane's words (depth, slice, count) are on the line under it, in the page's ink on its ground,
  // never on a plate over cells that may be bright
  await expect(picture.getByText(/slice \d+/)).toHaveCount(0);
  const words = page.getByText(/^\d[\d,.]* µm · slice \d+/);
  await expect(words).toBeVisible();
  const line = (await words.boundingBox())!;
  expect(line.y).toBeGreaterThanOrEqual(box.y + box.height - 1);
  expect(line.x).toBeGreaterThanOrEqual(box.x);
  // no plate drawn over the image corner: what is at its top right, inside it, is the image itself
  const over = await picture.evaluate((el) => {
    const r = el.getBoundingClientRect();
    return document.elementsFromPoint(r.right - 8, r.top + 8).filter((e) => e !== el && !el.contains(e) && !e.contains(el) && e !== document.body && e !== document.documentElement).map((e) => e.className);
  });
  expect(over.filter((c) => /plate|marker/i.test(String(c)))).toEqual([]);
  expect(await violations(page)).toEqual([]);
});

// Live/Dead's toolbar has a legend row (which ink is live, which dead), so the row under it is shorter: the column of words leaves
// the image 218 px there, the strip 252. The strip wins where it gives a clearly larger image, the line under the image counted.
test("at 200 % zoom Live/Dead's image is a strip's, 250 px and more, with its legend row in the toolbar", async ({ page }) => {
  test.setTimeout(90_000);
  await page.setViewportSize({ width: 720, height: 450 });
  await login(page);
  await openStack(page, ["livedead", "Day1"], "d1_1.tif");
  const panel = inspector(page);
  await panel.getByRole("combobox", { name: "Change analysis" }).selectOption("viability");
  await expect(panel.getByText("Up to date", { exact: true })).toBeVisible({ timeout: 30_000 });
  // the legend row: which ink is a live cell's, which a dead one's
  await expect(page.getByRole("list", { name: "Outline colours" })).toBeVisible();
  const box = (await image(page).boundingBox())!;
  expect(box.width).toBeGreaterThanOrEqual(250);
  const strip = (await page.getByRole("slider", { name: "Depth" }).boundingBox())!;
  expect(strip.width).toBeLessThanOrEqual(40);
  expect(strip.x).toBeGreaterThanOrEqual(box.x + box.width);
  expect(await violations(page)).toEqual([]);
});
