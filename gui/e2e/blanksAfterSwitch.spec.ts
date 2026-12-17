// A folder filled for an analysis that takes no blank, then the analysis changed to one that does after leaving
// Experiment: its blanks are taken as a fresh fill takes them, never left out without a question (r41 TC-1).

import path from "node:path";
import type { Page } from "@playwright/test";
import { dataRoot, expect, login, test } from "./fixtures";

const condition = (page: Page, name: string) => page.getByRole("region", { name: `Condition ${name}` });

test("blanks are taken when the analysis changes to one that takes them, after leaving Experiment and coming back", async ({ page }) => {
  await login(page, `/experiment?folder=${encodeURIComponent(path.join(dataRoot(), "experiment"))}`);
  await page.getByRole("button", { name: /^Analysis: / }).click();
  await page.getByRole("menuitemradio", { name: "3D network and coverage" }).click();
  // a 3D network takes no blank: each blank is a stack of its condition
  await expect(condition(page, "Control").getByRole("button", { name: /^Blank of Control/ })).toHaveCount(0);
  await page.getByRole("navigation").getByRole("link", { name: "Explore" }).click();
  await page.getByRole("navigation").getByRole("link", { name: "Experiment" }).click();
  await page.getByRole("button", { name: /^Analysis: / }).click();
  await page.getByRole("menuitemradio", { name: "Dye penetration with depth" }).click();
  for (const name of ["Control", "Treated"]) await expect(condition(page, name).getByRole("button", { name: `Blank of ${name}: blank.tif` })).toBeVisible({ timeout: 15_000 });
  await expect(page.getByText(/choose an analysis that takes blanks/)).toHaveCount(0);
});
