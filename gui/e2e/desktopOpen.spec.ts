// What the desktop app does with a folder the system hands it (Open With, the Dock icon, `open -a`): the dataset open
// before leaves nothing behind when the folder holds no stack, and a dataset opens on a stack its own analysis can measure
// (r35 desktop-window F2 and F3).

import path from "node:path";
import { asDesktopApp, opened, sheets, windowTitle } from "./desktopHost";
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
  // and the window says why it did not start on the first stack (r37 desktop-window O2)
  const place = page.getByText(/first stack passed over/);
  await expect(place).toBeVisible();
  await expect(place).toHaveAttribute("title", /“a0” was passed over as the first stack: it was imaged with other channels/);
});

test("a folder the system holds back says what it waits for after a few seconds, then opens when it answers (r37 desktop-window N1)", async ({ page }) => {
  await asDesktopApp(page);
  await page.goto(`/?token=${TOKEN}`);
  await expect(page).toHaveURL(/\/$/);
  // macOS answers a read of a folder under Downloads only once the person has answered its prompt: the listing of that folder waits
  const folder = inFixtures("experiment");
  let answer: () => void = () => undefined;
  const held = new Promise<void>((resolve) => (answer = resolve));
  await page.route(`**/api/files?path=${encodeURIComponent(folder)}`, async (route) => {
    await held;
    await route.continue();
  });
  await opened(page, folder);
  const notice = page.getByRole("status").filter({ hasText: /Waiting for/ });
  await expect(page.getByRole("complementary", { name: "Stacks" })).toHaveCount(0);
  await expect(notice).toBeVisible({ timeout: 8_000 });
  await expect(notice).toContainText(/Waiting for (macOS|the system) to let FluoroStats read “experiment”…/);
  answer();
  await expect(page.getByRole("complementary", { name: "Stacks" })).toBeVisible();
  await expect(notice).toHaveCount(0);
});

// WebKit gives up on a request at 60 s ("The request timed out."), and macOS holds the reads of a folder under Downloads
// while its prompt is up: held 135 s, the listing of the folder and of its parent were given up on twice, and the window
// stayed where it was with nothing said (r38 tccsim). Each give-up comes here after 2 s.
test.describe("a folder the window gives up on while the system holds it", () => {
  test.use({ expectedConsoleErrors: [/Failed to load resource|timed out/] });

  /** Give up on the listings of `folder` and of the folder holding it, the first `times` asks of each (`Infinity`: every one). */
  async function giveUp(page: import("@playwright/test").Page, folder: string, times: number) {
    const left = new Map([folder, path.dirname(folder)].map((f) => [f, times]));
    await page.route("**/api/files?*", async (route) => {
      const asked = new URL(route.request().url()).searchParams.get("path") ?? "";
      const n = left.get(asked) ?? 0;
      if (n <= 0) return route.continue();
      left.set(asked, n - 1);
      await new Promise((r) => setTimeout(r, 2000));
      await route.abort("timedout");
    });
  }

  test("asks again, says what it waits for, and opens once the system answers", async ({ page }) => {
    await asDesktopApp(page);
    await page.goto(`/?token=${TOKEN}`);
    await expect(page).toHaveURL(/\/$/);
    const folder = inFixtures("experiment");
    await giveUp(page, folder, 2);
    await opened(page, folder);
    await expect(page.getByRole("status").filter({ hasText: /Waiting for (macOS|the system) to let FluoroStats read “experiment”/ })).toBeVisible({ timeout: 8_000 });
    await expect(page.getByRole("complementary", { name: "Stacks" })).toBeVisible({ timeout: 30_000 });
    expect(await sheets(page)).toEqual([]);
  });

  test("never answered: says so in a sheet with a Retry, never a silent stay", async ({ page }) => {
    await asDesktopApp(page);
    await page.goto(`/?token=${TOKEN}`);
    await expect(page).toHaveURL(/\/$/);
    const folder = inFixtures("experiment");
    await giveUp(page, folder, Infinity);
    await opened(page, folder);
    await expect.poll(() => sheets(page), { timeout: 45_000 }).toEqual([
      { message: expect.stringMatching(/could not read “experiment” in time/), buttons: { OkCancelCustom: ["Retry", "Cancel"] } },
    ]);
    await expect(page.getByRole("status").filter({ hasText: /Waiting for/ })).toHaveCount(0);
  });
});
