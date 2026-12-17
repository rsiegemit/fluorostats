// Images that record no pixel size: Experiment says their settings in µm in pixels, as Explore's inspector does (review r1b
// M2: "0 px²" in Explore beside "0 µm²" in Experiment for the same setting).

import path from "node:path";
import { dataRoot, expect, login, test } from "./fixtures";

test("an area size limit on images with no pixel size reads px² in Experiment, as in Explore", async ({ page }) => {
  await login(page, `/experiment?folder=${encodeURIComponent(path.join(dataRoot(), "crowd", "7"))}`);
  await page.getByRole("button", { name: /^Analysis: / }).click();
  await page.getByRole("menuitemradio", { name: "2D coverage" }).click();
  const side = page.getByRole("complementary", { name: "Analysis and run" });
  // one row for the size limit in pixels or in µm²: on images with no pixel size both are pixels, so no unit to choose
  const box = side.getByLabel("Ignore specks smaller than value", { exact: true });
  await expect(box).toBeVisible({ timeout: 30_000 });
  await expect(box.locator("xpath=..")).toContainText("px", { timeout: 30_000 });
  await expect(box.locator("xpath=..")).not.toContainText("µm");
  await expect(side.getByRole("combobox", { name: "Ignore specks smaller than unit" })).toHaveCount(0);
});
