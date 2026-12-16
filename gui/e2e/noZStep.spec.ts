// A stack that records its in-plane size and no z-step: Explore says its depths in slices, never in px, and never as a
// pixel size (r33 real-data N-1).

import { expect, login, openStack, test } from "./fixtures";

test("a stack with no z-step has its depth ranges and depth readouts in slices, not px", async ({ page }) => {
  await login(page);
  await openStack(page, ["nozstep"], "zonly.tif");
  const inspector = page.getByRole("complementary", { name: "Inspector" });
  await inspector.getByRole("combobox", { name: "Change analysis" }).selectOption("depth");
  await expect(inspector.getByRole("heading", { level: 2, name: "Dye penetration with depth" })).toBeVisible();
  await expect(inspector.getByText(/in slices/).first()).toBeVisible();
  await expect(inspector.getByText(/in px/)).toHaveCount(0);
  const column = page.getByRole("region", { name: "Viewer" }).getByRole("slider", { name: "Depth", exact: true });
  await expect(column).toHaveAttribute("aria-valuetext", /slices/);
  await expect(page.getByText(/z-step not calibrated/).first()).toBeVisible();
});

for (const [width, height] of [[1280, 800], [1100, 750]] as const) {
  test(`a warning under Results never scrolls the inspector off its headline at ${width}x${height} (r38 app-real R1)`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await login(page);
    await openStack(page, ["nozstep"], "zonly.tif");
    const inspector = page.getByRole("complementary", { name: "Inspector" });
    await inspector.getByRole("combobox", { name: "Change analysis" }).selectOption("depth");
    // the warning is in the panel, below its settings (it may lie below the window: the reader scrolls to it)
    await expect(inspector.getByRole("status").filter({ hasText: /no z calibration found/ })).toBeAttached();
    // two frames: a scroll the warning started on mounting has been made by then
    await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))));
    expect(await inspector.evaluate((el) => el.scrollTop), "the panel opens at its top").toBe(0);
    // the analysis's name and its numbers are on screen
    const box = await inspector.boundingBox();
    for (const shown of [inspector.getByRole("heading", { level: 2, name: "Dye penetration with depth" }), inspector.locator('dl[aria-label="Live results"]')]) {
      const at = await shown.boundingBox();
      expect(at!.y, "starts inside the panel").toBeGreaterThanOrEqual(box!.y);
      expect(at!.y + at!.height, "ends above the window's bottom").toBeLessThanOrEqual(height);
    }
  });
}
