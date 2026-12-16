// The keyboard map in Explore (channels, auto-contrast, Enter to preview, ⌘O) and
// comparing stacks side by side; every key is ignored while typing in a field.

import type { Page } from "@playwright/test";
import { expect, login, openStack, test, image } from "./fixtures";

const viewer = (page: Page) => page.getByRole("region", { name: "Viewer" });
const inspector = (page: Page) => page.getByRole("complementary", { name: "Inspector" });
const stacks = (page: Page) => page.getByRole("navigation", { name: "Stacks" });
const plane = (page: Page) => viewer(page).getByRole("slider", { name: "Slice" });

/** The display popover, opened, run, then closed. */
async function inDisplay(page: Page, check: (display: ReturnType<Page["getByRole"]>) => Promise<void>) {
  await viewer(page).getByRole("toolbar", { name: "View" }).getByRole("button", { name: "Display" }).click();
  const display = page.getByRole("dialog", { name: "Display" });
  await expect(display).toBeVisible();
  await check(display);
  await page.keyboard.press("Escape");
  await expect(display).toHaveCount(0);
}

test.beforeEach(async ({ page }) => login(page));

test("1 and 2 show or hide those channels and A auto-contrasts them, but not while typing in a field", async ({ page }) => {
  await openStack(page, ["B"], "b2.tif");
  const shown = (display: ReturnType<Page["getByRole"]>, ch: number) => display.getByRole("switch", { name: `Show Channel ${ch}` });
  await image(page).press("2");
  await inDisplay(page, async (d) => {
    await expect(shown(d, 1)).toHaveAttribute("aria-checked", "true");
    await expect(shown(d, 2)).toHaveAttribute("aria-checked", "false");
  });
  await image(page).press("2");
  await inDisplay(page, async (d) => expect(shown(d, 2)).toHaveAttribute("aria-checked", "true"));

  // Typing a 1 into a setting leaves channel 1 shown.
  const field = inspector(page).getByRole("textbox").first();
  await field.focus();
  await page.keyboard.press("1");
  await field.blur();
  await inDisplay(page, async (d) => expect(shown(d, 1)).toHaveAttribute("aria-checked", "true"));

  // A stretches each shown channel to its histogram, as Display's Auto does: note Auto's window, move it, then press A.
  const low = (d: ReturnType<Page["getByRole"]>) => d.getByRole("slider", { name: "Channel 1 minimum" });
  let auto = "";
  await inDisplay(page, async (d) => {
    await d.getByRole("button", { name: "Auto" }).first().click();
    auto = (await low(d).getAttribute("aria-valuenow")) ?? "";
    await low(d).focus();
    for (let i = 0; i < 5; i++) await page.keyboard.press("ArrowRight");
    await expect(low(d)).not.toHaveAttribute("aria-valuenow", auto);
  });
  await image(page).press("a");
  await inDisplay(page, async (d) => expect(low(d)).toHaveAttribute("aria-valuenow", auto));
});

test("Z, Y and X pick the plane, M the maximum projection, and the zoom is shown on the image", async ({ page }) => {
  await openStack(page, ["B"], "b1.tif");
  const zoom = viewer(page).getByLabel(/^Zoom \d+ %$/);
  const before = await zoom.getAttribute("aria-label");
  // the zoom and the scale bar's length share one baseline
  const scaleText = viewer(page).getByLabel(/^Scale bar /).locator("span").first();
  await expect(scaleText).toBeVisible();
  const [z, l] = [await zoom.boundingBox(), await scaleText.boundingBox()];
  expect(Math.abs(z!.y + z!.height - (l!.y + l!.height))).toBeLessThanOrEqual(1);
  await image(page).press("+");
  await expect(zoom).not.toHaveAttribute("aria-label", before!);
  await image(page).press("y");
  await viewer(page).getByRole("button", { name: "More view actions" }).click();
  await expect(page.getByRole("menuitemcheckbox", { name: "Side view along X (XZ)" })).toHaveAttribute("aria-checked", "true");
  // the menu writes each shortcut at the right, as native menus do
  await expect(page.getByRole("menuitemcheckbox", { name: "Slice (XY)" })).toContainText(/Slice \(XY\)\s*Z$/);
  await expect(page.getByRole("menuitem", { name: "Zoom the image in" })).toContainText(/Zoom the image in\s*\+$/);
  await page.keyboard.press("Escape");
  await image(page).press("z");
  await image(page).press("m");
  await expect(viewer(page).getByText("Maximum projection of 24 slices")).toBeVisible();
  await image(page).press("m");
  await expect(viewer(page).getByText("Maximum projection of 24 slices")).toHaveCount(0);
});

