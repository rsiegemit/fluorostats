// Accessibility of what the round-13 review found: small text clears 4.5:1, the Library drawer holds Tab, focus shows
// under forced colours on the table's sort buttons and the chosen figure, the palette's trend and score stay on the
// run on screen and its Tab stays in the field, text spacing (WCAG 1.4.12) keeps the Experiment's Analysis header in
// its column, Undo is said and lands focus, and controls and tables are named apart.

import path from "node:path";
import AxeBuilder from "@axe-core/playwright";
import type { Locator, Page } from "@playwright/test";
import { chooseTable, dataRoot, expect, login, runExperimentJob, test } from "./fixtures";

const JOB_TIMEOUT = 120_000;

/** Serious and critical axe violations on the page as it is, as "rule: target" lines. */
async function violations(page: Page): Promise<string[]> {
  const { violations: found } = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"]).analyze();
  return found.filter((v) => v.impact === "serious" || v.impact === "critical").flatMap((v) => v.nodes.map((n) => `${v.id}: ${n.target.join(" ")}`));
}

/** Whether focusing `target` by the keyboard visibly changes the pixels around it. */
async function focusShows(page: Page, target: Locator, pad = 6): Promise<boolean> {
  // WebKit, like Safari, tabs to every control only with Option held
  const tab = page.context().browser()?.browserType().name() === "webkit" ? "Alt+Tab" : "Tab";
  await target.evaluate((el) => (el as HTMLElement).blur());
  const box = (await target.boundingBox())!;
  const clip = { x: Math.max(0, box.x - pad), y: Math.max(0, box.y - pad), width: box.width + 2 * pad, height: box.height + 2 * pad };
  const before = await page.screenshot({ clip, animations: "disabled" });
  await target.focus();
  await page.keyboard.press(tab);
  await page.keyboard.press(`Shift+${tab}`);
  await expect(target).toBeFocused();
  expect(await target.evaluate((el) => el.matches(":focus-visible"))).toBe(true);
  const after = await page.screenshot({ clip, animations: "disabled" });
  return !before.equals(after);
}

const experiment = () => `/experiment?folder=${encodeURIComponent(path.join(dataRoot(), "experiment"))}`;
const side = (page: Page) => page.getByRole("complementary", { name: "Analysis and run" });
const resultTab = (page: Page, name: RegExp) => page.getByRole("tablist", { name: "Result views" }).getByRole("tab", { name });

async function chooseAnalysis(page: Page, name: string): Promise<void> {
  await side(page).getByRole("button", { name: /^Analysis: / }).click();
  await page.getByRole("menuitemradio", { name }).click();
  await expect(side(page).getByRole("heading", { level: 2, name })).toBeVisible();
}

