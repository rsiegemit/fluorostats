// A first-time user's Experiment opens on the general analysis, never on one made for a single kind of
// experiment, and the analysis chosen is the one the next visit opens on. Explore settles its default once
// per dataset: each dataset opened later opens on its own.

import type { Page } from "@playwright/test";
import { dataRoot, expect, fileRow, libraryList, showLibrary, test } from "./fixtures";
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

/** From the library's top folder, open `file` in `folders`. */
async function openFrom(page: Page, folders: string[], file: string) {
  const sheet = await showLibrary(page);
  const top = sheet.getByRole("button", { name: "data", exact: true });
  if (await top.isVisible()) await top.click();
  let here = "data";
  for (const folder of folders) {
    await fileRow(libraryList(page, here), folder).dblclick();
    here = folder;
  }
  await fileRow(libraryList(page, here), file).click();
  await expect(page.getByRole("heading", { level: 1, name: file.replace(/\.[^.]+$/, ""), exact: true })).toBeVisible();
}

test("each dataset opens on its own default analysis, never the one the first dataset settled on", async ({ page }) => {
  // the Live/Dead fixture's channels named as a microscope names a live and a dead dye (its TIFFs name none)
  await page.route(/\/api\/stack\/meta\?/, async (route) => {
    const asked = new URL(route.request().url()).searchParams.get("path") ?? "";
    if (!asked.includes(`${dataRoot()}/livedead/`)) return route.continue();
    const meta = await (await route.fetch()).json();
    const names = ["Calcein AM", "Ethidium homodimer"];
    return route.fulfill({ json: { ...meta, channels: meta.channels.map((c: { index: number }) => ({ ...c, name: names[c.index] ?? "" })) } });
  });
  // and the same names in the stack headers the dataset's usual channels are read from
  await page.route(/\/api\/stack\/headers/, async (route) => {
    const headers = (await (await route.fetch()).json()) as { path: string; imaging: { channels: string[] } | null }[];
    const names = ["Calcein AM", "Ethidium homodimer"];
    return route.fulfill({
      json: headers.map((h) => (h.imaging && h.path.includes(`${dataRoot()}/livedead/`) ? { ...h, imaging: { ...h.imaging, channels: h.imaging.channels.map((_, i) => names[i] ?? "") } } : h)),
    });
  });
  // a fresh profile: no analysis chosen before
  await page.goto(`/?token=${TOKEN}`);
  await expect(page).toHaveURL(/\/$/);
  const picker = page.getByRole("complementary", { name: "Inspector" }).getByRole("combobox", { name: "Change analysis" });
  // one channel, a z-stack, a blank beside it: the dye's penetration
  await openFrom(page, ["experiment", "Control"], "c1.tif");
  await expect(picker).toHaveValue("depth");
  // another stack of the same dataset keeps it
  await openFrom(page, ["experiment", "Treated"], "t1.tif");
  await expect(picker).toHaveValue("depth");
  // a live and a dead dye: Live/Dead, not the first dataset's analysis
  await openFrom(page, ["livedead", "Day1"], "d1_1.tif");
  await expect(picker).toHaveValue("viability");
  // one channel and no blank: the general analysis for a z-stack
  await openFrom(page, ["quant", "Control"], "c1.tif");
  await expect(picker).toHaveValue("quant3d");
  // and Experiment, set up from here, takes this dataset's analysis
  await page.getByRole("navigation", { name: "Workspaces" }).getByRole("link", { name: "Experiment", exact: true }).click();
  await expect(page.getByRole("region", { name: "Analysis" }).getByRole("heading", { level: 2, name: "3D network and coverage" })).toBeVisible();
});
