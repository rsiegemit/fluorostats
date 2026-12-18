// A number typed with its unit into a size that has one unit only (Live/Dead's background correction radius, in µm): what the row
// cannot take is refused with the reason in the track's place, the value kept, never thrown away without a word.

import { expect, login, openSettingGroups, openStack, test, violations } from "./fixtures";

test("a word that is no unit of the radius is refused with why, and entering the box again takes the sentence back", async ({ page }) => {
  test.setTimeout(90_000);
  await login(page);
  await openStack(page, ["livedead", "Day1"], "d1_1.tif");
  const panel = page.getByRole("complementary", { name: "Inspector" });
  const picker = panel.getByRole("combobox", { name: "Change analysis" });
  await expect(picker).toBeVisible();
  await picker.selectOption("viability");
  await openSettingGroups(panel);
  const box = panel.getByLabel("Background correction radius value", { exact: true });
  await box.scrollIntoViewIfNeeded();
  await expect(box).toHaveValue("Off");
  await box.fill("12 apples");
  await box.press("Enter");
  await expect(panel.getByText("Type a number in µm", { exact: true })).toBeVisible();
  // the value is kept: the box reads it back (0, while it is entered; Off once left), and nothing was set
  await expect(box).toHaveValue("0");
  await expect(panel.getByRole("slider", { name: "Background correction radius" })).toHaveCount(0);
  expect(await violations(page)).toEqual([]);
  await box.blur();
  await expect(box).toHaveValue("Off");
  await box.focus();
  await expect(panel.getByText("Type a number in µm")).toHaveCount(0);
  await expect(panel.getByRole("slider", { name: "Background correction radius" })).toBeVisible();
});
