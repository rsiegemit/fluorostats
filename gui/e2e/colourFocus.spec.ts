// The colour menu hands focus back to its dot when it closes: with the ring drawn when a key closed it, whatever opened it (Firefox
// kept none after Escape on a menu a pointer had opened, WebKit none after Enter on a colour), and without it when a pointer chose one.

import path from "node:path";
import type { Page } from "@playwright/test";
import { dataRoot, expect, login, test } from "./fixtures";

const dot = (page: Page) => page.getByRole("region", { name: "Condition Control" }).getByRole("button", { name: "Colour of Control" });
// the ring as it is drawn: an outline, whatever the engine thinks :focus-visible is (WebKit has no `focus({ focusVisible })`)
const ringed = (page: Page) =>
  dot(page).evaluate((el) => {
    const css = getComputedStyle(el);
    return css.outlineStyle !== "none" && parseFloat(css.outlineWidth) > 0;
  });

test.beforeEach(async ({ page }) => {
  await login(page, `/experiment?folder=${encodeURIComponent(path.join(dataRoot(), "experiment"))}`);
  await expect(dot(page)).toBeVisible();
});

test("Escape on a menu a pointer opened returns focus to the dot with its ring", async ({ page }) => {
  await dot(page).click();
  await expect(page.getByRole("radiogroup", { name: "Colour of Control" })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("radiogroup", { name: "Colour of Control" })).toHaveCount(0);
  await expect(dot(page)).toBeFocused();
  expect(await ringed(page)).toBe(true);
});

test("Escape on a menu the keyboard opened, and Enter on a colour, return focus to the dot with its ring", async ({ page }) => {
  await dot(page).focus();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("radiogroup", { name: "Colour of Control" })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(dot(page)).toBeFocused();
  expect(await ringed(page)).toBe(true);
  await page.keyboard.press("Enter");
  await expect(page.getByRole("radiogroup", { name: "Colour of Control" })).toBeVisible();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("radiogroup", { name: "Colour of Control" })).toHaveCount(0);
  await expect(dot(page)).toBeFocused();
  expect(await ringed(page)).toBe(true);
});

test("Enter on a colour of a menu a pointer opened returns focus to the dot with its ring", async ({ page }) => {
  await dot(page).click();
  await expect(page.getByRole("radiogroup", { name: "Colour of Control" })).toBeVisible();
  await page.keyboard.press("ArrowRight");
  await page.keyboard.press("Enter");
  await expect(page.getByRole("radiogroup", { name: "Colour of Control" })).toHaveCount(0);
  await expect(dot(page)).toBeFocused();
  expect(await ringed(page)).toBe(true);
});

test("a colour chosen with the pointer returns focus to the dot with no ring", async ({ page }) => {
  await dot(page).click();
  await page.getByRole("radiogroup", { name: "Colour of Control" }).getByRole("radio", { name: "Reddish purple" }).click();
  await expect(dot(page)).toBeFocused();
  expect(await ringed(page)).toBe(false);
});
