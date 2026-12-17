// Folders named as dates, each holding the same file names (r29 real-data N34): the fill says the file names read as
// conditions, and one button reads them so, with an Undo, recorded as --condition-from filename names them.

import path from "node:path";
import type { Page } from "@playwright/test";
import { dataRoot, expect, login, test } from "./fixtures";

const side = (page: Page) => page.getByRole("complementary", { name: "Analysis and run" });
const names = (page: Page) => page.getByRole("textbox", { name: /^(Name of .*|Condition name)$/ });

test("folders named as dates are read as the conditions the file names say, with an Undo, and the run is sent so", async ({ page }) => {
  await login(page, `/experiment?folder=${encodeURIComponent(path.join(dataRoot(), "sessions"))}`);
  await page.getByRole("button", { name: /^Analysis: / }).click();
  await page.getByRole("menuitemradio", { name: "3D network and coverage" }).click();
  await expect(page.getByText(/read as dates or batches, not what was done, yet the file names read as Ctrl \(4 stacks\) and Drug \(4 stacks\)/)).toBeVisible({ timeout: 15_000 });
  await expect(names(page)).toHaveCount(2);
  await expect(names(page).first()).toHaveValue("2026-03-01");

  // one click: a condition of each name, every stack kept, the note that offered it gone
  const split = page.getByRole("button", { name: "Split by file name" });
  await split.click();
  await expect(names(page)).toHaveCount(2);
  await expect(names(page).first()).toHaveValue("Ctrl");
  await expect(names(page).nth(1)).toHaveValue("Drug");
  await expect(page.getByText(/read as dates or batches/)).toHaveCount(0);
  await expect(split).toHaveCount(0);
  await expect(page.getByText("8 stacks from sessions, in two conditions.")).toBeVisible();

  // Undo puts the date folders back, and the offer with them
  const undo = page.getByRole("group", { name: /Conditions read from the file names: Ctrl and Drug/ });
  await undo.getByRole("button", { name: "Undo" }).click();
  await expect(names(page).first()).toHaveValue("2026-03-01");
  await expect(split).toBeVisible();

  // the run goes with each condition recorded as named by the file names
  await split.click();
  const run = side(page).getByRole("button", { name: "Run the experiment" });
  await expect(run).toBeEnabled({ timeout: 15_000 });
  const sent = page.waitForRequest((r) => r.url().endsWith("/api/jobs") && r.method() === "POST");
  await run.click();
  const groups = (await sent).postDataJSON().groups as { name: string; named_by?: string }[];
  expect(groups.map((g) => [g.name, g.named_by])).toEqual([
    ["Ctrl", "filename"],
    ["Drug", "filename"],
  ]);
});

// r31 real-data G-1: both days hold Ctrl_1 ... Drug_2, so a condition after the split held two stacks of each name, all
// labelled alike, and six "Two samples are labelled" problems blocked Run with the tiles reading "1 2 1 2".
test("stacks of one name from different date folders are labelled apart by their folder, and Run is not blocked", async ({ page }) => {
  await login(page, `/experiment?folder=${encodeURIComponent(path.join(dataRoot(), "sessions"))}`);
  await page.getByRole("button", { name: /^Analysis: / }).click();
  await page.getByRole("menuitemradio", { name: "Dye penetration with depth" }).click();
  // the check of the split manifest; a slow machine can still be checking the one named by date
  const checked = page.waitForResponse(
    (r) =>
      r.url().includes("/api/manifests/validate") &&
      r.request().method() === "POST" &&
      (r.request().postDataJSON()?.manifest?.groups ?? []).some((g: { name: string }) => g.name === "Ctrl"),
  );
  await page.getByRole("button", { name: "Split by file name" }).click();
  const asked = (await checked).request().postDataJSON().manifest.groups as { name: string; stacks: { label: string; path: string }[] }[];
  await expect(page.getByText(/Two samples are labelled/)).toHaveCount(0);
  await expect(page.getByText(/Fix the \d+ problems?/)).toHaveCount(0);
  await expect(side(page).getByRole("button", { name: "Run the experiment" })).toBeEnabled({ timeout: 15_000 });
  // the manifest the run is checked with: each label keeps its folder, none repeats within a condition
  expect(asked.map((g) => g.name)).toEqual(["Ctrl", "Drug"]);
  for (const g of asked) {
    expect(g.stacks).toHaveLength(4);
    expect(new Set(g.stacks.map((st) => st.label)).size).toBe(4);
    for (const st of g.stacks) expect(st.label).toContain(path.basename(path.dirname(st.path)));
  }
});

test("a condition renamed after the split is no longer recorded as read from the file names", async ({ page }) => {
  await login(page, `/experiment?folder=${encodeURIComponent(path.join(dataRoot(), "sessions"))}`);
  await page.getByRole("button", { name: /^Analysis: / }).click();
  await page.getByRole("menuitemradio", { name: "3D network and coverage" }).click();
  await page.getByRole("button", { name: "Split by file name" }).click();
  await names(page).first().fill("Vehicle");
  await names(page).first().blur();
  const run = side(page).getByRole("button", { name: "Run the experiment" });
  await expect(run).toBeEnabled({ timeout: 15_000 });
  const sent = page.waitForRequest((r) => r.url().endsWith("/api/jobs") && r.method() === "POST");
  await run.click();
  const groups = (await sent).postDataJSON().groups as { name: string; named_by?: string }[];
  expect(groups.map((g) => g.named_by)).toEqual([undefined, undefined]);
});
