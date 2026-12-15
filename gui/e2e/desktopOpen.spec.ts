// What the desktop app does with a folder the system hands it (Open With, the Dock icon, `open -a`): the dataset open
// before leaves nothing behind when the folder holds no stack, and a dataset opens on a stack its own analysis can measure
// (r35 desktop-window F2 and F3).

import path from "node:path";
import { asDesktopApp, opened, windowTitle } from "./desktopHost";
import { dataRoot, expect, test } from "./fixtures";
import { TOKEN } from "./env";

const inFixtures = (...parts: string[]) => path.join(dataRoot(), ...parts);

test("a folder with no stack of its own clears the dataset open before, and offers what it holds (r35 desktop-window F2)", async ({ page }) => {
  await asDesktopApp(page);
  await page.goto(`/?token=${TOKEN}`);
  await expect(page).toHaveURL(/\/$/);
  const rail = page.getByRole("complementary", { name: "Stacks" });
  const library = page.getByRole("dialog", { name: "Library" });

  await opened(page, inFixtures("experiment"));
  await expect(rail).toBeVisible();
  await expect.poll(() => windowTitle(page)).toBe("experiment — FluoroStats");

  // a folder of tables: its tables are offered, and the stacks of the dataset before are gone with its rail, preview and date
  await opened(page, inFixtures("tables"));
  await expect(library.getByText(/^This folder holds tables/)).toBeVisible();
  await expect(rail).toHaveCount(0);
  await expect(page.getByRole("region", { name: "Viewer" })).toHaveCount(0);
  await expect(page.getByRole("banner").locator("[class*=docDate]")).toHaveCount(0);
  await expect.poll(() => windowTitle(page)).toBe("tables — FluoroStats");

  // a folder whose stacks are in sub-folders, two levels down: its folders are offered, as the library does
  await opened(page, inFixtures("experiment"));
  await expect(rail).toBeVisible();
  await opened(page, inFixtures("batches"));
  await expect(library.getByRole("listbox", { name: "Files in batches" })).toBeVisible();
  await expect(rail).toHaveCount(0);
  await expect.poll(() => windowTitle(page)).toBe("batches — FluoroStats");
});

test("a dataset opens on a stack imaged like its neighbours, never on its odd one out whose preview fails (r35 desktop-window F3)", async ({ page }) => {
  // a fresh profile, as `login` would not leave it: no analysis chosen before, so the data's own rule decides
  await asDesktopApp(page);
  await page.goto(`/?token=${TOKEN}`);
  await expect(page).toHaveURL(/\/$/);
  await opened(page, inFixtures("addon"));
  const inspector = page.getByRole("complementary", { name: "Inspector" });
  // a0 (DAPI, Alexa Fluor 647) is first by name: the dataset's usual stack (a Live/Dead pair) opens instead
  await expect(page.getByRole("heading", { level: 1, name: "a1", exact: true })).toBeVisible();
  await expect(inspector.getByRole("heading", { name: /Live\/Dead viability/ })).toBeVisible({ timeout: 15_000 });
  await expect(page.getByText(/Preview failed/)).toHaveCount(0);
});
