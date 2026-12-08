// The command palette: ⌘K / Ctrl+K from anywhere, type to filter, Enter to go, Esc to close.

import type { Page } from "@playwright/test";
import { expect, login, test } from "./fixtures";

const palette = (page: Page) => page.getByRole("dialog", { name: "Command palette" });
const search = (page: Page) => palette(page).getByRole("combobox");

test.beforeEach(async ({ page }) => {
  await login(page);
  // The shortcut listener is live once the shell has rendered.
  await expect(page.getByRole("button", { name: /Open a stack, run an analysis/ })).toBeVisible();
});

for (const shortcut of ["Meta+k", "Control+k"]) {
  test(`${shortcut} opens it; "experiment" and Enter go to Experiment`, async ({ page }) => {
    await expect(page).toHaveURL(/\/$/);
    await page.keyboard.press(shortcut);
    await expect(palette(page)).toBeVisible();
    await expect(search(page)).toBeFocused();

    await search(page).fill("experiment");
    const options = palette(page).getByRole("listbox", { name: "Commands" }).getByRole("option");
    await expect(options.first()).toHaveAttribute("aria-selected", "true");
    await expect(options.first()).toContainText(/^(Run an experiment|Go to Experiment)/);
    await page.keyboard.press("Enter");

    await expect(page).toHaveURL(/\/experiment$/);
    await expect(palette(page)).toBeHidden();
    await expect(
      page.getByRole("navigation", { name: "Workspaces" }).getByRole("link", { name: "Experiment", exact: true }),
    ).toHaveAttribute("aria-current", "page");
  });
}

test("Esc closes it without going anywhere, and the top-bar button opens it too", async ({ page }) => {
  await page.keyboard.press("Control+k");
  await expect(palette(page)).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(palette(page)).toBeHidden();
  await expect(page).toHaveURL(/\/$/);

  await page.getByRole("button", { name: /Open a stack, run an analysis/ }).click();
  await expect(palette(page)).toBeVisible();
  await expect(search(page)).toHaveValue("");
  await page.keyboard.press("Escape");
  await expect(palette(page)).toBeHidden();
});
