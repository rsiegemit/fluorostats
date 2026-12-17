// The dense-nuclei suggestion: a stack of packed nuclei that the default joins gets one quiet line under the Preset
// menu; Apply chooses the preset as the menu does (and the line goes), Dismiss hides it for the folder, and it stays
// hidden there. Nothing is applied by itself: the preview runs on the defaults until Apply. Fixture: spheroid/Packed.

import type { Page } from "@playwright/test";
import { expect, login, openStack, test, violations } from "./fixtures";

const inspector = (page: Page) => page.getByRole("complementary", { name: "Inspector" });
const LINE = "Looks like dense nuclei. Try the Dense nuclei (spheroids) preset.";

test("Explore suggests the dense-nuclei preset for packed nuclei: Apply sets it, Dismiss hides it for the folder", async ({ page }) => {
  test.setTimeout(120_000);
  await login(page);
  await openStack(page, ["spheroid", "Packed"], "sph1.tif");
  const panel = inspector(page);
  await panel.getByRole("combobox", { name: "Change analysis" }).selectOption("quant3d");
  const preset = panel.getByRole("combobox", { name: "Preset" });
  const hint = panel.getByRole("status").filter({ hasText: "Looks like dense nuclei" });
  await expect(hint).toHaveText(new RegExp(LINE.replace(/[.()]/g, "\\$&")), { timeout: 30_000 });
  await expect(preset).toHaveValue("none"); // suggested, never applied by itself
  await expect(panel.getByText("Up to date", { exact: true })).toBeVisible({ timeout: 30_000 });
  expect(await violations(page)).toEqual([]);
  await panel.screenshot({ path: test.info().outputPath("preset-hint.png") });

  // Apply, from the keyboard, chooses the preset as the menu does
  await hint.getByRole("button", { name: "Apply" }).focus();
  await page.keyboard.press("Enter");
  await expect(preset).toHaveValue("dense_nuclei");
  await expect(panel.getByRole("combobox", { name: "Signal threshold" })).toHaveValue("consensus");
  await expect(hint).toHaveCount(0);

  // back to None: offered again; Dismiss hides it for the folder, and opening the stack again keeps it hidden
  await preset.selectOption("none");
  await expect(hint).toBeVisible();
  await hint.getByRole("button", { name: /Dismiss/ }).click();
  await expect(hint).toHaveCount(0);
  // remembered for the folder, so the settings shown afresh (another analysis and back) keep it hidden
  expect(await page.evaluate(() => localStorage.getItem("fluorostats.presetHintDismissed"))).toContain("Packed");
  await panel.getByRole("combobox", { name: "Change analysis" }).selectOption("domains");
  await panel.getByRole("combobox", { name: "Change analysis" }).selectOption("quant3d");
  await expect(panel.getByRole("combobox", { name: "Preset" })).toHaveValue("none");
  await expect(panel.getByText("Up to date", { exact: true })).toBeVisible({ timeout: 30_000 });
  await expect(hint).toHaveCount(0);
});
