// The command palette: ⌘K / Ctrl+K from anywhere, type to filter, Enter to go, Esc to close.

import type { Page } from "@playwright/test";
import { expect, login, openStack, test } from "./fixtures";

const palette = (page: Page) => page.getByRole("dialog", { name: "Command palette" });
const search = (page: Page) => palette(page).getByRole("combobox");

test.beforeEach(async ({ page }) => {
  await login(page);
  // The shortcut listener is live once the shell has rendered.
  await expect(page.getByRole("banner").getByRole("button", { name: "Keyboard shortcuts" })).toBeVisible();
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

test("its actions are named and nothing more, on 32 px rows with a bare glyph", async ({ page }) => {
  await page.keyboard.press("Control+k");
  const options = palette(page).getByRole("listbox", { name: "Commands" }).getByRole("option");
  for (const name of ["Run an experiment", "Open a results folder…"]) {
    const option = options.filter({ hasText: name });
    await expect(option).toHaveText(name);
    // measured once the panel has risen into place (it opens at 99 % scale)
    await expect.poll(async () => (await option.boundingBox())?.height).toBe(32);
  }
  // the words of the old description still find it
  await search(page).fill("blanks");
  await expect(options.first()).toHaveText("Run an experiment");
});

test("Esc closes it without going anywhere, and it opens again fresh", async ({ page }) => {
  await page.keyboard.press("Control+k");
  await expect(palette(page)).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(palette(page)).toBeHidden();
  await expect(page).toHaveURL(/\/$/);

  await page.keyboard.press("Meta+k");
  await expect(palette(page)).toBeVisible();
  await expect(search(page)).toHaveValue("");
  await page.keyboard.press("Escape");
  await expect(palette(page)).toBeHidden();
});

test("the top bar's search button opens it, and it finds any stack of the open dataset by name", async ({ page }) => {
  await openStack(page, ["B"], "b1.tif");
  await page.getByRole("banner").getByRole("button", { name: "Search" }).click();
  await expect(palette(page)).toBeVisible();
  await search(page).fill("b2");
  await palette(page).getByRole("option").filter({ hasText: "b2.tif" }).first().click();
  await expect(page.getByRole("heading", { level: 1, name: "b2", exact: true })).toBeVisible();
});

test("the jobs list is one click away even when nothing runs", async ({ page }) => {
  await page.getByRole("banner").getByRole("button", { name: /^Jobs/ }).click();
  await expect(page.getByRole("dialog", { name: "Jobs" })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog", { name: "Jobs" })).toHaveCount(0);
});