test.describe("on a run's results", () => {
  // two runs: the one shown is the earlier, so a tool sent to "the latest" would show the other
  let shown = "";
  let latest = "";
  test.beforeAll(async () => {
    test.setTimeout(2 * JOB_TIMEOUT + 60_000);
    shown = await runExperimentJob(`E2E a11y shown ${Date.now()}`, JOB_TIMEOUT);
    latest = await runExperimentJob(`E2E a11y latest ${Date.now()}`, JOB_TIMEOUT);
  });

  async function open(page: Page): Promise<void> {
    await login(page, `/results?job=${shown}`);
    await expect(page.getByRole("region", { name: "Run" }).locator("header")).toHaveAttribute("data-status", "succeeded", { timeout: JOB_TIMEOUT });
  }

  test("the Tables tab has no serious violation, its small notes included, and its scroller is named in words", async ({ page }) => {
    await open(page);
    await resultTab(page, /^Tables/).click();
    await chooseTable(page, "Comparisons");
    const scroller = page.getByRole("region", { name: /table$/ });
    await expect(scroller).toBeVisible();
    // the table chooser's words, never the file's path
    await expect(scroller).not.toHaveAccessibleName(/\.csv|\//);
    expect(await violations(page)).toEqual([]);
  });

  test("every table on the Summary is named, so a screen reader's list of tables tells them apart", async ({ page }) => {
    await open(page);
    await expect(page.getByRole("tab", { name: "Summary" })).toBeVisible();
    await expect(page.locator("table").first()).toBeAttached();
    const unnamed = await page.locator("table").evaluateAll((ts) => ts.filter((t) => !t.querySelector("caption") && !t.getAttribute("aria-label") && !t.getAttribute("aria-labelledby")).length);
    expect(unnamed).toBe(0);
  });

  test.describe("under forced colours", () => {
    test.beforeEach(({ page }) => page.emulateMedia({ forcedColors: "active" }));

    test("focus shows on the table's column-header sort buttons", async ({ page }) => {
      await open(page);
      await resultTab(page, /^Tables/).click();
      const sort = page.getByRole("columnheader").first().getByRole("button");
      await expect(sort).toBeVisible();
      expect(await focusShows(page, sort)).toBe(true);
    });

    test("the chosen figure keeps a mark", async ({ page }) => {
      await open(page);
      await resultTab(page, /^Figures/).click();
      const chosen = page.getByRole("navigation", { name: "Figures" }).locator("[aria-current='true']");
      await expect(chosen).toBeVisible();
      expect(await chosen.evaluate((el) => getComputedStyle(el).outlineStyle)).toBe("solid");
    });
  });

  test("the palette's trend and score stay on the run on screen, and say so", async ({ page }) => {
    for (const [tool, param] of [
      ["Test a trend", "trend=1"],
      ["Score against ground truth", "score=1"],
    ] as const) {
      await open(page);
      // the shortcut listener is live once the shell has rendered
      await expect(page.getByRole("banner").getByRole("button", { name: "Keyboard shortcuts" })).toBeVisible();
      await page.keyboard.press("ControlOrMeta+k");
      const palette = page.getByRole("dialog", { name: "Command palette" });
      await expect(palette).toBeVisible();
      await palette.getByRole("combobox").fill(tool);
      const option = palette.getByRole("option", { name: new RegExp(`^${tool}…`) });
      await expect(option).toContainText("this run");
      await option.click();
      await expect(page).toHaveURL(new RegExp(`job=${shown}.*${param}`));
      expect(page.url()).not.toContain(latest);
    }
  });
});

test("the Library drawer is modal: Tab and Shift+Tab stay inside it", async ({ page }) => {
  await login(page);
  await page.keyboard.press("ControlOrMeta+o");
  const library = page.getByRole("dialog", { name: "Library" });
  await expect(library).toBeVisible();
  await expect(library).toHaveAttribute("aria-modal", "true");
  await expect.poll(() => library.evaluate((el) => el.contains(document.activeElement))).toBe(true);
  for (const key of ["Tab", "Shift+Tab"])
    for (let i = 0; i < 25; i++) {
      await page.keyboard.press(key);
      expect(await library.evaluate((el) => el.contains(document.activeElement)), `${key} ×${i + 1}`).toBe(true);
    }
});

test("the palette's Tab keeps focus in its search field, which shows it", async ({ page }) => {
  await login(page);
  await page.keyboard.press("ControlOrMeta+k");
  const field = page.getByRole("dialog", { name: "Command palette" }).getByRole("combobox");
  await expect(field).toBeFocused();
  for (const key of ["Tab", "Tab", "Shift+Tab", "Tab"]) {
    await page.keyboard.press(key);
    await expect(field).toBeFocused();
  }
  // the field's row is underlined in the focus colour
  expect(await field.evaluate((el) => getComputedStyle(el.parentElement!).boxShadow)).not.toBe("none");
});

test.describe("Experiment", () => {
  // a 1280 × 800 window: the compact tiles of the depth analysis
  test.use({ viewport: { width: 1280, height: 800 } });

  test("the depth analysis has no serious violation: its field notes' contrast and its tiles' targets", async ({ page }) => {
    await login(page, experiment());
    await expect(page.getByRole("region", { name: /^Condition / })).toHaveCount(2);
    await chooseAnalysis(page, "Dye penetration with depth");
    expect(await violations(page)).toEqual([]);
  });

  test("under WCAG 1.4.12 text spacing the Analysis header stays inside its column", async ({ page }) => {
    await login(page, experiment());
    await expect(page.getByRole("region", { name: /^Condition / })).toHaveCount(2);
    await page.addStyleTag({ content: "* { line-height: 1.5 !important; letter-spacing: 0.12em !important; word-spacing: 0.16em !important; } p { margin-bottom: 2em !important; }" });
    const head = side(page).getByRole("region", { name: "Analysis" });
    const change = head.getByRole("button", { name: /^Analysis: / });
    await expect(change).toBeVisible();
    const column = (await side(page).boundingBox())!;
    const button = (await change.boundingBox())!;
    expect(button.x + button.width).toBeLessThanOrEqual(column.x + column.width + 0.5);
    expect(await head.evaluate((el) => el.scrollWidth <= el.clientWidth + 1)).toBe(true);
  });

  test("the analysis menu keeps one that does not fit in the arrow order, heard as unavailable", async ({ page }) => {
    await login(page, experiment());
    await expect(page.getByRole("region", { name: /^Condition / })).toHaveCount(2);
    await side(page).getByRole("button", { name: /^Analysis: / }).click();
    const unfit = page.getByRole("menuitemradio", { name: /\(needs 2D images\)$/ });
    await expect(unfit).toHaveAttribute("aria-disabled", "true");
    const items = page.getByRole("menu", { name: "Analysis" }).getByRole("menuitemradio");
    for (let i = 0; i < (await items.count()) && !(await unfit.evaluate((el) => el === document.activeElement)); i++) await page.keyboard.press("ArrowDown");
    await expect(unfit).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(page.getByRole("menu", { name: "Analysis" })).toBeVisible();
  });

  test("a tile names its menu key, and Undo of a leave out is said and lands on the stack that came back", async ({ page }) => {
    await login(page, experiment());
    const condition = page.getByRole("region", { name: /^Condition / }).first();
    const tile = condition.locator("[data-stack] [role='button']").first();
    await expect(tile).toHaveAttribute("aria-keyshortcuts", /Shift\+F10/);
    await expect(tile).toHaveAttribute("title", /Shift\+F10/);
    const name = (await tile.getAttribute("aria-label"))!;
    await tile.focus();
    await page.keyboard.press("Shift+F10");
    const menu = page.getByRole("menu", { name: `Actions for ${name}` });
    await expect(menu).toBeVisible();
    await page.keyboard.press("Escape");
    await tile.hover();
    await page.getByRole("button", { name: `Leave out ${name}` }).click();
    const undo = page.getByRole("button", { name: "Undo", exact: true });
    await undo.focus();
    await page.keyboard.press("Enter");
    await expect(page.getByText(`Undone: ${name} left out`)).toBeAttached();
    await expect(condition.getByRole("button", { name, exact: true })).toBeFocused();
  });

  test("Save in: the data note describes the button it warns about", async ({ page }) => {
    await login(page, experiment());
    await side(page).getByRole("radiogroup", { name: "Save results in" }).getByRole("radio", { name: "A folder…" }).click();
    const picker = side(page).getByRole("group", { name: "Save results in" });
    await picker.getByRole("listbox", { name: "Folders FluoroStats may read" }).getByRole("option", { name: /^data/ }).dblclick();
    await expect(picker.getByRole("note")).toBeVisible();
    await expect(picker.getByRole("button", { name: "Save in “data”" })).toHaveAccessibleDescription(/^“data” holds .+: FluoroStats asks before writing into it\.$/);
  });
});

test("Settings names each Copy path button by its folder", async ({ page }) => {
  await login(page);
  await page.keyboard.press("ControlOrMeta+,");
  const settings = page.getByRole("dialog", { name: "Settings" });
  await expect(settings).toBeVisible();
  const names = await settings.getByRole("button", { name: /^Copy path/ }).evaluateAll((bs) => bs.map((b) => b.getAttribute("aria-label")));
  expect(names.length).toBeGreaterThan(1);
  expect(new Set(names).size).toBe(names.length);
});