test("Enter updates the preview, and ⌘O opens the library", async ({ page }) => {
  await openStack(page, ["B"], "b1.tif");
  await expect(inspector(page).getByText("Up to date", { exact: true })).toBeVisible({ timeout: 30_000 });
  await expect(inspector(page).getByRole("button", { name: "Update preview" })).toHaveAttribute("aria-keyshortcuts", "Enter");
  const again = page.waitForRequest((r) => r.url().endsWith("/api/preview/domains"));
  await page.locator("body").press("Enter");
  await again;

  await page.locator("body").press("ControlOrMeta+o");
  await expect(page.getByRole("dialog", { name: "Library" })).toBeVisible();
});

test("⌘? opens Help and ? alone the keyboard shortcuts, pressed as real keys (r13 desktop X4)", async ({ page }) => {
  await openStack(page, ["B"], "b1.tif");
  await page.locator("body").press("ControlOrMeta+Shift+Slash");
  const help = page.getByRole("dialog", { name: "FluoroStats Help" });
  await expect(help).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(help).toHaveCount(0);
  await page.locator("body").press("Shift+Slash");
  await expect(page.getByRole("dialog", { name: "Keyboard shortcuts" })).toBeVisible();
});

test("⌘-click in the rail compares stacks side by side at one depth and zoom; Escape ends it", async ({ page }) => {
  await openStack(page, ["B"], "b1.tif");
  // the preview in, b1 has settled on its plane with the most found (slice 7), which the comparison keeps
  await expect(inspector(page).getByText("Up to date", { exact: true })).toBeVisible({ timeout: 30_000 });
  await stacks(page).getByRole("button", { name: "b2" }).click({ modifiers: ["ControlOrMeta"] });
  await expect(viewer(page).getByRole("heading", { level: 1, name: "Comparing 2 stacks" })).toBeVisible();
  const panes = [viewer(page).getByRole("region", { name: "b1" }), viewer(page).getByRole("region", { name: "b2" })];
  for (const pane of panes) await expect(pane.locator("canvas")).toBeVisible();
  await expect(stacks(page).getByRole("button", { name: "b2" })).toHaveAttribute("data-compared", "true");
  // the inspector's numbers are the open stack's, and it says so
  await expect(inspector(page).getByText("On b1, the first pane", { exact: true })).toBeVisible();

  // One depth for both: the keys move it once a click on a pane gives the view the keys.
  await expect(plane(page)).toHaveAttribute("aria-valuetext", "Slice 7 of 24");
  const first = (await panes[0]!.locator("canvas").boundingBox())!;
  await page.mouse.click(first.x + first.width / 2, first.y + first.height / 2);
  await page.keyboard.press("ArrowDown");
  await expect(plane(page)).toHaveAttribute("aria-valuetext", "Slice 8 of 24");

  // One zoom for both: the wheel over either pane scales them alike.
  const width = (i: number) => panes[i]!.locator("canvas").evaluate((c) => (c as HTMLElement).style.width);
  const before = await width(0);
  const box = (await panes[1]!.locator("canvas").boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.wheel(0, -300);
  await expect.poll(() => width(0)).not.toBe(before);
  expect(await width(1)).toBe(await width(0));

  await page.keyboard.press("Escape");
  await expect(viewer(page).getByRole("heading", { level: 1, name: "b1", exact: true })).toBeVisible();
  await expect(inspector(page).getByText("On b1, the first pane")).toHaveCount(0);
});

test("Compare with the next stack, from the view menu, and Done", async ({ page }) => {
  await openStack(page, ["B"], "b1.tif");
  await viewer(page).getByRole("button", { name: "More view actions" }).click();
  await page.getByRole("menuitem", { name: "Compare with b2" }).click();
  await expect(viewer(page).getByRole("region", { name: "b2" })).toBeVisible();
  await viewer(page).getByRole("button", { name: "Done" }).click();
  await expect(viewer(page).getByRole("heading", { level: 1, name: "b1", exact: true })).toBeVisible();
});
