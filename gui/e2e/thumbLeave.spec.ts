// Leaving a page while its stacks' pictures are still on their way: WebKit failed each as "…/api/stack/thumb… due to
// access control checks", 24 page errors over a walk through the app (r14 walk-2 L-f). The pictures are dropped first.

import path from "node:path";
import { dataRoot, expect, login, test } from "./fixtures";

test("leaving pages while their pictures load raises no error for a picture", async ({ page, consoleErrors }) => {
  await login(page);
  const folders = ["B", "experiment", "nested"].map((f) => `/experiment?folder=${encodeURIComponent(path.join(dataRoot(), f))}`);
  for (const to of [...folders, "/", ...folders]) {
    await page.goto(to);
    // leave as soon as the first picture is asked for, while the rest are on their way
    await page.waitForRequest((r) => r.url().includes("/api/stack/thumb"), { timeout: 5_000 }).catch(() => undefined);
  }
  await page.goto("/");
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  expect(consoleErrors.filter((e) => e.includes("/api/stack/thumb"))).toEqual([]);
});
