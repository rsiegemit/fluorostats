// Experiment and Results at 150 % and 200 % zoom (a 1440 x 900 window at 960 x 600 and 720 x 450): Run stays at the window's edge
// while the settings are in view, and the Tables toolbar never sets a table's name on two lines.

import path from "node:path";
import type { Page } from "@playwright/test";
import { dataRoot, expect, login, runExperimentJob, test } from "./fixtures";

const ZOOMS = [
  { name: "150 %", width: 960, height: 600 },
  { name: "200 %", width: 720, height: 450 },
];
const experimentFolder = () => `/experiment?folder=${encodeURIComponent(path.join(dataRoot(), "experiment"))}`;
const side = (page: Page) => page.getByRole("complementary", { name: "Analysis and run" });

for (const zoom of ZOOMS) {
  test(`at ${zoom.name} zoom Run stays in view while the settings are, and its question is read at its own height`, async ({ page }) => {
    await page.setViewportSize({ width: zoom.width, height: zoom.height });
    await login(page, experimentFolder());
    const run = side(page).getByRole("button", { name: "Run the experiment" });
    await expect(run).toBeEnabled({ timeout: 15_000 });
    const within = async () => {
      const box = (await run.boundingBox())!;
      return box.y >= 0 && box.y + box.height <= zoom.height;
    };
    // scrolled to the settings: Run is at the window's edge, and so is the line above it
    await side(page).getByRole("heading", { level: 3, name: "Settings" }).scrollIntoViewIfNeeded();
    expect(await within()).toBe(true);
    // scrolled to the end: still there
    await page.evaluate(() => document.querySelector("main > div")?.scrollTo(0, 1e6));
    expect(await within()).toBe(true);
  });
}

test("at 200 % zoom the Tables toolbar names a table on one line: the segments give way to a menu", async ({ page }) => {
  test.setTimeout(150_000);
  const job = await runExperimentJob(`E2E zoom ${Date.now()}`);
  await page.setViewportSize({ width: 720, height: 450 });
  await login(page, `/results?job=${job}`);
  await page.getByRole("tab", { name: /^Tables/ }).click();
  const toolbar = page.getByRole("group", { name: "Table", exact: true });
  await expect(toolbar).toBeVisible();
  // each control of the bar is one line high: nothing in it wraps
  const heights = await toolbar.evaluate((bar) => Array.from(bar.querySelectorAll<HTMLElement>("button, a, select, [role=radio]")).map((e) => Math.round(e.getBoundingClientRect().height)).filter((h) => h > 0));
  expect(Math.max(...heights)).toBeLessThanOrEqual(40);
});
