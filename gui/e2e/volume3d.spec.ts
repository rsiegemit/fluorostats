// The 3D view of an open stack.

import type { Page } from "@playwright/test";
import { expect, login, openStack, test } from "./fixtures";

// Software WebGL 2 so the volume renderer runs without a GPU (launch options force their own worker).
// Only Chromium has a software WebGL 2 on GPU-less CI machines; Firefox and WebKit render
// the 3D view on a real GPU (checked on Apple silicon), which CI does not have.
test.skip(({ browserName }) => browserName !== "chromium", "3D needs a GPU outside Chromium");
test.use({ launchOptions: { args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader"] } });

const viewer = (page: Page) => page.getByRole("region", { name: "Viewer" });
const depthSlider = (page: Page) => viewer(page).getByRole("slider", { name: "Depth", exact: true });

test.beforeEach(async ({ page }) => login(page));

test("switching to 3D renders the volume and shows the view settings", async ({ page }) => {
  await openStack(page, ["B"], "b1.tif");
  const mode = viewer(page).getByRole("radiogroup", { name: "View mode" });
  await mode.getByRole("radio", { name: "3D" }).click();
  await expect(mode.getByRole("radio", { name: "3D" })).toHaveAttribute("aria-checked", "true");
  // Fit keeps its place in the toolbar, disabled, so nothing beside it moves.
  await expect(viewer(page).getByRole("button", { name: "Fit to window" })).toBeDisabled();

  // The settings start collapsed so they do not cover the volume; open them.
  const open = viewer(page).getByRole("button", { name: "View settings" });
  await expect(open).toHaveAttribute("aria-expanded", "false");
  await open.click();
  const settings = viewer(page).getByRole("region", { name: "3D view settings" });
  await expect(settings).toBeVisible();
  await expect(settings.getByRole("heading", { name: "View settings" })).toBeVisible();
  await expect(settings.getByRole("group", { name: "Preset views" })).toBeVisible();
  await expect(viewer(page).locator("canvas").first()).toBeVisible();
  await expect(viewer(page).getByText("3D needs WebGL 2")).toHaveCount(0);
  // The 2D depth slider gives way to the depth range of the volume.
  await expect(depthSlider(page)).toHaveCount(0);
  await expect(settings.getByRole("slider", { name: "Shallowest depth shown" })).toHaveAttribute("aria-valuenow", "0");
  await expect(settings.getByRole("slider", { name: "Deepest depth shown" })).toHaveAttribute("aria-valuenow", "23");
  // Let the volume stream in and draw; any WebGL or decode error fails the test.
  await page.waitForLoadState("networkidle");
  // a deep stack over a small field can be drawn deeper than true; the axes still read true µm
  const drawn = settings.getByRole("radiogroup", { name: "Depth drawn" });
  await drawn.getByRole("radio", { name: "×5" }).click();
  await expect(settings.getByText("Depth drawn 5 times its length; the axes give true µm.")).toBeVisible();
  await expect(viewer(page).locator("canvas").first()).toBeVisible();
  await drawn.getByRole("radio", { name: "True" }).click();
  await expect(settings.getByText(/Depth drawn \d+ times/)).toHaveCount(0);

  await mode.getByRole("radio", { name: "Slice" }).click();
  await expect(depthSlider(page)).toBeVisible();
});
