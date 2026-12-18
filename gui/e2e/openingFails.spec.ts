// Explore when the engine cannot say a stack's dataset: a request cut on its way (WebKit drops one now and then; the
// desktop window drops one held while macOS asks for the folder) once, or every time. The inspector opens on an
// analysis either way, never on "Reading the stack to choose an analysis" for good. And a stack's tile clicked
// again while it is open keeps its picture. While the stack's folder stands in, a line says so, with a Retry.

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

  test("says it shows the stack's folder alone while the dataset cannot be read, and Retry asks again", async ({
    page,
  }) => {
    await login(page);
    let cutting = true;
    await page.route(
      (u) => u.pathname === "/api/dataset",
      (route) => (cutting ? route.abort("failed") : route.continue()),
    );
    await openStack(page, ["spheroid", "Packed"], "sph1.tif");
    const note = inspector(page).getByText(
      "Couldn’t read the whole dataset; showing this folder only.",
    );
    await expect(note).toBeVisible({ timeout: 20_000 });
    // macOS let the folder be read meanwhile: Retry has the engine's answer, and the line goes
    cutting = false;
    await inspector(page).getByRole("button", { name: "Retry" }).click();
    await expect(note).toHaveCount(0, { timeout: 15_000 });
    await expect(
      inspector(page).getByRole("combobox", { name: /^Change analysis/ }),
    ).toBeAttached({ timeout: 20_000 });
  });
});

/** The mean brightness (0–255) of `shot`, a PNG, decoded by the page (the picture is drawn by WebGL, read back as the screen shows it). */
const brightness = (page: Page, shot: Buffer) =>
  page.evaluate(async (b64) => {
    const img = new Image();
    img.src = `data:image/png;base64,${b64}`;
    await img.decode();
    const c = document.createElement("canvas");
    [c.width, c.height] = [img.width, img.height];
    const g = c.getContext("2d")!;
    g.drawImage(img, 0, 0);
    const px = g.getImageData(0, 0, c.width, c.height).data;
    let sum = 0;
    for (let i = 0; i < px.length; i += 4)
      sum += (px[i]! + px[i + 1]! + px[i + 2]!) / 3;
    return sum / (px.length / 4);
  }, shot.toString("base64"));

test("a stack's tile clicked again while it is open keeps its picture", async ({
  page,
}) => {
  await login(page);
  await openStack(page, ["spheroid", "Packed"], "sph1.tif");
  await expect(
    inspector(page).getByText("Up to date", { exact: true }),
  ).toBeVisible({ timeout: 30_000 });
  const plane = page.locator("canvas[data-pane]").first();
  const before = await brightness(page, await plane.screenshot());
  expect(before).toBeGreaterThan(20);
  await page.getByRole("button", { name: /sph1/ }).first().click();
  await page.waitForTimeout(1000);
  // it went black
  expect(await brightness(page, await plane.screenshot())).toBeGreaterThan(
    before / 2,
  );
});
