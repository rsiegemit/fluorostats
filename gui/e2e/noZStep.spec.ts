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
