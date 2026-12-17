// The help of the setting the keyboard is on: said in a line of constant height at the foot of the
// settings panel, never in a tooltip over the rows above, and never moving a row.

import type { Page } from "@playwright/test";
import { expect, login, openStack, test, violations } from "./fixtures";

const inspector = (page: Page) => page.getByRole("complementary", { name: "Inspector" });
const line = (page: Page) => inspector(page).locator("[data-focus-help]");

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
  await channel.focus();
  await page.keyboard.press("Tab");
  await expect(threshold).toBeFocused();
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
