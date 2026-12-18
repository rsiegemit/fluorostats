// Explore when the engine cannot say a stack's dataset: a request cut on its way (WebKit drops one now and then; the
// desktop window drops one held while macOS asks for the folder) once, or every time. The inspector opens on an
// analysis either way, never on "Reading the stack to choose an analysis" for good. And a stack's tile clicked
// again while it is open keeps its picture.

import type { Page } from "@playwright/test";
import { expect, login, openStack, test } from "./fixtures";

const inspector = (page: Page) =>
  page.getByRole("complementary", { name: "Inspector" });

/** Cut the first `times` asks of the stack's dataset on their way (`Infinity`: every one). */
async function cutDataset(page: Page, times: number): Promise<() => number> {
  let cut = 0;
  await page.route(
    (u) => u.pathname === "/api/dataset",
    (route) => (cut++ < times ? route.abort("failed") : route.continue()),
  );
  return () => cut;
}

test.describe("the dataset cut", () => {
  // each browser logs the cut request in its own words
  test.use({ expectedConsoleErrors: [/Failed to load resource/] });
  for (const [said, times] of [
    ["once", 1],
    ["every time", Infinity],
  ] as const) {
    test(`opens on an analysis when the stack's dataset is cut ${said}`, async ({
      page,
    }) => {
      await login(page);
      const asked = await cutDataset(page, times);
      await openStack(page, ["spheroid", "Packed"], "sph1.tif");
      await expect(
        inspector(page).getByRole("combobox", { name: /^Change analysis/ }),
      ).toBeAttached({ timeout: 20_000 });
      await expect(
        inspector(page).getByText("Reading the stack to choose an analysis"),
      ).toHaveCount(0);
      // a failure is kept: not asked again without end as the panel's views mount
      const n = asked();
      await page.waitForTimeout(1500);
      expect(asked()).toBe(n);
      await expect(
        inspector(page).getByRole("combobox", { name: /^Change analysis/ }),
      ).toBeAttached();
    });
  }
});

test("a stack's tile clicked again while it is open keeps its picture", async ({
  page,
}) => {
  await login(page);
  await openStack(page, ["spheroid", "Packed"], "sph1.tif");
  await expect(
    inspector(page).getByText("Up to date", { exact: true }),
  ).toBeVisible({ timeout: 30_000 });
  const viewer = page.getByRole("region", { name: "Viewer" });
  // the picture is drawn by WebGL: compared as the screen shows it (it went black, its outlines gone)
  const before = await viewer.screenshot();
  await page.getByRole("button", { name: /sph1/ }).first().click();
  await page.waitForTimeout(1000);
  expect((await viewer.screenshot()).equals(before)).toBe(true);
});
