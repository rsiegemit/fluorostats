// A keyboard user's way to Run: a skip link is the page's first stop, a condition's stacks are one Tab stop
// (the arrow keys move among them, Tab leaves), and Explore's rail of stacks is one too.

import path from "node:path";
import type { Page } from "@playwright/test";
import { dataRoot, expect, login, openStack, test } from "./fixtures";

const condition = (page: Page, name: string) => page.getByRole("region", { name: `Condition ${name}` });
const tile = (page: Page, cond: string, name: string) => condition(page, cond).getByRole("button", { name: new RegExp(`^${name}(, extra field)?$`) });
const side = (page: Page) => page.getByRole("complementary", { name: "Analysis and run" });
const experimentFolder = () => `/experiment?folder=${encodeURIComponent(path.join(dataRoot(), "experiment"))}`;

// WebKit, like Safari, tabs to every control only with Option held
const keys = (page: Page) => {
  const alt = page.context().browser()?.browserType().name() === "webkit";
  return { tab: alt ? "Alt+Tab" : "Tab", back: alt ? "Alt+Shift+Tab" : "Shift+Tab" };
};

test("the first Tab stop is a skip link that takes the keyboard to Run", async ({ page }) => {
  await login(page, experimentFolder());
  await expect(tile(page, "Control", "c1")).toBeVisible();
  const run = side(page).getByRole("button", { name: "Run the experiment" });
  await expect(run).toBeEnabled({ timeout: 15_000 });
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  await page.keyboard.press(keys(page).tab);
  const skip = page.getByRole("link", { name: "Skip to Run" });
  await expect(skip).toBeFocused();
  // drawn while it has focus, inside the window
  const box = (await skip.boundingBox())!;
  expect(box.y).toBeGreaterThanOrEqual(0);
  await page.keyboard.press("Enter");
  await expect(run).toBeFocused();
});

test("elsewhere the skip link goes to the workspace's title", async ({ page }) => {
  await login(page, "/results");
  // the link goes to the title once it shows (pressed before, it lands on <main> itself). That it is the first Tab stop is
  // the test above: here, with runs on the server, Results opens the latest and lands focus on its title meanwhile, which
  // moves where a Tab from the page would start
  await expect(page.locator("main").locator("h1, h2").first()).toBeVisible();
  const skip = page.getByRole("link", { name: "Skip to content" });
  await skip.focus();
  await page.keyboard.press("Enter");
  await expect(page.locator("main").locator(":focus")).toHaveCount(1);
});

test("a condition's stacks are one Tab stop: the arrows move among them, Tab leaves and Shift+Tab comes back to the last", async ({ page }) => {
  await login(page, experimentFolder());
  const { tab, back } = keys(page);
  await expect(tile(page, "Control", "c1")).toBeVisible();
  // exactly one tile of a condition takes Tab
  await expect(condition(page, "Control").locator("[data-pick][tabindex='0']")).toHaveCount(1);
  await tile(page, "Control", "c1").focus();
  await page.keyboard.press("ArrowRight");
  await expect(tile(page, "Control", "c2")).toBeFocused();
  await expect(tile(page, "Control", "c2")).toHaveAttribute("tabindex", "0");
  await expect(tile(page, "Control", "c1")).toHaveAttribute("tabindex", "-1");
  await page.keyboard.press("ArrowRight");
  await expect(tile(page, "Control", "c2")).toBeFocused(); // the end stays
  await page.keyboard.press("Home");
  await expect(tile(page, "Control", "c1")).toBeFocused();
  await page.keyboard.press("End");
  await expect(tile(page, "Control", "c2")).toBeFocused();
  // Tab leaves the strip, to what follows it, never into the next tile's controls
  await page.keyboard.press(tab);
  await expect(condition(page, "Control").getByRole("button", { name: /^Add stacks to Control/ })).toBeFocused();
  await page.keyboard.press(back);
  await expect(tile(page, "Control", "c2")).toBeFocused();
});

test("Delete leaves a stack out and the focus stays on a neighbouring tile", async ({ page }) => {
  await login(page, experimentFolder());
  await expect(tile(page, "Treated", "t1")).toBeVisible();
  await tile(page, "Treated", "t1").focus();
  await page.keyboard.press("Delete");
  await expect(tile(page, "Treated", "t1")).toHaveCount(0);
  await expect(tile(page, "Treated", "t2")).toBeFocused();
  await page.keyboard.press("Delete");
  await expect(tile(page, "Treated", "t2")).toHaveCount(0);
  // the last one gone: the focus is on Add, not on the page
  await expect(condition(page, "Treated").getByRole("button", { name: /^Add stacks to Treated/ })).toBeFocused();
});

test("Explore's rail of stacks is one Tab stop, moved among with ↑ and ↓", async ({ page }) => {
  await login(page);
  await openStack(page, ["quant", "Control"], "c1.tif");
  const rail = page.getByRole("navigation", { name: "Stacks" });
  const tiles = rail.getByRole("list").first().getByRole("button");
  await expect(tiles).toHaveCount(2);
  await expect(rail.locator("[data-rail-tile][tabindex='0']")).toHaveCount(1);
  await expect(tiles.first()).toHaveAttribute("tabindex", "0"); // the open stack
  await tiles.first().focus();
  await page.keyboard.press("ArrowDown");
  await expect(tiles.nth(1)).toBeFocused();
  await expect(tiles.nth(1)).toHaveAttribute("tabindex", "0");
  await expect(tiles.first()).toHaveAttribute("tabindex", "-1");
  await page.keyboard.press("Home");
  await expect(tiles.first()).toBeFocused();
});
