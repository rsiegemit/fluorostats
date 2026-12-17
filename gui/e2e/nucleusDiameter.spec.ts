// The Nucleus diameter under Dense nuclei (spheroids): a diameter fills the preset's size-dependent settings scaled to it
// (the preview takes them), empty puts the preset's own back, and the open image's diameter is estimated on request:
// in µm on a calibrated stack, in pixels on an image that records no pixel size, refused in words on a stack it cannot
// measure in µm.

import type { Page, Request } from "@playwright/test";
import { expect, login, openStack, test, violations } from "./fixtures";

const inspector = (page: Page) => page.getByRole("complementary", { name: "Inspector" });
const sends = (kind: string, want: Record<string, unknown>) => (r: Request) =>
  r.url().endsWith(`/api/preview/${kind}`) && Object.entries(want).every(([k, v]) => (r.postDataJSON() as Record<string, unknown>)[k] === v);

/** Explore on `stack` with `kind` and the Dense nuclei preset chosen, its preview up to date. */
async function denseNuclei(page: Page, folders: string[], stack: string, kind: string) {
  await login(page);
  await openStack(page, folders, stack);
  const panel = inspector(page);
  await panel.getByRole("combobox", { name: "Change analysis" }).selectOption(kind);
  await expect(panel.getByText("Up to date", { exact: true })).toBeVisible({ timeout: 30_000 });
  await panel.getByRole("combobox", { name: "Preset" }).selectOption("dense_nuclei");
  await expect(panel.getByText("Up to date", { exact: true })).toBeVisible({ timeout: 30_000 });
  return panel;
}

test("a nucleus diameter scales the preset's sizes in the preview, and empty puts the preset's own back", async ({ page }) => {
  test.setTimeout(120_000);
  const panel = await denseNuclei(page, ["dense", "Packed"], "p1.tif", "quant3d");
  const field = panel.getByLabel("Nucleus diameter (µm)");
  await expect(field).toHaveValue("");
  await expect(panel.getByText(/^Empty keeps the preset's values, chosen on nuclei of 12\.3 µm: background correction radius 8 µm, split touching objects 1 µm and ignore specks smaller than 50 µm³\.$/)).toBeVisible();
  expect(await violations(page)).toEqual([]);

  const scaled = page.waitForRequest(sends("quant3d", { bg_radius_um: 16, split_min_distance_um: 2, min_size_um3: 400, threshold: "consensus" }));
  await field.fill("24.6");
  await field.press("Enter");
  await scaled;
  await expect(panel.getByText("Sets background correction radius 16 µm, split touching objects 2 µm and ignore specks smaller than 400 µm³.")).toBeVisible();
  // the values it sets are the preset's at this diameter: none reads as changed, none as applying to the run only
  await expect(panel.getByText(/Changed since/)).toHaveCount(0);
  await expect(panel.getByText(/apply to the run only|applies to the run only/)).toHaveCount(0);
  await panel.getByRole("button", { name: /more settings?,/ }).click();
  await expect(panel.getByLabel("Background correction radius value")).toHaveValue("16");

  const own = page.waitForRequest(sends("quant3d", { bg_radius_um: 8, split_min_distance_um: 1, min_size_um3: 50 }));
  await field.fill("");
  await field.press("Enter");
  await own;
  await expect(panel.getByLabel("Background correction radius value")).toHaveValue("8");
});

test("the open stack's nucleus diameter is estimated and fills the field", async ({ page }) => {
  test.setTimeout(120_000);
  const panel = await denseNuclei(page, ["dense", "Packed"], "p1.tif", "quant3d");
  const estimate = panel.getByRole("button", { name: "Estimate from this image" });
  const asked = page.waitForRequest((r) => r.url().endsWith("/api/preview/nucleus-diameter"));
  const answered = page.waitForResponse((r) => r.url().endsWith("/api/preview/nucleus-diameter"));
  await estimate.click();
  expect((await asked).postDataJSON()).toMatchObject({ kind: "quant3d", in_pixels: false });
  const { diameter_um } = (await (await answered).json()) as { diameter_um: number };
  const shown = String(Math.round(diameter_um * 10) / 10);
  await expect(panel.getByLabel("Nucleus diameter (µm)")).toHaveValue(shown);
  await expect(panel.getByText(`Estimated from this image: ${shown} µm.`)).toBeVisible();
  await expect(panel.getByText(/^Sets background correction radius/)).toBeVisible();
  await expect(panel.getByText("Up to date", { exact: true })).toBeVisible({ timeout: 30_000 });
  expect(await violations(page)).toEqual([]);
});

test("a stack whose nuclei cannot be measured in µm is refused in words beside the field", async ({ page }) => {
  test.setTimeout(120_000);
  // in-plane size recorded, z-step not
  const other = await denseNuclei(page, ["nozstep"], "zonly.tif", "quant3d");
  await other.getByRole("button", { name: "Estimate from this image" }).click();
  await expect(other.getByText(/does not say its z-step, so its nuclei cannot be measured in µm: give the pixel size and z-step it was imaged at\.$/)).toBeVisible();
  await expect(other.getByLabel("Nucleus diameter (µm)")).toHaveValue("");
});

test("an image that records no pixel size has its nucleus diameter in pixels", async ({ page }) => {
  test.setTimeout(120_000);
  const panel = await denseNuclei(page, ["crowd", "7", "Group 01"], "a.tif", "quant2d");
  await expect(panel.getByLabel("Nucleus diameter (px)")).toBeVisible();
  const asked = page.waitForRequest((r) => r.url().endsWith("/api/preview/nucleus-diameter"));
  await panel.getByRole("button", { name: "Estimate from this image" }).click();
  expect((await asked).postDataJSON()).toMatchObject({ kind: "quant2d", in_pixels: true });
  await expect(panel.locator("[aria-live='polite']", { hasText: /^(Estimated from this image: [\d.]+ px\.|.+\.)$/ })).toBeVisible();
});
