// Explore: the Recent screen, the library sliding in, the rail of the folder's stacks,
// stepping through depth in the column beside the image, the view keys and the display.

import path from "node:path";
import type { Page } from "@playwright/test";
import { dataRoot, expect, experimentManifest, fileRow, login, openStack, runJob, showLibrary, test, image } from "./fixtures";

const viewer = (page: Page) => page.getByRole("region", { name: "Viewer" });
const depthSlider = (page: Page) => viewer(page).getByRole("slider", { name: "Depth", exact: true });
const rail = (page: Page, folder: string) => page.getByRole("navigation", { name: "Stacks" }).getByRole("list", { name: `Stacks in ${folder}` });
const title = (page: Page) => viewer(page).getByRole("heading", { level: 1 });
/** The inspector's word that the open stack's preview is in (the view then settles on its plane with the most found). */
const settled = (page: Page) => page.getByRole("complementary", { name: "Inspector" }).getByText("Up to date", { exact: true });
/** The display settings, in their popover above the image. */
async function openDisplay(page: Page) {
  await viewer(page).getByRole("toolbar", { name: "View" }).getByRole("button", { name: "Display" }).click();
  const display = page.getByRole("dialog", { name: "Display" });
  await expect(display).toBeVisible();
  return display;
}

test.beforeEach(async ({ page }) => login(page));

