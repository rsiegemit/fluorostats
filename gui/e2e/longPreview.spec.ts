// A preview that computes past the window's patience: the desktop window (WebKit) gives up on a request at 60 s, while the
// engine computes on (HT-29 with the Dense nuclei preset: 3 min). The engine's answer reaches the panel: the request is
// asked again under its ask id, and the engine answers from the computation it made for it, never "did not answer".

import type { Page } from "@playwright/test";
import { expect, login, openStack, test } from "./fixtures";

const inspector = (page: Page) => page.getByRole("complementary", { name: "Inspector" });

test.use({ expectedConsoleErrors: [/Failed to load resource|timed out/] });

test("a preview the window gave up on while the engine computed it still shows the engine's answer", async ({ page }) => {
  await login(page);
  const asks: string[] = [];
  let given = false;
  await page.route(
    (u) => /^\/api\/preview\/(domains|quant3d)$/.test(u.pathname),
    async (route) => {
      asks.push(route.request().headers()["x-fluorostats-ask"] ?? "");
      if (given) return route.continue();
      given = true;
      // the engine computes it to the end; the window has given up by then
      await route.fetch();
      await route.abort("timedout");
    },
  );
  await openStack(page, ["spheroid", "Packed"], "sph1.tif");
  await expect(inspector(page).getByText("Up to date", { exact: true })).toBeVisible({ timeout: 30_000 });
  await expect(inspector(page).getByText(/did not answer/)).toHaveCount(0);
  // asked again under the one ask id it was first asked with
  expect(asks.length).toBeGreaterThanOrEqual(2);
  expect(asks[0]).toBeTruthy();
  expect(asks[1]).toBe(asks[0]);
});
