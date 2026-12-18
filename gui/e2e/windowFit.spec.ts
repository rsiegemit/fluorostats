// Text beside the controls at a laptop window's size is whole, never cut mid-word: the run line's memory beside its button,
// and where the stack sits in a long-named folder (r38 app-real R2 and R3).

import { copyFileSync, mkdirSync, readdirSync, rmSync } from "node:fs";
import { randomUUID } from "node:crypto";
import path from "node:path";
import type { Locator, Page } from "@playwright/test";
import { asDesktopApp, opened } from "./desktopHost";
import { dataRoot, expect, login, openStack, test } from "./fixtures";
import { TOKEN } from "./env";

test.use({ viewport: { width: 1280, height: 800 } });

/** Nothing in the panel's foot is cut: no part's text is wider than its box, and its button is inside the panel. */
async function expectFootWhole(page: Page): Promise<Locator> {
  const inspector = page.getByRole("complementary", { name: "Inspector" });
  const foot = inspector.locator("[class*=foot]");
  await expect(foot.locator("[class*=costRest]")).toBeVisible();
  const cut = await foot
    .locator("*:not(.visually-hidden)")
    .evaluateAll((els) => els.filter((e) => e.scrollWidth > e.clientWidth + 0.5 && e.clientWidth > 0).map((e) => `${e.className}: ${e.textContent}`));
  expect(cut, "parts of the foot that are cut").toEqual([]);
  const [panel, button] = [await inspector.boundingBox(), await foot.getByRole("button", { name: "Set up the experiment" }).boundingBox()];
  expect(button!.x + button!.width).toBeLessThanOrEqual(panel!.x + panel!.width);
  return foot;
}

for (const [width, height] of [[1280, 800], [1100, 750]] as const) {
  test(`the panel's foot shows its count and memory whole at ${width}x${height}, the memory's meaning in its sentence (r38 app-real R2)`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await login(page);
    await openStack(page, ["experiment", "Control"], "c1.tif");
    await expect(page.getByRole("complementary", { name: "Inspector" }).locator("[class*=costRest]")).toHaveText(/^[\d.,]+ (KB|MB|GB) of memory$/);
    const foot = await expectFootWhole(page);
    // what the bare figure is of, for a reader of the screen reader's text and the tooltip
    await expect(foot.locator(".visually-hidden")).toContainText(/this stack needs about [\d.,]+ (KB|MB|GB) of memory/);
  });

  test(`the panel's foot shows a long time estimate whole at ${width}x${height} (r38 app-real R2)`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    // 12.5 minutes a stack remembered from earlier runs: the folder's four stacks make "about 50 minutes", the longest a minutes line says
    await page.addInitScript(() => localStorage.setItem("fluorostats.durations", JSON.stringify({ "run-stack:depth": [750] })));
    await login(page);
    await openStack(page, ["experiment", "Control"], "c1.tif");
    await page.getByRole("complementary", { name: "Inspector" }).getByRole("combobox", { name: "Change analysis" }).selectOption("depth");
    await expect(page.getByRole("complementary", { name: "Inspector" }).locator("[class*=costRest]")).toHaveText(/^about \d+ minutes$/);
    await expectFootWhole(page);
  });
}

test("where a stack sits in a long-named folder and why it is not the first stay whole, the folder's name giving way (r38 app-real R3)", async ({ page }, info) => {
  // a dataset whose first stack is imaged with other channels than the rest opens on the next one, and says so beside its place
  const folder = path.join(dataRoot(), `Fourteen days of the middle regions of the new scans ${info.project.name} ${randomUUID().slice(0, 8)}`);
  const source = path.join(dataRoot(), "addon", "Day1");
  mkdirSync(folder, { recursive: true });
  for (const name of readdirSync(source)) copyFileSync(path.join(source, name), path.join(folder, name));
  try {
    await asDesktopApp(page);
    await page.goto(`/?token=${TOKEN}`);
    await expect(page).toHaveURL(/\/$/);
    await opened(page, folder);
    const tail = page.getByText(/first stack passed over/);
    await expect(tail).toBeVisible();
    const [shown, whole] = await tail.evaluate((el) => [el.clientWidth, el.scrollWidth]);
    expect(shown, "the note is cut").toBeGreaterThanOrEqual(whole);
    await expect(tail).toHaveText(/^ · 2 of 4 · first stack passed over$/);
    // the folder's name is what gave way, and its whole name is on hover
    const name = page.locator("[class*=placeFolder]");
    await expect(name).toHaveAttribute("title", path.basename(folder));
    expect(await name.evaluate((el) => el.scrollWidth > el.clientWidth), "the folder's name is cut").toBe(true);
  } finally {
    await page.goto("about:blank");
    rmSync(folder, { recursive: true, force: true });
  }
});
