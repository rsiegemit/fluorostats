// Explore: answering the planes question one way and then the other, with an analysis overlay up. The overlay on screen
// belongs to the preview of the earlier reading (1 z plane as channels), so the viewer never asks it for a plane it has not.

import { expect, login, openStack, test } from "./fixtures";

test.beforeEach(async ({ page }) => login(page));

test("flipping the planes between channels and z-slices asks for no overlay plane that is not there", async ({ page }) => {
  const failed: string[] = [];
  page.on("console", (m) => m.type() === "error" && failed.push(m.text()));
  page.on("pageerror", (e) => failed.push(e.message));
  page.on("response", (r) => r.status() >= 400 && failed.push(`${r.status()} ${r.url()}`));

  // the answer is kept for the file on the server the three browsers share: one file each
  const file = { chromium: "pair1.tif", firefox: "pair2.tif", webkit: "pair3.tif" }[test.info().project.name]!;
  await openStack(page, ["unlabelled", "Ctrl"], file);
  const inspector = page.getByRole("complementary", { name: "Inspector" });
  await inspector.getByRole("combobox", { name: "Analysis" }).selectOption({ label: "3D network and coverage" });
  await page.getByRole("button", { name: "Z-slices of one stack" }).click();
  const overlay = page.locator("[data-overlay-pane]");
  // the overlay is the preview's: it appears when the server has computed it, which on a runner shared by four workers took longer than 5 s
  // (and the answer is kept for the file, so a retry never asks again: the first try must wait the compute out)
  await expect(overlay.first()).toBeVisible({ timeout: 30_000 });

  for (let i = 0; i < 2; i++) {
    await page.getByRole("button", { name: "Read as channels of one image" }).click();
    await expect(page.getByRole("button", { name: "Read as z-slices of one stack" })).toBeVisible();
    await page.getByRole("button", { name: "Read as z-slices of one stack" }).click();
    await expect(page.getByRole("button", { name: "Read as channels of one image" })).toBeVisible();
    await expect(inspector.getByText("Up to date", { exact: true })).toBeVisible();
  }
  expect(failed).toEqual([]);
});
