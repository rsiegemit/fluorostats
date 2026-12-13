// Accessibility of the main screens: axe finds no serious or critical violation; menus,
// sheets and the viewer behave for the keyboard; and a 1280 px window at 200 % zoom
// (640 × 400 CSS px) still reaches every dock.

import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import AxeBuilder from "@axe-core/playwright";
import type { Locator, Page } from "@playwright/test";
import { TAB_CONTROLS } from "../src/lib/webkitTab";
import { dataRoot, expect, experimentManifest, fileRow, image, libraryList, login, openStack, runExperimentJob, runJob, test } from "./fixtures";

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
    await expect(page.getByRole("dialog", { name: "Keyboard shortcuts" })).toBeVisible();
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
    expect(await violations(page)).toEqual([]);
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
    await expect(page.getByRole("dialog", { name: "Keyboard shortcuts" })).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(page.getByRole("dialog", { name: "Keyboard shortcuts" })).toHaveCount(0);
    await expect(help).toBeFocused();
  });

  test("focus never falls to the page: Set up the experiment, which fills it, lands on the conditions' heading", async ({ page }) => {
    await login(page);
    await openStack(page, ["experiment", "Control"], "c1.tif");
    await page.getByRole("button", { name: "Set up the experiment" }).focus();
    await page.keyboard.press("Enter");
    await expect(page).toHaveURL(/\/experiment$/);
    // the button sets the experiment up: filled from the open dataset (r13 walk-1 M-g), focus on its heading
    await expect(page.getByRole("region", { name: /^Condition / })).toHaveCount(2);
    await expect(page.getByRole("heading", { level: 1, name: "Conditions" })).toBeFocused();
  });

  test("focus never falls to the page: Fill from the start line lands on the conditions' heading", async ({ page }) => {
    await login(page);
    await openStack(page, ["experiment", "Control"], "c1.tif");
    await page.getByRole("banner").getByRole("link", { name: "Experiment" }).click();
    const fill = page.getByRole("button", { name: "Fill from experiment" });
    await fill.focus();
    await page.keyboard.press("Enter");
    await expect(page.getByRole("region", { name: /^Condition / })).toHaveCount(2);
    await expect(page.getByRole("heading", { level: 1, name: "Conditions" })).toBeFocused();
  });

  test("focus never falls to the page: a stack opened from the Library or the palette lands on its image", async ({ page }) => {
    await login(page);
    await page.keyboard.press("ControlOrMeta+o");
    await expect(page.getByRole("dialog", { name: "Library" })).toBeVisible();
    await fileRow(libraryList(page, "data"), "B").dblclick();
    await fileRow(libraryList(page, "B"), "b1.tif").focus();
    await page.keyboard.press("Enter");
    await expect(page.getByRole("dialog", { name: "Library" })).toHaveCount(0);
    const image = page.locator("[aria-roledescription='image']");
    await expect(image).toHaveAccessibleName(/^b1\.tif\./);
    await expect(image).toBeFocused();
    // the palette's stacks do the same
    await page.keyboard.press("ControlOrMeta+k");
    const palette = page.getByRole("dialog", { name: "Command palette" });
    await palette.getByRole("combobox").fill("b2");
    await palette.getByRole("option", { name: /b2\.tif/ }).first().click();
    await expect(image).toHaveAccessibleName(/^b2\.tif\./);
    await expect(image).toBeFocused();
  });

  test("plain Tab, without Option, reaches Home's controls in every engine (WebKit, the desktop app's, included)", async ({ page }) => {
    await login(page);
    const open = page.getByRole("button", { name: "Open a folder…" });
    await expect(open).toBeVisible();
    const reached = new Set<string>();
    for (let i = 0; i < 30 && !(await open.evaluate((el) => el === document.activeElement)); i++) {
      await page.keyboard.press("Tab");
      reached.add(await page.evaluate(() => document.activeElement?.getAttribute("aria-label") ?? document.activeElement?.textContent?.trim() ?? ""));
    }
    await expect(open).toBeFocused();
    // the top bar's tools are on the way: Search and the keyboard shortcuts
    expect([...reached].some((n) => /Search/.test(n))).toBe(true);
  });

  test("letters act only in the viewer, and can be turned off", async ({ page }) => {
    await login(page);
    await openStack(page, ["B"], "b1.tif");
    const mode = page.getByRole("region", { name: "Viewer" }).getByRole("radiogroup", { name: "View mode" });
    // the opened stack's image has focus: leave it, so the letter is typed outside the viewer
    await expect(image(page)).toBeFocused();
    await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
    await page.locator("body").press("w");
    await expect(mode.getByRole("radio", { name: "Slice" })).toHaveAttribute("aria-checked", "true");
    await image(page).press("w");
    await expect(mode.getByRole("radio", { name: "Side views" })).toHaveAttribute("aria-checked", "true");

    await page.getByRole("button", { name: "Keyboard shortcuts" }).click();
    await page.getByRole("dialog", { name: "Keyboard shortcuts" }).getByRole("switch", { name: "Single-key shortcuts" }).click();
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
    await inWindow(page, "Analysis", page.getByRole("complementary", { name: "Inspector" }).getByRole("combobox", { name: "Change analysis" }));
    // nothing wider than the window once the stack has laid out: no content is clipped off its right edge
    await expect.poll(() => page.evaluate(() => document.querySelector("main")!.scrollWidth)).toBeLessThanOrEqual(640);
  });

  test("Experiment's conditions and its Run stay reachable, one column that scrolls", async ({ page }) => {
    await login(page, `/experiment?folder=${encodeURIComponent(path.join(dataRoot(), "experiment"))}`);
    await expect(page.getByRole("region", { name: /^Condition / })).toHaveCount(2);
    await inWindow(page, "New condition", page.getByRole("button", { name: "New condition" }));
    await inWindow(page, "Run the experiment", page.getByRole("button", { name: "Run the experiment" }));
    expect(await page.evaluate(() => document.querySelector("main")!.scrollWidth)).toBeLessThanOrEqual(640);
  });
});

