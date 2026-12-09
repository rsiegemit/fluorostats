// Accessibility of the main screens: axe finds no serious or critical violation; menus,
// sheets and the viewer behave for the keyboard; and a 1280 px window at 200 % zoom
// (640 × 400 CSS px) still reaches every dock.

import path from "node:path";
import AxeBuilder from "@axe-core/playwright";
import type { Page } from "@playwright/test";
import { dataRoot, expect, image, login, openStack, runExperimentJob, test } from "./fixtures";

const JOB_TIMEOUT = 120_000;

/** Serious and critical axe violations on the page as it is, as "rule: target" lines; `skip` names rules owned elsewhere. */
async function violations(page: Page, skip: string[] = []): Promise<string[]> {
  const { violations: found } = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"]).disableRules(skip).analyze();
  return found.filter((v) => v.impact === "serious" || v.impact === "critical").flatMap((v) => v.nodes.map((n) => `${v.id}: ${n.target.join(" ")}`));
}

test.describe("axe", () => {
  test("Home, Explore and its sheets have no serious violations", async ({ page }) => {
    await login(page);
    expect(await violations(page)).toEqual([]);
    await openStack(page, ["B"], "b1.tif");
    await expect(page.getByRole("complementary", { name: "Inspector" }).getByText("Up to date", { exact: true })).toBeVisible({ timeout: 30_000 });
    expect(await violations(page)).toEqual([]);
    await page.getByRole("button", { name: "Keyboard shortcuts" }).click();
    await expect(page.getByRole("dialog", { name: "Keyboard" })).toBeVisible();
    expect(await violations(page)).toEqual([]);
  });

  test("Experiment, filled from a folder, has no serious violations", async ({ page }) => {
    await login(page, `/experiment?folder=${encodeURIComponent(path.join(dataRoot(), "experiment"))}`);
    await expect(page.getByRole("region", { name: /^Condition / })).toHaveCount(2);
    expect(await violations(page)).toEqual([]);
  });

  test("Results of a run has no serious violations", async ({ page }) => {
    test.setTimeout(JOB_TIMEOUT + 60_000);
    const id = await runExperimentJob(`E2E axe ${Date.now()}`, JOB_TIMEOUT);
    await login(page, `/results?job=${id}`);
    await expect(page.getByRole("region", { name: "Run" }).locator("header")).toHaveAttribute("data-status", "succeeded", { timeout: JOB_TIMEOUT });
    await expect(page.getByRole("tab", { name: "Summary" })).toBeVisible();
    // the board's chart dots are buttons inside role=img (A11Y-5), being reworked with the board itself
    expect(await violations(page, ["nested-interactive"])).toEqual([]);
  });
});

