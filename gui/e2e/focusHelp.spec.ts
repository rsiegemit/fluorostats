// The help of the setting the keyboard is on: said, whole, in a line over the foot of the settings panel, never in a tooltip
// over the rows above, and never moving a row.

import type { Page } from "@playwright/test";
import path from "node:path";
import { dataRoot, expect, login, openSettingGroups, openStack, test, violations } from "./fixtures";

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

test("Tab onto a setting says its name and help in the line over the panel's foot, which takes no room until then and moves no row", async ({ page }) => {
  test.setTimeout(90_000);
  const panel = await openDense(page);
  const channel = panel.getByRole("combobox", { name: "Channel to measure" });
  const threshold = panel.getByRole("combobox", { name: "Signal threshold" });
  // nothing has the focus: the line is empty and no taller than nothing
  expect((await line(page).boundingBox())?.height ?? 0).toBe(0);
  const before = await threshold.boundingBox();
  await channel.focus();
  await page.keyboard.press("Tab");
  await expect(threshold).toBeFocused();
  const help = (await threshold.getAttribute("aria-describedby"))!;
  const said = (await page.locator(`[id="${help.split(" ")[0]}"]`).textContent())!.trim();
  await expect(line(page)).toHaveText(`Signal threshold ${said}`);
  // no row moved for it, the setting in focus is whole and above the line, and no tooltip covers the rows above
  const after = await threshold.boundingBox();
  expect(after!.y).toBe(before!.y);
  const lineBox = (await line(page).boundingBox())!;
  expect(lineBox.height).toBeGreaterThan(0);
  expect(after!.y + after!.height).toBeLessThanOrEqual(lineBox.y + 1);
  await expect(page.getByRole("tooltip")).toHaveCount(0);
  // it is said once: the line is hidden from assistive technology, the control carries the description
  await expect(line(page)).toHaveAttribute("aria-hidden", "true");
  // focus away from the setting clears it, and the line takes its room back
  await threshold.evaluate((el) => (el as HTMLElement).blur());
  await expect(line(page)).toBeEmpty();
  expect((await line(page).boundingBox())?.height ?? 0).toBe(0);
  expect(await violations(page)).toEqual([]);
});

// the catalog's helps run to 380 characters (a switch's, a radius's): the line is as tall as its sentence, never a cut one
test("the help of every setting of Live/Dead is whole in the line when the keyboard reaches it, and the setting stays in view", async ({ page }) => {
  test.setTimeout(120_000);
  await login(page);
  await openStack(page, ["livedead", "Day1"], "d1_1.tif");
  const panel = inspector(page);
  const picker = panel.getByRole("combobox", { name: "Change analysis" });
  await picker.selectOption("viability");
  await expect(panel.getByText("Up to date", { exact: true })).toBeVisible({ timeout: 30_000 });
  await openSettingGroups(panel);
  await picker.focus();
  const stops: { name: string | null; cut: boolean; hidden: boolean; said: number }[] = [];
  for (let i = 0; i < 80; i++) {
    await page.keyboard.press("Tab");
    const stop = await panel.evaluate((root) => {
      const el = document.activeElement as HTMLElement;
      if (!root.contains(el)) return null;
      const note = root.querySelector("[data-focus-help]") as HTMLElement;
      const said = (note.textContent ?? "").trim().length;
      const box = el.getBoundingClientRect();
      const lineBox = note.getBoundingClientRect();
      return {
        name: el.getAttribute("aria-label") ?? el.id,
        said,
        // cut: the text does not fit its box (a clamp, or a fixed height)
        cut: note.scrollHeight > note.clientHeight + 1,
        // hidden: the focused control lies under the line, out of the list's view
        hidden: said > 0 && box.bottom > lineBox.top + 1,
      };
    });
    if (!stop) break;
    if (stop.said > 0) stops.push(stop);
  }
  // most settings carry a help, and a long one among them: the check had something to find
  expect(stops.length).toBeGreaterThan(10);
  expect(Math.max(...stops.map((st) => st.said))).toBeGreaterThan(200);
  expect(stops.filter((st) => st.cut || st.hidden)).toEqual([]);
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
    await side.getByRole("combobox", { name: "Signal channel" }).focus();
    await page.keyboard.press("Tab");
    await expect(side.getByRole("combobox", { name: "Sample surface" })).toBeFocused();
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
