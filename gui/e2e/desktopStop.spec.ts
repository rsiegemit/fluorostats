// Stop in the desktop app: the system's sheet asks, and its answer decides (the stand-in answers as asked: the run is
// stopped on OK, kept on Cancel).

import path from "node:path";
import type { Page } from "@playwright/test";
import { asDesktopApp } from "./desktopHost";
import { dataRoot, expect, login, test } from "./fixtures";

/** Start a 3D network run of the experiment folder and return its job id, the running page shown. */
async function startRun(page: Page): Promise<string> {
  await login(page, `/experiment?folder=${encodeURIComponent(path.join(dataRoot(), "experiment"))}`);
  await page.getByRole("button", { name: /^Analysis: / }).click();
  await page.getByRole("menuitemradio", { name: "3D network and coverage" }).click();
  const side = page.getByRole("complementary", { name: "Analysis and run" });
  await side.getByRole("textbox", { name: "Run name" }).fill(`E2E desktop stop ${Date.now()}`);
  const sent = page.waitForResponse((r) => r.url().endsWith("/api/jobs") && r.request().method() === "POST");
  // its blanks, asked about before Run while they are copies of one name: left out of the samples
  await side.getByRole("button", { name: "Use as blanks" }).click();
  const run = side.getByRole("button", { name: "Run the experiment" });
  await expect(run).toBeEnabled({ timeout: 15_000 });
  await run.click();
  return ((await (await sent).json()) as { id: string }).id;
}

for (const answer of ["ok", "cancel"] as const) {
  test(`Stop in the desktop app asks with the system's sheet, and ${answer === "ok" ? "OK stops the run" : "Cancel keeps it"}`, async ({ page }) => {
    await asDesktopApp(page, { sheetAnswer: answer });
    const id = await startRun(page);
    const stops: string[] = [];
    page.on("request", (r) => void (r.url().endsWith(`/api/jobs/${id}/cancel`) && stops.push(r.method())));
    await page.getByRole("button", { name: "Stop the run" }).first().click();
    // the system's sheet asked (never the page's own question), and its answer decided
    await expect(page.getByRole("group", { name: "Stop the run?" })).toHaveCount(0);
    if (answer === "ok") await expect.poll(() => stops.length).toBe(1);
    else {
      await page.waitForTimeout(500); // no request is sent on Cancel: the time one would take
      expect(stops).toEqual([]);
    }
  });
}
