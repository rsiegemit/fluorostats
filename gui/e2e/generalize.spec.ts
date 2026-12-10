// Datasets as labs keep them: a flat time course whose conditions are only in its file
// names fills as one condition per time point, every one with the blank beside them and
// no numbered replicate taken for an extra field; and the menus of a sheet that fills the
// window (a blank's, the bulk bar's "Move to") open where every item can be reached.

import path from "node:path";
import type { Locator, Page } from "@playwright/test";
import { dataRoot, expect, login, test } from "./fixtures";

const TIMES = ["4h", "12 h", "24 h", "72 h"];
const condition = (page: Page, name: string) => page.getByRole("region", { name: `Condition ${name}` });
const timecourse = () => `/experiment?folder=${encodeURIComponent(path.join(dataRoot(), "timecourse"))}`;

/** Every part of `el` lies inside the window. */
async function inWindow(page: Page, el: Locator) {
  const box = (await el.boundingBox())!;
  const view = page.viewportSize()!;
  expect(box.y).toBeGreaterThanOrEqual(0);
  expect(box.x).toBeGreaterThanOrEqual(0);
  expect(box.y + box.height).toBeLessThanOrEqual(view.height);
  expect(box.x + box.width).toBeLessThanOrEqual(view.width);
}

for (const viewport of [
  { width: 1440, height: 900 },
  { width: 1280, height: 800 },
]) {
  test.describe(`at ${viewport.width}×${viewport.height}`, () => {
    test.use({ viewport });

    test("a flat time course fills by name, each time point with the blank, and its menus open inside the window", async ({ page }) => {
      await login(page, timecourse());
      for (const name of TIMES) await expect(condition(page, name)).toBeVisible();
      await expect(page.getByRole("region", { name: /^Condition / })).toHaveCount(TIMES.length);
      // numbered replicates are samples: nothing is suggested as an extra field
      await expect(page.getByRole("button", { name: /^Is .* an extra field\?/ })).toHaveCount(0);
      await expect(condition(page, "4h").getByText("2 stacks", { exact: true })).toBeVisible();

      // the last condition's blank: its menu flips up rather than running off the window
      const last = condition(page, "72 h");
      const blank = last.getByRole("button", { name: "Blank of 72 h: Lab Gel no fluoro (1).tif" });
      await blank.scrollIntoViewIfNeeded();
      await blank.click();
      const menu = page.getByRole("dialog", { name: "Blank of 72 h" });
      await expect(menu).toBeVisible();
      await inWindow(page, menu.getByRole("button", { name: "Add another blank…" }));
      await inWindow(page, menu.getByRole("button", { name: "Use this blank for every condition" }));
      await page.keyboard.press("Escape");

      // the bulk bar sits at the foot of the window: "Move to" lists every condition above it
      await last.getByRole("button", { name: "72 h (1)", exact: true }).click();
      const bar = page.getByRole("toolbar", { name: "Selected stacks" });
      await bar.getByRole("button", { name: /^Move to/ }).click();
      const items = page.getByRole("menu", { name: "Move to" }).getByRole("menuitemradio");
      await expect(items).toHaveCount(TIMES.length);
      for (const item of await items.all()) await inWindow(page, item);
    });
  });
}