/** Whether focusing `target` by the keyboard visibly changes the pixels around it. */
async function focusShows(page: Page, target: Locator, pad = 6): Promise<boolean> {
  // WebKit, like Safari, tabs to every control only with Option held
  const tab = page.context().browser()?.browserType().name() === "webkit" ? "Alt+Tab" : "Tab";
  await target.evaluate((el) => (el as HTMLElement).blur());
  const box = (await target.boundingBox())!;
  const clip = { x: Math.max(0, box.x - pad), y: Math.max(0, box.y - pad), width: box.width + 2 * pad, height: box.height + 2 * pad };
  const before = await page.screenshot({ clip, animations: "disabled" });
  // there by the keyboard (Tab off it and back), so it is keyboard focus (:focus-visible) in every engine
  await target.focus();
  await page.keyboard.press(tab);
  await page.keyboard.press(`Shift+${tab}`);
  await expect(target).toBeFocused();
  expect(await target.evaluate((el) => el.matches(":focus-visible"))).toBe(true);
  const after = await page.screenshot({ clip, animations: "disabled" });
  return !before.equals(after);
}

test.describe("focus shows", () => {
  test("on the image stage, drawn over the picture", async ({ page }) => {
    await login(page);
    await openStack(page, ["B"], "b1.tif");
    await expect(page.getByRole("complementary", { name: "Inspector" }).getByText("Up to date", { exact: true })).toBeVisible({ timeout: 30_000 });
    expect(await focusShows(page, image(page), 0)).toBe(true);
  });

  test("on the chosen segment under forced colours, apart from its selected edge", async ({ page }) => {
    await page.emulateMedia({ forcedColors: "active" });
    await login(page);
    await openStack(page, ["B"], "b1.tif");
    const slice = page.getByRole("region", { name: "Viewer" }).getByRole("radiogroup", { name: "View mode" }).getByRole("radio", { name: "Slice" });
    await expect(slice).toHaveAttribute("aria-checked", "true");
    expect(await focusShows(page, slice)).toBe(true);
  });

  test("on native checkboxes, in WebKit too: the Tables tab's Columns list", async ({ page }) => {
    test.setTimeout(JOB_TIMEOUT + 60_000);
    const id = await runExperimentJob(`E2E checkbox focus ${Date.now()}`, JOB_TIMEOUT);
    await login(page, `/results?job=${id}`);
    await page.getByRole("tablist", { name: "Result views" }).getByRole("tab", { name: /^Tables/ }).click();
    await page.getByRole("button", { name: /^Columns/ }).click();
    const box = page.getByRole("dialog", { name: "Choose columns" }).getByRole("checkbox").first();
    await expect(box).toBeVisible();
    expect(await focusShows(page, box)).toBe(true);
    // an outline, which WebKit paints on a native control where it ignores a shadow
    expect(await box.evaluate((el) => getComputedStyle(el).outlineStyle)).toBe("solid");
    // plain Tab, without Option, walks from one box to the next in every engine (WebKit, the desktop app's, included)
    const boxes = page.getByRole("dialog", { name: "Choose columns" }).getByRole("checkbox");
    await boxes.first().focus();
    await page.keyboard.press("Tab");
    await expect(boxes.nth(1)).toBeFocused();
  });
});

