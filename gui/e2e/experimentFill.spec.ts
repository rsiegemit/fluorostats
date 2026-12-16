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

test("fields saved one file per channel are said at fill, and one button per channel leaves that channel out of every condition (r19 N5, r21 N14)", async ({ page }) => {
  await login(page, folder("chfiles"));
  await page.getByRole("button", { name: /^Analysis: / }).click();
  await page.getByRole("menuitemradio", { name: "3D network and coverage" }).click();
  const run = side(page).getByRole("button", { name: "Run the experiment" });
  // the six fields of both conditions are one problem, said once, with a button per channel
  await expect(page.getByText(/6 fields are saved as one file per channel \(like Ctrl1_C0\.tif and Ctrl1_C1\.tif\)/)).toBeVisible({ timeout: 15_000 });
  await expect(page.getByRole("button", { name: /^Leave out files like / })).toHaveCount(2);
  await expect(run).toBeDisabled();
  // one click leaves channel 0 out of both conditions, which settles every field
  await page.getByRole("button", { name: "Leave out files like Ctrl1_C0.tif" }).click();
  await expect(page.getByText(/saved as one file per channel/)).toHaveCount(0);
  await expect(run).toBeEnabled();
});

test("filling a folder never shows another analysis, or a left-out list, before its own is known", async ({ page }) => {
  // Regression (r33 real-data F1): the general analysis and the blanks it leaves out showed for seconds before Dye penetration took over.
  // The first stack is read slowly, so the time before its analysis is known is long enough to sample; the page is sampled every
  // 50 ms from the moment the fill starts reading, for the analysis heading and for a "Left out of the run" list.
  await page.route("**/api/stack/meta**", async (route) => {
    await new Promise((r) => setTimeout(r, 800));
    await route.continue();
  });
  await page.addInitScript(() => {
    const seen = { started: false, headings: new Set<string>(), leftOut: 0 };
    (window as unknown as { __seen: typeof seen }).__seen = seen;
    new MutationObserver(() => {
      if (document.querySelector('[aria-busy="true"][aria-label^="Reading"]')) seen.started = true;
    }).observe(document, { subtree: true, childList: true, attributes: true });
    setInterval(() => {
      if (!seen.started) return;
      const h = document.querySelector('section[aria-label="Analysis"] h2')?.textContent;
      if (h) seen.headings.add(h);
      if (/Left out of the run \(\d+\)/.test(document.body.innerText)) seen.leftOut += 1;
    }, 50);
  });
  // a fresh profile: no analysis remembered, so the first stack decides
  await page.goto(`/?token=${TOKEN}`);
  await expect(page).toHaveURL(/\/$/);
  await page.waitForLoadState("networkidle");
  await page.goto(folder("experiment"));
  await expect(side(page).getByRole("heading", { level: 2, name: "Dye penetration with depth" })).toBeVisible({ timeout: 15_000 });
  await expect(page.getByRole("region", { name: "Condition Treated" })).toBeVisible();
  await page.waitForTimeout(300);
  const seen = await page.evaluate(() => {
    const s = (window as unknown as { __seen: { started: boolean; headings: Set<string>; leftOut: number } }).__seen;
    return { started: s.started, headings: [...s.headings], leftOut: s.leftOut };
  });
  expect(seen.started).toBe(true);
  // the analysis heading is only ever its own (or the placeholder before it), and no left-out list came and went
  expect(seen.headings.filter((h) => h !== "Dye penetration with depth" && h !== "Analysis")).toEqual([]);
  expect(seen.leftOut).toBe(0);
});

// r37 app-real N1: a depth fit that failed let Run go ahead on the catalog's windows, with nothing said; so did the
// structure sizes' fit of Bright regions
for (const [analysis, what] of [["Dye penetration with depth", "depth windows"], ["Bright regions in a material", "structure sizes"]] as const) {
  test.describe(`a fit of the ${what} that fails`, () => {
    test.use({ expectedConsoleErrors: [/Failed to load resource|503/] });

    test("holds Run with the reason, and Fit again runs it once the engine answers", async ({ page }) => {
      let broken = true;
      await page.route("**/api/fit", (route) => (broken ? route.fulfill({ status: 503, contentType: "application/json", body: JSON.stringify({ detail: "the engine is busy" }) }) : route.continue()));
      await login(page, folder("multiseries"));
      await page.getByRole("button", { name: /^Analysis: / }).click();
      await page.getByRole("menuitemradio", { name: analysis }).click();
      const run = side(page).getByRole("button", { name: "Run the experiment" });
      await expect(side(page).getByText(new RegExp(`The ${what} could not be fitted to the stacks \\(the engine is busy\\)`))).toBeVisible({ timeout: 15_000 });
      await expect(run).toBeDisabled();
      broken = false;
      await side(page).getByRole("button", { name: "Fit again" }).click();
      await expect(side(page).getByText(/could not be fitted/)).toHaveCount(0);
      await expect(run).toBeEnabled();
    });
  });
}
