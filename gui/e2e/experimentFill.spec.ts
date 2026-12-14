// What Experiment says of a filled folder before the run (r16 app F2, F3, depth D-4): it opens on the analysis the first
// stack's channel names suit, counts each image of a multi-image file as the run does, and asks about a file named
// like a blank that sits beside the condition folders.

import path from "node:path";
import type { Page } from "@playwright/test";
import { dataRoot, expect, login, test } from "./fixtures";
import { TOKEN } from "./env";

const side = (page: Page) => page.getByRole("complementary", { name: "Analysis and run" });
const folder = (name: string) => `/experiment?folder=${encodeURIComponent(path.join(dataRoot(), name))}`;

test("a folder whose stacks name a live and a dead dye opens on Live/Dead, with no analysis chosen before", async ({ page }) => {
  // a fresh profile: no analysis remembered
  await page.goto(`/?token=${TOKEN}`);
  await expect(page).toHaveURL(/\/$/);
  await page.waitForLoadState("networkidle");
  await page.goto(folder("stains"));
  await expect(side(page).getByRole("heading", { level: 2, name: "Live/Dead viability" })).toBeVisible({ timeout: 15_000 });
});

test("each image of a multi-image file is a sample before the run, as the run measures them", async ({ page }) => {
  await login(page, folder("multiseries"));
  await page.getByRole("button", { name: /^Analysis: / }).click();
  await page.getByRole("menuitemradio", { name: "3D network and coverage" }).click();
  await expect(page.getByText("6 stacks from multiseries, in two conditions.")).toBeVisible({ timeout: 15_000 });
  await expect(page.getByText(/nothing can be tested/)).toHaveCount(0);
});

test("a depth analysis counts each image of a multi-image file too, as the run measures each as a stack", async ({ page }) => {
  await login(page, folder("multiseries"));
  await page.getByRole("button", { name: /^Analysis: / }).click();
  await page.getByRole("menuitemradio", { name: "Dye penetration with depth" }).click();
  await expect(page.getByText("6 stacks from multiseries, in two conditions.")).toBeVisible({ timeout: 15_000 });
  await expect(page.getByText(/nothing can be tested/)).toHaveCount(0);
});

test("a folder of the planes of several stacks is a condition, counted by its stacks, and planes beside another image are said", async ({ page }) => {
  await login(page, folder("planefolders"));
  await page.getByRole("button", { name: /^Analysis: / }).click();
  await page.getByRole("menuitemradio", { name: "Dye penetration with depth" }).click();
  await expect(page.getByText("7 stacks from planefolders, in three conditions.")).toBeVisible({ timeout: 15_000 });
  await expect(page.getByText(/Mixed holds 72 plane files of 3 stacks \(Series001, Series002 and Series003\) beside other images/)).toBeVisible();
});

test("a file named like a blank beside the condition folders is left out until put back, and said", async ({ page }) => {
  await login(page, folder("loose"));
  await page.getByRole("button", { name: /^Analysis: / }).click();
  await page.getByRole("menuitemradio", { name: "Dye penetration with depth" }).click();
  await expect(page.getByText(/no TRITC 1\.tif is named like a blank and belongs to no condition, so it is left out of the run: put it back/)).toBeVisible({ timeout: 15_000 });
  await expect(page.getByText("4 stacks from loose, in two conditions. One stack is left out, listed below.")).toBeVisible();
});

test("fields saved one file per channel are said beside their conditions at fill, and Run waits until a channel is left out (r19 N5)", async ({ page }) => {
  await login(page, folder("chfiles"));
  await page.getByRole("button", { name: /^Analysis: / }).click();
  await page.getByRole("menuitemradio", { name: "3D network and coverage" }).click();
  const run = side(page).getByRole("button", { name: "Run the experiment" });
  await expect(page.getByText(/3 fields are saved as one file per channel \(like Ctrl1_C0\.tif and Ctrl1_C1\.tif\)/)).toBeVisible({ timeout: 15_000 });
  await expect(page.getByText(/3 fields are saved as one file per channel \(like Drug1_C0\.tif and Drug1_C1\.tif\)/)).toBeVisible();
  await expect(run).toBeDisabled();
  // one condition settled leaves the other's problem, and Run held
  await page.getByRole("button", { name: "Leave out files like Ctrl1_C0.tif" }).click();
  await expect(page.getByText(/saved as one file per channel/)).toHaveCount(1);
  await expect(run).toBeDisabled();
  await page.getByRole("button", { name: "Leave out files like Drug1_C0.tif" }).click();
  await expect(page.getByText(/saved as one file per channel/)).toHaveCount(0);
  await expect(run).toBeEnabled();
});