test.describe("the keyboard", () => {
  test("a menu takes focus, moves with the arrows and type-ahead, and Escape returns to its trigger", async ({ page }) => {
    await login(page);
    await openStack(page, ["B"], "b1.tif");
    const trigger = page.getByRole("region", { name: "Viewer" }).getByRole("button", { name: "More view actions" });
    await trigger.focus();
    await page.keyboard.press("Enter");
    const menu = page.getByRole("menu", { name: "More view actions" });
    const items = menu.locator("[role^='menuitem']:not(:disabled)");
    await expect(items.first()).toBeFocused();
    await page.keyboard.press("ArrowDown");
    await expect(items.nth(1)).toBeFocused();
    await page.keyboard.press("End");
    await expect(items.last()).toBeFocused();
    await page.keyboard.press("Home");
    await expect(items.first()).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(menu).toHaveCount(0);
    await expect(trigger).toBeFocused();
  });

  test("a sheet hands focus back to the button that opened it", async ({ page }) => {
    await login(page);
    const help = page.getByRole("button", { name: "Keyboard shortcuts" });
    await help.focus();
    await page.keyboard.press("Enter");
    await expect(page.getByRole("dialog", { name: "Keyboard" })).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(page.getByRole("dialog", { name: "Keyboard" })).toHaveCount(0);
    await expect(help).toBeFocused();
  });

  test("focus never falls to the page: Set up the experiment, then Fill, each land on the new screen's heading", async ({ page }) => {
    await login(page);
    await openStack(page, ["experiment", "Control"], "c1.tif");
    await page.getByRole("button", { name: "Set up the experiment" }).focus();
    await page.keyboard.press("Enter");
    await expect(page).toHaveURL(/\/experiment$/);
    const fill = page.getByRole("button", { name: "Fill from experiment" });
    await expect(page.getByRole("heading", { level: 1 })).toBeFocused();
    await fill.focus();
    await page.keyboard.press("Enter");
    await expect(page.getByRole("region", { name: /^Condition / })).toHaveCount(2);
    await expect(page.getByRole("heading", { level: 1, name: "Conditions" })).toBeFocused();
  });

  test("letters act only in the viewer, and can be turned off", async ({ page }) => {
    await login(page);
    await openStack(page, ["B"], "b1.tif");
    const mode = page.getByRole("region", { name: "Viewer" }).getByRole("radiogroup", { name: "View mode" });
    await page.locator("body").press("w");
    await expect(mode.getByRole("radio", { name: "Slice" })).toHaveAttribute("aria-checked", "true");
    await image(page).press("w");
    await expect(mode.getByRole("radio", { name: "Side views" })).toHaveAttribute("aria-checked", "true");

    await page.getByRole("button", { name: "Keyboard shortcuts" }).click();
    await page.getByRole("dialog", { name: "Keyboard" }).getByRole("switch", { name: "Single-key shortcuts" }).click();
    await page.keyboard.press("Escape");
    await image(page).press("q");
    await expect(mode.getByRole("radio", { name: "Side views" })).toHaveAttribute("aria-checked", "true");
  });
});

test.describe("at 200 % zoom", () => {
  test.use({ viewport: { width: 640, height: 400 } });

  /** Whether `el`'s box lies inside the window, once scrolled into view. */
  const inWindow = async (page: Page, name: string, el: ReturnType<Page["getByRole"]>) => {
    await el.scrollIntoViewIfNeeded();
    const box = (await el.boundingBox())!;
    expect(box, name).not.toBeNull();
    expect(box.x, name).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width, name).toBeLessThanOrEqual(640);
    expect(box.y + box.height, name).toBeLessThanOrEqual(400);
  };

  test("the top bar and the inspector's Set up the experiment stay reachable", async ({ page }) => {
    await login(page);
    const bar = page.getByRole("banner");
    for (const name of ["Search", "Keyboard shortcuts"]) await inWindow(page, name, bar.getByRole("button", { name }));
    await inWindow(page, "Results", bar.getByRole("link", { name: "Results" }));
    await openStack(page, ["B"], "b1.tif");
    await inWindow(page, "Set up the experiment", page.getByRole("button", { name: "Set up the experiment" }));
    await inWindow(page, "Analysis", page.getByRole("complementary", { name: "Inspector" }).getByRole("combobox", { name: "Analysis" }));
    // nothing wider than the window: no content is clipped off its right edge
    expect(await page.evaluate(() => document.querySelector("main")!.scrollWidth)).toBeLessThanOrEqual(640);
  });

  test("Experiment's conditions and its Run stay reachable, one column that scrolls", async ({ page }) => {
    await login(page, `/experiment?folder=${encodeURIComponent(path.join(dataRoot(), "experiment"))}`);
    await expect(page.getByRole("region", { name: /^Condition / })).toHaveCount(2);
    await inWindow(page, "New condition", page.getByRole("button", { name: "New condition" }));
    await inWindow(page, "Run the experiment", page.getByRole("button", { name: "Run the experiment" }));
    expect(await page.evaluate(() => document.querySelector("main")!.scrollWidth)).toBeLessThanOrEqual(640);
  });
});