test.describe("plain Tab in a chooser (WebKit, the desktop app's, included)", () => {
  test("reaches every control of the blank chooser, then past its last closes it back to its trigger", async ({ page }) => {
    await login(page, `/experiment?folder=${encodeURIComponent(path.join(dataRoot(), "experiment"))}`);
    const trigger = page.getByRole("region", { name: /^Condition / }).first().getByRole("button", { name: /^Blank of / });
    await trigger.click();
    const chooser = page.getByRole("dialog", { name: /^Blank of / });
    await expect(chooser).toBeVisible();
    // what Tab must reach: every control of the kinds WebKit's plain Tab leaves out unless given a tabindex (the shim's list)
    const controls = await chooser.evaluate((el, kinds) => el.querySelectorAll(kinds.map((k) => `${k}:not([disabled])`).join(", ")).length, [...TAB_CONTROLS]);
    expect(controls).toBeGreaterThan(2); // two blanks' boxes and the buttons
    await expect.poll(() => chooser.evaluate((el) => el.contains(document.activeElement))).toBe(true);
    const reached = new Set<string>();
    for (let i = 0; i < controls + 2 && (await chooser.count()); i++) {
      reached.add(await page.evaluate(() => `${document.activeElement?.tagName} ${document.activeElement?.closest("label")?.textContent ?? document.activeElement?.textContent ?? ""}`));
      await page.keyboard.press("Tab");
    }
    expect(reached.size).toBe(controls);
    // past the last: closed, and focus is back on "Blank of …", never on the page's end
    await expect(chooser).toHaveCount(0);
    await expect(trigger).toBeFocused();
  });
});

test.describe("tooltips (WCAG 1.4.13)", () => {
  test("stay while the pointer rests on them, go with Escape, and describe their trigger", async ({ page }) => {
    await login(page);
    const help = page.getByRole("banner").getByRole("button", { name: "Keyboard shortcuts" });
    await expect(help).toHaveAccessibleDescription(/^Shortcut /);
    await help.hover();
    const tip = page.getByRole("tooltip");
    await expect(tip).toBeVisible();
    // across the gap and onto the tooltip: it stays
    const box = (await tip.boundingBox())!;
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2, { steps: 4 });
    await page.waitForTimeout(800);
    await expect(tip).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(tip).toHaveCount(0);

    await openStack(page, ["B"], "b1.tif");
    const slice = page.getByRole("region", { name: "Viewer" }).getByRole("radiogroup", { name: "View mode" }).getByRole("radio", { name: "Slice" });
    await expect(slice).toHaveAccessibleDescription("One slice at a time, shortcut Q");
  });
});

/**
 * Every control and line of text that cannot be reached: clipped by a box that does not scroll, or
 * past the window's edge (the page itself never scrolls), or a line cut with no ellipsis. What lies
 * inside a box that scrolls counts as reachable, so that box is what must fit.
 */
