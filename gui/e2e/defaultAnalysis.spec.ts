// A first-time user's Experiment opens on the general analysis, never on one made for a single kind of
// experiment, and the analysis chosen is the one the next visit opens on.

import { expect, test } from "./fixtures";
import { TOKEN } from "./env";

test("a fresh profile opens Experiment on the general analysis and remembers the one chosen", async ({ page }) => {
  // no `login`: it gives the other specs a remembered analysis
  await page.goto(`/?token=${TOKEN}`);
  await expect(page).toHaveURL(/\/$/);
  await page.waitForLoadState("networkidle");
  await page.goto("/experiment");
  const side = page.getByRole("region", { name: "Analysis" });
  await expect(side.getByRole("heading", { level: 2, name: "3D network and coverage" })).toBeVisible();
  await side.getByRole("button", { name: "Change" }).click();
  await page.getByRole("menuitemradio", { name: "Dye penetration with depth" }).click();
  await expect(side.getByRole("heading", { level: 2, name: "Dye penetration with depth" })).toBeVisible();
  // a new window: the experiment being set up is gone, the choice is not
  const next = await page.context().newPage();
  await next.goto("/experiment");
  await expect(next.getByRole("region", { name: "Analysis" }).getByRole("heading", { level: 2, name: "Dye penetration with depth" })).toBeVisible();
});