test("a first launch is not called Recent, and Open a folder… opens the library", async ({ page }) => {
  // runs other specs started may already list their datasets (Datasets), else the roots (Folders); a fresh browser has opened no stack
  await expect(page.getByRole("heading", { level: 1, name: /^(Datasets|Folders)$/ })).toBeVisible();
  await expect(page.getByRole("list", { name: "Stacks opened recently" })).toHaveCount(0);
  // no folders it was never asked about, no paragraph of guidance, no status bar
  await expect(page.getByRole("list", { name: "Recent" }).getByRole("button", { name: /^B\b/ })).toHaveCount(0);
  await expect(page.getByRole("contentinfo")).toHaveCount(0);

  await page.getByRole("button", { name: "Open a folder…" }).click();
  const sheet = page.getByRole("dialog", { name: "Library" });
  await expect(sheet.getByRole("listbox", { name: "Files in data" })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(sheet).toBeHidden();
});

// a location's tile was a stack picked from deep inside it, the same picture as a Recent dataset's beside it
test("a location is marked by its folder, never by a picture from inside it", async ({ page }) => {
  const places = page.getByRole("list", { name: /^Folders .* may read$/ });
  // listed unless a Recent card already stands for it
  if ((await places.count()) === 0) return;
  await expect(places.getByRole("button").first()).toBeVisible();
  await expect(places.locator("img")).toHaveCount(0);
});

// runs of one name read alike on Home; the second line then says the day and time each started
test("two runs of one name are told apart on Home by their date and time", async ({ page }) => {
  test.setTimeout(150_000);
  const label = `E2E twin run ${Date.now()}`;
  const manifest = experimentManifest();
  await runJob({ kind: "domains", label, manifest }, 120_000);
  await runJob({ kind: "domains", label, manifest }, 120_000);
  await page.goto("/");
  const twins = page.getByRole("list", { name: "Runs" }).getByRole("button", { name: new RegExp(label) });
  await expect(twins).toHaveCount(2);
  const second = await twins.evaluateAll((els) => els.map((el) => el.lastElementChild?.textContent ?? ""));
  for (const line of second) expect(line).toMatch(/\d{1,2} [A-Z][a-z]{2} \d{4}, \d{2}:\d{2}$/);
});

test("opening b1.tif names it over the image, places it in its folder and gives its size under it", async ({ page }) => {
  await openStack(page, ["B"], "b1.tif");
  await expect(page.getByRole("dialog", { name: "Library" })).toBeHidden();
  await expect(viewer(page).locator("canvas").first()).toBeVisible();
  await expect(title(page)).toHaveText("b1");
  await expect(viewer(page).getByText("B · 1 of 2", { exact: true })).toBeVisible();
  // 96 × 96 px, 24 planes, 2.5 µm in x and y, 4.8 µm between planes; once its preview is in,
  // it shows the first plane with the most structures found (slice 7), not the middle one.
  await expect(viewer(page).getByText("96 × 96 × 24 px, 2.5 µm per pixel, 4.8 µm between slices", { exact: true })).toBeVisible();
  await expect(settled(page)).toBeVisible({ timeout: 30_000 });
  await expect(depthSlider(page)).toHaveAttribute("aria-valuenow", "6");
  await expect(depthSlider(page)).toHaveAttribute("aria-valuetext", "28.8 µm, slice 7 of 24");
  // The depth is shown once, in the column beside the image; there is no status bar.
  await expect(viewer(page).getByText("28.8 µm", { exact: true })).toHaveCount(1);
  await expect(page.getByRole("contentinfo")).toHaveCount(0);
  // The rail lists the folder's stacks with this one current.
  await expect(rail(page, "B").getByRole("button", { name: "b1" })).toHaveAttribute("aria-current", "true");
  // The image is named for its file alone: its keys are read after the name, as its description, not as part of it.
  await expect(image(page)).toHaveAccessibleName("b1.tif");
  await expect(image(page)).toHaveAccessibleDescription(/^Arrow keys step a slice, .* 1 to 9 channels\.$/);
});

test("↑ and ↓ step one plane and a click on the depth column jumps to a depth", async ({ page }) => {
  await openStack(page, ["B"], "b1.tif");
  // the preview in, the view has settled on the plane with the most found
  await expect(settled(page)).toBeVisible({ timeout: 30_000 });
  await expect(depthSlider(page)).toHaveAttribute("aria-valuenow", "6");

  // Keys act once the viewer has the focus (a click on the image gives it).
  const image = (await viewer(page).locator("canvas").first().boundingBox())!;
  await page.mouse.click(image.x + image.width / 2, image.y + image.height / 2);
  await page.keyboard.press("ArrowDown");
  await expect(depthSlider(page)).toHaveAttribute("aria-valuetext", "33.6 µm, slice 8 of 24");
  await page.keyboard.press("ArrowUp");
  await page.keyboard.press("ArrowUp");
  await expect(depthSlider(page)).toHaveAttribute("aria-valuenow", "5");

  // A click at the top of the column is the first plane, at the bottom the last.
  const box = (await depthSlider(page).boundingBox())!;
  await page.mouse.click(box.x + box.width / 2, box.y + 1);
  await expect(depthSlider(page)).toHaveAttribute("aria-valuenow", "0");
  await page.mouse.click(box.x + box.width / 2, box.y + box.height - 1);
  await expect(depthSlider(page)).toHaveAttribute("aria-valuetext", "110.4 µm, slice 24 of 24");
});

test("K and J step through the folder's stacks, another folder unfolds in the rail, and Library brings the library back", async ({ page }) => {
  await openStack(page, ["B"], "b1.tif");
  await image(page).press("k");
  await expect(title(page)).toHaveText("b2");
  await expect(rail(page, "B").getByRole("button", { name: "b2" })).toHaveAttribute("aria-current", "true");
  await image(page).press("j");
  await expect(title(page)).toHaveText("b1");

  // the folders beside it wait behind one counted line
  await page.getByRole("navigation", { name: "Stacks" }).getByText(/^Other folders \(\d+\)$/).click();
  await page.getByRole("navigation", { name: "Stacks" }).getByRole("button", { name: "A", exact: true }).click();
  await rail(page, "A").getByRole("button", { name: "a1" }).click();
  await expect(title(page)).toHaveText("a1");

  const sheet = await showLibrary(page);
  await expect(sheet.getByRole("listbox", { name: "Files in A" })).toBeVisible();
});

test("Q, W and E choose the view, and the tools name their keys", async ({ page }) => {
  await openStack(page, ["B"], "b1.tif");
  const mode = viewer(page).getByRole("radiogroup", { name: "View mode" });
  await image(page).press("w");
  await expect(mode.getByRole("radio", { name: "Side views" })).toHaveAttribute("aria-checked", "true");
  await image(page).press("q");
  await expect(mode.getByRole("radio", { name: "Slice" })).toHaveAttribute("aria-checked", "true");

  await viewer(page).getByRole("button", { name: "Fit to window" }).hover();
  const tip = page.getByRole("tooltip");
  await expect(tip).toContainText("Fit to window");
  await expect(tip.locator("kbd")).toHaveText("F");

  // The tools keep their places from one view to the next.
  await page.mouse.move(0, 0);
  const display = viewer(page).getByRole("button", { name: "Display" });
  const x = (await display.boundingBox())!.x;
  await image(page).press("w");
  await expect(mode.getByRole("radio", { name: "Side views" })).toHaveAttribute("aria-checked", "true");
  expect((await display.boundingBox())!.x).toBe(x);
});

test("Display shows the stack's facts, its channel and the contrast controls", async ({ page }) => {
  await openStack(page, ["B"], "b1.tif");
  const display = await openDisplay(page);
  // the stack's size and calibration stay under the image
  await expect(page.getByText(/^96 × 96 × 24 px/)).toBeVisible();
  // calibrated from the file: nothing to say about it here
  await expect(display.getByText("Calibration", { exact: true })).toHaveCount(0);
  await expect(display.getByText(/^Channels/)).toHaveText("Channels");
  await expect(display.getByText("96 × 96 × 24")).toHaveCount(0);
  await expect(display.getByRole("switch", { name: "Show Channel 1" })).toHaveAttribute("aria-checked", "true");
  await expect(display.getByRole("switch", { name: /^Show Ch/ })).toHaveCount(1);
  // A single channel is shown in grey.
  // its colour is one swatch, opening the palette
  const swatch = display.getByRole("button", { name: "Colour of Channel 1: Grey" });
  await expect(swatch).toHaveAttribute("aria-expanded", "false");
  await swatch.click();
  await expect(display.getByRole("radiogroup", { name: "Colour of Channel 1" }).getByRole("radio", { name: "Grey" })).toHaveAttribute("aria-checked", "true");
  await page.keyboard.press("Escape");
  await expect(display.getByRole("radiogroup", { name: "Colour of Channel 1" })).toHaveCount(0);
  await expect(swatch).toBeFocused();
  await expect(display.getByRole("button", { name: "Auto" })).toBeEnabled();
  const gamma = display.getByRole("slider", { name: "Gamma of Channel 1" });
  await expect(gamma).toHaveValue("1");

  // The contrast window over the histogram, in raw intensities.
  await expect(display.getByRole("slider", { name: "Channel 1 minimum" })).toBeVisible();
  await expect(display.getByRole("slider", { name: "Channel 1 maximum" })).toBeVisible();
  await expect(display.getByText(/^Min /)).toBeVisible();
  await expect(display.getByText(/^Max /)).toBeVisible();

  // A changed gamma enables Reset; Reset restores gamma 1.
  const reset = display.getByRole("button", { name: "Reset" });
  await expect(reset).toBeDisabled();
  const gammaValue = display.getByRole("textbox", { name: "Gamma of Channel 1 value" });
  await gammaValue.fill("2");
  await gammaValue.press("Enter");
  await expect(gamma).toHaveValue("2");
  await expect(reset).toBeEnabled();
  await reset.click();
  await expect(gamma).toHaveValue("1");
  await expect(reset).toBeDisabled();

  // Hiding the only channel says how to bring it back.
  await display.getByRole("switch", { name: "Show Channel 1" }).click();
  await expect(viewer(page).getByText("All channels are hidden. Turn one on in Display, above the image.")).toBeVisible();
});

test("a 2-channel stack shows two channels and offers the colour-blind-safe pair", async ({ page }) => {
  await openStack(page, ["B"], "b2.tif");
  const display = await openDisplay(page);

  await expect(display.getByRole("switch", { name: /^Show Ch/ })).toHaveCount(2);
  const colour = (ch: number, name: string) => display.getByRole("button", { name: `Colour of Channel ${ch + 1}: ${name}` });
  // Two channels open as green + cyan; magenta is reserved for what an analysis finds.
  await expect(colour(0, "Green")).toBeVisible();
  await expect(colour(1, "Cyan")).toBeVisible();
  await colour(0, "Green").click();
  await expect(display.getByRole("radiogroup", { name: "Colour of Channel 1" }).getByRole("radio")).toHaveCount(8);
  await expect(display.getByRole("radio", { name: "Magenta" })).toHaveCount(0);
  await colour(0, "Green").click();

  // The channels' menu sets the pair every common colour-vision difference keeps apart.
  await display.getByRole("button", { name: "Channel colours" }).click();
  const safe = display.getByRole("menuitemcheckbox", { name: "Colour-blind safe (cyan + yellow)" });
  await expect(safe).toHaveAttribute("aria-checked", "false");
  await safe.click();
  await expect(colour(0, "Cyan")).toBeVisible();
  await expect(colour(1, "Yellow")).toBeVisible();
  await display.getByRole("button", { name: "Channel colours" }).click();
  await expect(safe).toHaveAttribute("aria-checked", "true");
});

test("after a reload, Recent lists the folder of the stacks opened and opens the last one", async ({ page }) => {
  await openStack(page, ["B"], "b1.tif");
  await page.waitForLoadState("networkidle");
  await page.reload();
  await expect(page.getByRole("heading", { level: 1, name: "Datasets" })).toBeVisible();
  const card = page.getByRole("list", { name: "Recent" }).getByRole("button", { name: /^B\b/ });
  await expect(card).toContainText("2 stacks, 1 opened before");
  await card.click();
  await expect(title(page)).toHaveText("b1");
});

test("the library names the allowed folder once, and that name goes back to it", async ({ page }) => {
  const sheet = await showLibrary(page);
  await sheet.getByRole("listbox", { name: "Files in data" }).getByRole("option").filter({ has: page.getByText("B", { exact: true }) }).dblclick();
  await expect(sheet.getByRole("listbox", { name: "Files in B" })).toBeVisible();
  await expect(sheet.getByRole("heading", { name: "B", exact: true })).toBeVisible();
  await expect(sheet.getByRole("navigation", { name: "Folder path" })).toHaveText("data");
  await sheet.getByRole("button", { name: "data", exact: true }).click();
  await expect(sheet.getByRole("listbox", { name: "Files in data" })).toBeVisible();
});

test.describe("a stack gone since it was opened", () => {
  // the server answers 404 for the file it no longer has
  test.use({ expectedConsoleErrors: [/status of 404/] });

  test("says so by name and place, never as a path, with a way on", async ({ page }) => {
    // gone, as the server reports it: the shared fixtures are left alone for the other tests
    const gone = path.join(dataRoot(), "B", "b2.tif");
    await page.route(/\/api\/stack\/meta\?/, (route) =>
      new URL(route.request().url()).searchParams.get("path") === gone ? route.fulfill({ status: 404, json: { detail: `${gone} does not exist` } }) : route.continue(),
    );
    const sheet = await showLibrary(page);
    await fileRow(sheet.getByRole("listbox", { name: "Files in data" }), "B").dblclick();
    await fileRow(sheet.getByRole("listbox", { name: "Files in B" }), "b2.tif").click();
    const view = viewer(page);
    await expect(view.getByText("b2 is missing")).toBeVisible();
    await expect(view.getByText(/Last seen in .*data › B\./)).toBeVisible();
    await expect(view).not.toContainText(dataRoot());
    await expect(view).not.toContainText("supported microscope format");
    await view.getByRole("button", { name: "Close b2" }).click();
    await expect(view).toHaveCount(0);
  });
});