const unreachable = (page: Page) =>
  page.evaluate(() => {
    const { innerWidth: W, innerHeight: H } = window;
    const out: string[] = [];
    const name = (el: Element) => `${el.tagName.toLowerCase()} "${(el.getAttribute("aria-label") ?? el.textContent ?? "").trim().slice(0, 40)}"`;
    const scrolls = (v: string) => v === "auto" || v === "scroll";
    const controls = "button, a[href], input, select, textarea, [role=tab], [role=radio], [role=slider], [tabindex]:not([tabindex='-1'])";
    const texty = (el: Element) => Array.from(el.childNodes).some((n) => n.nodeType === Node.TEXT_NODE && n.textContent!.trim());
    for (const el of Array.from(document.querySelectorAll("body *"))) {
      // scrolling sideways as well as down (1.4.10 allows it for tables, images and strips of tabs or tools only)
      const sideways = ["auto", "scroll"].includes(getComputedStyle(el).overflowX) && el.scrollWidth > el.clientWidth + 1;
      const strip = el.matches("[role=tablist], [role=toolbar]") || !!el.querySelector(":scope > :is(table, canvas, img, svg)");
      if (sideways && !strip) out.push(`scrolls sideways: ${el.tagName.toLowerCase()}.${el.className}`);
      if (!(el.matches(controls) || texty(el)) || el.closest("[aria-hidden='true'], .visually-hidden, [role=tooltip]")) continue;
      const cs = getComputedStyle(el);
      const r = el.getBoundingClientRect();
      if (r.width <= 1 || r.height <= 1 || cs.visibility === "hidden") continue;
      if (texty(el) && !scrolls(cs.overflowX) && cs.overflowX !== "visible" && cs.textOverflow !== "ellipsis" && el.scrollWidth > el.clientWidth + 1) out.push(`cut: ${name(el)}`);
      let box = { left: r.left, right: r.right, top: r.top, bottom: r.bottom };
      let bad = "";
      for (let a = el.parentElement; a && a !== document.body && !bad; a = a.parentElement) {
        const s = getComputedStyle(a);
        const ar = a.getBoundingClientRect();
        if (scrolls(s.overflowX)) box = { ...box, left: Math.max(box.left, ar.left), right: Math.min(box.right, ar.right) };
        else if (s.overflowX !== "visible" && (box.left < ar.left - 1 || box.right > ar.right + 1)) bad = `clipped across by ${a.tagName.toLowerCase()}.${a.className}`;
        if (scrolls(s.overflowY)) box = { ...box, top: Math.max(box.top, ar.top), bottom: Math.min(box.bottom, ar.bottom) };
        else if (s.overflowY !== "visible" && (box.top < ar.top - 1 || box.bottom > ar.bottom + 1)) bad = `clipped down by ${a.tagName.toLowerCase()}.${a.className}`;
      }
      if (!bad && (box.left < -1 || box.right > W + 1 || box.top < -1 || box.bottom > H + 1)) bad = "off the window";
      if (bad) out.push(`${bad}: ${name(el)}`);
    }
    return [...new Set(out)];
  });

/** Pairs of the Tables toolbar's controls whose boxes overlap, as "a ⨯ b" lines. */
async function toolbarOverlaps(page: Page): Promise<string[]> {
  return page.getByRole("group", { name: "Table", exact: true }).evaluate((bar) => {
    const els = Array.from(bar.querySelectorAll<HTMLElement>("button, a, select, [role=radio]")).filter((e) => e.getBoundingClientRect().width > 0);
    const out: string[] = [];
    els.forEach((a, i) =>
      els.slice(i + 1).forEach((b) => {
        if (a.contains(b) || b.contains(a)) return;
        const [p, q] = [a.getBoundingClientRect(), b.getBoundingClientRect()];
        const x = Math.min(p.right, q.right) - Math.max(p.left, q.left);
        const y = Math.min(p.bottom, q.bottom) - Math.max(p.top, q.top);
        if (x > 1 && y > 1) out.push(`${a.textContent?.trim()} ⨯ ${b.textContent?.trim()}`);
      }),
    );
    return out;
  });
}

// The Tables toolbar at 200 % and 400 % zoom of a 1280 × 512 window: its controls wrap, never overlap (WCAG 1.4.10).
for (const viewport of [
  { width: 640, height: 400 },
  { width: 320, height: 256 },
]) {
  test(`the Tables toolbar keeps its controls apart at ${viewport.width} px`, async ({ page }) => {
    test.setTimeout(JOB_TIMEOUT + 60_000);
    await page.setViewportSize(viewport);
    const id = await runExperimentJob(`E2E tables zoom ${viewport.width} ${Date.now()}`, JOB_TIMEOUT);
    await login(page, `/results?job=${id}`);
    await page.getByRole("tablist", { name: "Result views" }).getByRole("tab", { name: /^Tables/ }).click();
    await expect(page.getByRole("group", { name: "Table", exact: true }).getByRole("button", { name: /^Columns/ })).toBeVisible();
    expect(await toolbarOverlaps(page)).toEqual([]);
  });
}

