// A stack open in Explore whose folder is renamed while another screen shows: coming back says it is missing, with the
// ways on (the Library, or put it away), instead of drawing it from what was read before and failing in the panels beside
// it. The one probe that finds out is the stack's meta; no picture of a stack that is gone is asked for (r35 prep L-q).

import { cpSync, renameSync, rmSync } from "node:fs";
import path from "node:path";
import { dataRoot, expect, login, openStack, test } from "./fixtures";

test.use({ expectedConsoleErrors: [/status of 404/] });

test("a stack whose folder was renamed while Experiment showed is said missing on return to Explore, with a way on", async ({ page }, testInfo) => {
  // one folder per browser: the three projects run side by side over the same fixtures
  const name = `moved-while-away-${testInfo.project.name}`;
  const here = path.join(dataRoot(), name);
  const away = path.join(dataRoot(), `${name}-renamed`);
  cpSync(path.join(dataRoot(), "experiment", "Control"), here, { recursive: true });
  try {
    await login(page);
    await openStack(page, [name], "c1.tif");
    await page.getByRole("link", { name: "Experiment", exact: true }).click();
    await expect(page).toHaveURL(/\/experiment/);
    // the slices Explore was still fetching ahead have landed: only what the return asks for is counted below
    await page.waitForLoadState("networkidle");
    renameSync(here, away);

    const failed: string[] = [];
    page.on("response", (r) => {
      if (r.status() >= 400) failed.push(`${r.status()} ${new URL(r.url()).pathname}`);
    });
    await page.getByRole("link", { name: "Explore", exact: true }).click();
    await expect(page.getByText("c1 is missing.")).toBeVisible();
    await expect(page.getByText(`Last seen in data › ${name}. It was moved, renamed or deleted since it was opened.`)).toBeVisible();
    await expect(page.getByRole("button", { name: "Show Library" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Close c1" })).toBeVisible();
    // the stage no longer draws the stack, and only the stack's own probe was refused: no picture of it was asked for
    await expect(page.getByRole("group", { name: /Arrow keys step a slice/ })).toHaveCount(0);
    await page.waitForLoadState("networkidle");
    expect(failed.filter((f) => !f.endsWith("/api/stack/meta"))).toEqual([]);
    // the way on: the Library opens
    await page.getByRole("button", { name: "Show Library" }).click();
    await expect(page.getByRole("dialog", { name: "Library" })).toBeVisible();
  } finally {
    rmSync(here, { recursive: true, force: true });
    rmSync(away, { recursive: true, force: true });
  }
});
