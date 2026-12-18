// The help of the setting the keyboard is on: said in a line of constant height at the foot of the
// settings panel, never in a tooltip over the rows above, and never moving a row.

import type { Locator, Page } from "@playwright/test";
import path from "node:path";
import { dataRoot, expect, login, openStack, test, violations } from "./fixtures";

const inspector = (page: Page) => page.getByRole("complementary", { name: "Inspector" });
const line = (page: Page) => inspector(page).locator("[data-focus-help]");

/** The keyboard on `from`, then Tab to `to`; again when the screen was drawn anew in between (the stacks arriving) and took the
    focus with it, which WebKit showed by Tabbing on from the top of the page. */
async function tabTo(page: Page, from: Locator, to: Locator) {
  await expect(async () => {
    await from.focus();
    await page.keyboard.press("Tab");
    await expect(to).toBeFocused({ timeout: 1_500 });
  }).toPass({ timeout: 20_000 });
}

async function openDense(page: Page) {
  await login(page);
  await openStack(page, ["dense", "Packed"], "p1.tif");
  const panel = inspector(page);
  await panel.getByRole("combobox", { name: "Change analysis" }).selectOption("quant3d");
  await expect(panel.getByText("Up to date", { exact: true })).toBeVisible({ timeout: 30_000 });
  return panel;
}

test("Tab onto a setting says its help in the line at the panel's foot, which keeps its height and moves no row", async ({ page }) => {
  test.setTimeout(90_000);
  const panel = await openDense(page);
  const channel = panel.getByRole("combobox", { name: "Channel to measure" });
  const threshold = panel.getByRole("combobox", { name: "Signal threshold" });
  const before = { line: await line(page).boundingBox(), threshold: await threshold.boundingBox() };
  await tabTo(page, channel, threshold);
  const help = (await threshold.getAttribute("aria-describedby"))!;
  const said = (await page.locator(`[id="${help.split(" ")[0]}"]`).textContent())!.trim();
  await expect(line(page)).toHaveText(said);
  // a line of constant height, and no row moved for it; no tooltip over the rows above
  const after = { line: await line(page).boundingBox(), threshold: await threshold.boundingBox() };
  expect(after.line!.height).toBe(before.line!.height);
  expect(after.threshold!.y).toBe(before.threshold!.y);
  await expect(page.getByRole("tooltip")).toHaveCount(0);
  // it is said once: the line is hidden from assistive technology, the control carries the description
  await expect(line(page)).toHaveAttribute("aria-hidden", "true");
  // focus away from the setting clears it
  await threshold.evaluate((el) => (el as HTMLElement).blur());
  await expect(line(page)).toBeEmpty();
  expect(await violations(page)).toEqual([]);
});

test("the pointer's press on a setting does not fill the line: the tooltip on the label stays the pointer's", async ({ page }) => {
  test.setTimeout(90_000);
  const panel = await openDense(page);
  await panel.getByRole("combobox", { name: "Signal threshold" }).click();
  await page.keyboard.press("Escape");
  await expect(line(page)).toBeEmpty();
});

// The Experiment column pins its foot (the readiness line and Run): the help line sits above it in a window that holds both, and
// where the column scrolls as one (under 1000 px wide) the help is a tooltip again, never a line at the end of a long page.
for (const [width, shows] of [[1280, "the line"], [900, "not in a line"]] as const) {
  test(`Experiment at ${width} px wide: the keyboard's help is ${shows}`, async ({ page }) => {
    test.setTimeout(90_000);
    await page.setViewportSize({ width, height: 800 });
    await login(page, `/experiment?folder=${encodeURIComponent(path.join(dataRoot(), "experiment"))}`);
    const side = page.getByRole("complementary", { name: "Analysis and run" });
    await expect(side.getByText("Ready to run.")).toBeVisible();
    await tabTo(page, side.getByRole("combobox", { name: "Signal channel" }), side.getByRole("combobox", { name: "Sample surface" }));
    if (width === 1280) {
      await expect(side.locator("[data-focus-help]")).not.toBeEmpty();
      await expect(page.getByRole("tooltip")).toHaveCount(0);
    } else {
      // no line to speak in (it would sit at the end of the page): the help is the tooltip, as before the line existed
      await expect(side.locator("[data-focus-help]")).toBeHidden();
    }
    expect(await violations(page)).toEqual([]);
  });
}