// A 1280 × 800 window at 300 % and at 400 % (427 × 267 and 320 × 200 CSS px), and the desktop app's smallest
// window (1024 × 640, at 100 %): nothing is lost.
for (const [zoom, viewport, phoneWide] of [
  ["300 %", { width: 427, height: 267 }, true],
  ["400 %", { width: 320, height: 200 }, true],
  ["100 % in the smallest window", { width: 1024, height: 640 }, false],
] as const) {
  test.describe(`reflow at ${zoom} zoom (WCAG 1.4.10)`, () => {
    test.use({ viewport });

    test("Home, Explore and Experiment lose nothing", async ({ page }) => {
      await login(page);
      await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
      expect(await unreachable(page), "Home").toEqual([]);
      await openStack(page, ["B"], "b1.tif");
      await expect(page.getByRole("complementary", { name: "Inspector" }).getByText("Up to date", { exact: true })).toBeVisible({ timeout: 30_000 });
      expect(await unreachable(page), "Explore").toEqual([]);
      await page.goto(`/experiment?folder=${encodeURIComponent(path.join(dataRoot(), "experiment"))}`);
      await expect(page.getByRole("region", { name: /^Condition / })).toHaveCount(2);
      expect(await unreachable(page), "Experiment").toEqual([]);
    });

    if (phoneWide) test("the top bar's menu holds the workspaces, Search and the shortcuts", async ({ page }) => {
      await login(page);
      const bar = page.getByRole("banner");
      await expect(bar.getByRole("navigation", { name: "Workspaces" })).toBeHidden();
      const menuButton = bar.getByRole("button", { name: "Workspaces and tools" });
      await menuButton.click();
      const menu = page.getByRole("menu", { name: "Workspaces and tools" });
      await expect(menu.getByRole("menuitemcheckbox", { name: "Explore" })).toHaveAttribute("aria-checked", "true");
      await menu.getByRole("menuitemcheckbox", { name: "Experiment" }).click();
      await expect(page).toHaveURL(/\/experiment$/);
      await menuButton.click();
      await menu.getByRole("menuitem", { name: /^Keyboard shortcuts/ }).click();
      await expect(page.getByRole("dialog", { name: "Keyboard shortcuts" })).toBeVisible();
      await page.keyboard.press("Escape");
      await expect(menuButton).toBeFocused();
      await menuButton.click();
      await menu.getByRole("menuitem", { name: /^Search/ }).click();
      await expect(page.getByRole("dialog", { name: /search|command|stack/i })).toBeVisible();
    });

    if (phoneWide) test("Results' notices scroll away, leaving at least half the window for the results (r13 walk-2 M6)", async ({ page }) => {
      test.setTimeout(JOB_TIMEOUT + 60_000);
      // a run with a notice above its views: its record says it did not complete
      const { id, output_dir } = await runJob({ kind: "domains", label: `E2E notices ${zoom} ${Date.now()}`, manifest: experimentManifest() }, JOB_TIMEOUT);
      const record = path.join(output_dir, "run_config.json");
      writeFileSync(record, JSON.stringify({ ...JSON.parse(readFileSync(record, "utf-8")), status: "stopped part-way" }));
      await login(page, `/results?job=${id}`);
      const tabs = page.getByRole("tablist", { name: "Result views" });
      await expect(tabs.getByRole("tab", { name: "Summary" })).toBeVisible({ timeout: JOB_TIMEOUT });
      const notice = page.getByText("This run's record is marked “stopped part-way”, so some outputs may be missing.");
      await expect(notice).toBeVisible();
      // scrolled to the end (again while the board still draws in, growing the page)
      await expect(async () => {
        await tabs.evaluate((el) => {
          const main = el.parentElement!;
          main.scrollTop = main.scrollHeight;
        });
        await expect(notice).not.toBeInViewport({ timeout: 1_000 });
      }).toPass({ timeout: 30_000 });
      // the tab bar stays pinned; nothing else above the results does
      await expect(tabs).toBeInViewport();
      const box = (await tabs.boundingBox())!;
      expect(viewport.height - (box.y + box.height)).toBeGreaterThanOrEqual(viewport.height / 2);
    });

    test("Results and its Record lose nothing", async ({ page }) => {
      test.setTimeout(JOB_TIMEOUT + 60_000);
      const id = await runExperimentJob(`E2E reflow ${zoom} ${Date.now()}`, JOB_TIMEOUT);
      await login(page, `/results?job=${id}`);
      await expect(page.getByRole("region", { name: "Run" }).locator("header")).toHaveAttribute("data-status", "succeeded", { timeout: JOB_TIMEOUT });
      await expect(page.getByRole("tab", { name: "Summary" })).toBeVisible();
      expect(await unreachable(page), "Results").toEqual([]);
      const record = page.getByRole("tablist", { name: "Result views" }).getByRole("tab", { name: /^Record/ });
      await record.click();
      await expect(record).toHaveAttribute("aria-selected", "true");
      expect(await unreachable(page), "Record").toEqual([]);
    });
  });
}
