// The library drawer opened from the keyboard: the focus is on its filter (arrow keys and typing do something, a ring shows
// where it is), and Escape puts it away and gives the focus back to what opened it.

import { expect, login, test, violations } from "./fixtures";

test("the drawer opens with the focus on its filter, the arrows reach the list, and Escape returns the focus to its opener", async ({ page }) => {
  await login(page);
  const opener = page.getByRole("button", { name: "Open a folder…" });
  await opener.focus();
  await page.keyboard.press("Enter");
  const sheet = page.getByRole("dialog", { name: "Library" });
  const filter = sheet.getByRole("textbox", { name: "Filter this folder" });
  await expect(filter).toBeFocused();
  expect(await violations(page)).toEqual([]);

  // typing filters; ArrowDown goes into the list
  const list = sheet.getByRole("listbox", { name: "Files in data" });
  await expect(list).toBeVisible();
  const all = await list.getByRole("option").count();
  await page.keyboard.type("dens");
  await expect(list.getByRole("option")).toHaveCount(2);
  expect(all).toBeGreaterThan(2);
  await page.keyboard.press("ArrowDown");
  await expect(list).toBeFocused();

  // Escape from the list puts the drawer away, and the focus goes back to the opener
  await page.keyboard.press("Escape");
  await expect(sheet).toBeHidden();
  await expect(opener).toBeFocused();
});

test("Escape in the filter clears it before it puts the drawer away", async ({ page }) => {
  await login(page);
  await page.getByRole("button", { name: "Open a folder…" }).click();
  const sheet = page.getByRole("dialog", { name: "Library" });
  const filter = sheet.getByRole("textbox", { name: "Filter this folder" });
  await expect(filter).toBeFocused();
  await page.keyboard.type("dens");
  await page.keyboard.press("Escape");
  await expect(filter).toHaveValue("");
  await expect(sheet).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(sheet).toBeHidden();
});
