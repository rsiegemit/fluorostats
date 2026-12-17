// A depth experiment of a stack that records no z-step: the z-step Run asks for is the one its depth windows are fitted
// at, never 1 µm per slice (r40 F2b: 0–5 µm offered on a stack 2.5 µm per slice).

import path from "node:path";
import { dataRoot, expect, login, test } from "./fixtures";

test("the depth windows follow the z-step given at Run's question", async ({ page }) => {
  test.setTimeout(120_000);
  await login(page, `/experiment?folder=${encodeURIComponent(path.join(dataRoot(), "nozstep"))}`);
  const side = page.getByRole("complementary", { name: "Analysis and run" });
  await page.getByRole("button", { name: /^Analysis: / }).click();
  await page.getByRole("menuitemradio", { name: "Dye penetration with depth" }).click();
  await side.getByRole("textbox", { name: "Run name" }).fill(`E2E depth z-step ${Date.now()}`);
  const run = side.getByRole("button", { name: "Run the experiment" });
  await expect(run).toBeEnabled({ timeout: 30_000 });
  await run.click();
  await page.getByRole("textbox", { name: "Z-step (µm)" }).fill("2.5");
  const sent = page.waitForRequest((r) => r.url().endsWith("/api/jobs") && r.method() === "POST", { timeout: 60_000 });
  await page.getByRole("button", { name: "Use this z-step" }).click();
  // any question after it (the surface) is answered as offered
  const body = (await sent).postDataJSON() as { manifest: { auc_windows_um: unknown; z_step_um?: unknown } };
  // 12 slices at 2.5 µm reach 27.5 µm: windows fitted to 11 µm (1 µm per slice) would end at 5 and 10
  expect(body.manifest.auc_windows_um).not.toEqual([[0, 5], [0, 10], "full"]);
  const ends = (body.manifest.auc_windows_um as unknown[]).flatMap((w) => (Array.isArray(w) ? [w[1] as number] : []));
  expect(Math.max(...ends)).toBeGreaterThan(11);
  await page.getByRole("button", { name: "Stop the run" }).click();
  await page.getByRole("group", { name: "Stop the run?" }).getByRole("button", { name: "Stop the run" }).click();

  // the folder opened again in a new session, its settings gone: the z-step answered is remembered for its files, so the
  // ranges' help says µm, as their values are (r41 TC-2)
  await page.evaluate(() => {
    for (const key of Object.keys(localStorage)) if (key !== "fluorostats.imagingAnswers") localStorage.removeItem(key);
    sessionStorage.clear();
  });
  await login(page,`/experiment?folder=${encodeURIComponent(path.join(dataRoot(), "nozstep"))}`);
  await page.getByRole("button", { name: /^Analysis: / }).click();
  await page.getByRole("menuitemradio", { name: "Dye penetration with depth" }).click();
  const ranges = page.getByLabel("Depth ranges for the area under the curve", { exact: true });
  await expect(ranges).toHaveAccessibleDescription(/^Ranges below the surface in µm/, { timeout: 30_000 });
});
