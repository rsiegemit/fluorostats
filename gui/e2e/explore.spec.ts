// Explore: browse the library, open a stack, step through depth, adjust the display.

import type { Page } from "@playwright/test";
import { expect, login, openStack, test } from "./fixtures";

const statusBar = (page: Page) => page.getByRole("contentinfo");
const viewer = (page: Page) => page.getByRole("region", { name: "Viewer" });
const depthSlider = (page: Page) => viewer(page).getByRole("slider", { name: "Depth", exact: true });
const inspectorTab = (page: Page, name: string) =>
  page.getByRole("tablist", { name: "Inspector" }).getByRole("tab", { name, exact: true });

test.beforeEach(async ({ page }) => login(page));

test("opening b1.tif shows it on a canvas and the status bar names it with its size and voxel size", async ({ page }) => {
  await openStack(page, ["B"], "b1.tif");

  await expect(page.getByRole("navigation", { name: "Folder path" })).toContainText("B");
  await expect(viewer(page).locator("canvas").first()).toBeVisible();
  // 96 × 96 px, 24 planes, 2.5 µm in x and y, 4.8 µm between planes; opens at the middle plane.
  await expect(statusBar(page)).toContainText("b1.tif");
  await expect(statusBar(page)).toContainText("96 × 96 × 24 px");
  await expect(statusBar(page)).toContainText("2.5 × 2.5 × 4.8 µm per voxel");
  await expect(statusBar(page)).not.toContainText("not calibrated");
  await expect(statusBar(page)).toContainText("z 57.6 µm");
  await expect(depthSlider(page)).toHaveAttribute("aria-valuenow", "12");
});

test("↑ and ↓ step one plane and the slider jumps to a depth; the status bar follows", async ({ page }) => {
  await openStack(page, ["B"], "b1.tif");
  await expect(statusBar(page)).toContainText("z 57.6 µm");

  // Keys act once the viewer has the focus (a click on the image gives it).
  const image = (await viewer(page).locator("canvas").first().boundingBox())!;
  await page.mouse.click(image.x + image.width / 2, image.y + image.height / 2);
  await page.keyboard.press("ArrowDown");
  await expect(statusBar(page)).toContainText("z 62.4 µm");
  await expect(depthSlider(page)).toHaveAttribute("aria-valuenow", "13");
  await expect(viewer(page).getByText("z 14 of 24, 62.4 µm")).toBeVisible();
  await page.keyboard.press("ArrowUp");
  await page.keyboard.press("ArrowUp");
  await expect(statusBar(page)).toContainText("z 52.8 µm");
  await expect(depthSlider(page)).toHaveAttribute("aria-valuenow", "11");

  // A click at the top of the slider is the first plane, at the bottom the last.
  const box = (await depthSlider(page).boundingBox())!;
  await page.mouse.click(box.x + box.width / 2, box.y + 1);
  await expect(depthSlider(page)).toHaveAttribute("aria-valuenow", "0");
  await expect(statusBar(page)).toContainText("z 0 µm");
  await page.mouse.click(box.x + box.width / 2, box.y + box.height - 1);
  await expect(depthSlider(page)).toHaveAttribute("aria-valuenow", "23");
  await expect(statusBar(page)).toContainText("z 110.4 µm");
  await expect(depthSlider(page)).toHaveAttribute("aria-valuetext", "110.4 µm, plane 24 of 24");
});

test("the Display tab shows the stack's facts, its channel and the contrast controls", async ({ page }) => {
  await openStack(page, ["B"], "b1.tif");
  await inspectorTab(page, "Display").click();
  await expect(inspectorTab(page, "Display")).toHaveAttribute("aria-selected", "true");

  const inspector = page.getByRole("complementary", { name: "Inspector" });
  await expect(inspector.getByText("96 × 96 × 24")).toBeVisible();
  await expect(inspector.getByRole("switch", { name: "Show Ch1" })).toHaveAttribute("aria-checked", "true");
  await expect(inspector.getByRole("switch", { name: /^Show Ch/ })).toHaveCount(1);
  // A single channel is shown in grey.
  await expect(inspector.getByRole("radiogroup", { name: "Colour of Ch1" }).getByRole("radio", { name: "Gray" })).toHaveAttribute(
    "aria-checked",
    "true",
  );
  await expect(inspector.getByRole("button", { name: "Auto" })).toBeEnabled();
  const gamma = inspector.getByRole("slider", { name: "Gamma of Ch1" });
  await expect(gamma).toHaveValue("1");

  // The contrast window over the histogram, in raw intensities.
  await expect(inspector.getByRole("slider", { name: "Ch1 minimum" })).toBeVisible();
  await expect(inspector.getByRole("slider", { name: "Ch1 maximum" })).toBeVisible();
  await expect(inspector.getByText(/^Min /)).toBeVisible();
  await expect(inspector.getByText(/^Max /)).toBeVisible();

  // A changed gamma enables Reset; Reset restores gamma 1.
  const reset = inspector.getByRole("button", { name: "Reset" });
  await expect(reset).toBeDisabled();
  const gammaValue = inspector.getByRole("textbox", { name: "Gamma of Ch1 value" });
  await gammaValue.fill("2");
  await gammaValue.press("Enter");
  await expect(gamma).toHaveValue("2");
  await expect(reset).toBeEnabled();
  await reset.click();
  await expect(gamma).toHaveValue("1");
  await expect(reset).toBeDisabled();

  // Hiding the only channel says how to bring it back.
  await inspector.getByRole("switch", { name: "Show Ch1" }).click();
  await expect(viewer(page).getByText("All channels are hidden. Turn one on in the Display tab.")).toBeVisible();
});

test("a 2-channel stack shows two channels and offers the colour-blind-safe pair", async ({ page }) => {
  await openStack(page, ["B"], "b2.tif");
  await inspectorTab(page, "Display").click();
  const inspector = page.getByRole("complementary", { name: "Inspector" });

  await expect(inspector.getByRole("switch", { name: /^Show Ch/ })).toHaveCount(2);
  const colour = (ch: number, name: string) =>
    inspector.getByRole("radiogroup", { name: `Colour of Ch${ch + 1}` }).getByRole("radio", { name });
  // Two channels open as green + cyan; magenta is reserved for what an analysis finds.
  await expect(colour(0, "Green")).toHaveAttribute("aria-checked", "true");
  await expect(colour(1, "Cyan")).toHaveAttribute("aria-checked", "true");
  await expect(inspector.getByRole("radio", { name: "Magenta" })).toHaveCount(0);
  const safe = inspector.getByRole("button", { name: "Colour-blind safe (cyan + yellow)" });
  await expect(safe).toBeVisible();

  // Choosing it sets the pair every common colour-vision difference keeps apart.
  await safe.click();
  await expect(colour(0, "Cyan")).toHaveAttribute("aria-checked", "true");
  await expect(colour(1, "Yellow")).toHaveAttribute("aria-checked", "true");
  await expect(safe).toHaveCount(0);
});
