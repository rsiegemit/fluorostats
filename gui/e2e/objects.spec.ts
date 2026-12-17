// The objects a preview counted, in Explore: each in its own colour on the slice and in 3D, the one under the pointer
// by number and size, a switch back to everything found, and the objects saved as a label image. Fixture: dense/Packed,
// a stack of touching nuclei that the intensity seeds split.

import path from "node:path";
import { dataRoot, expect, login, objectsOverlay as overlay, runJob, showView, splitPacked, test, violations } from "./fixtures";
import { asDesktopApp, opened } from "./desktopHost";
import { TOKEN } from "./env";

test("Explore shows each counted object in its own colour, the one under the pointer, and saves them as labels", async ({ page }) => {
  test.setTimeout(120_000);
  await login(page);
  await splitPacked(page);

  // the objects show at once, counted as the readout counts them
  const show = page.getByRole("radiogroup", { name: "Outlines show" });
  await expect(show.getByRole("radio", { name: "Objects" })).toHaveAttribute("aria-checked", "true");
  await expect(page.getByText(/^\d+ objects?$/)).toBeVisible();
  await expect(overlay(page)).toHaveAttribute("src", /\/objects-overlay\?/);

  // the line under the image names the object under the pointer
  const image = page.getByRole("group", { name: /Arrow keys step a slice/ });
  const box = (await image.boundingBox())!;
  const line = page.locator("p[aria-live=off]").first();
  await expect(async () => {
    for (const f of [0.5, 0.35, 0.65, 0.42, 0.58]) {
      await page.mouse.move(box.x + box.width * f, box.y + box.height * f);
      await page.waitForTimeout(150);
      if ((await line.textContent())?.includes("Object")) break;
    }
    await expect(line).toHaveText(/Object \d+: [\d,]+ µm³, [\d.]+ µm across, centre at [\d.]+, [\d.]+ µm, [\d.]+ µm deep/, { timeout: 1000 });
  }).toPass({ timeout: 20_000 });

  // everything found, in the one ink, and back
  await show.getByRole("radio", { name: "Found" }).click();
  await expect(overlay(page)).toHaveAttribute("src", /\/overlay\?/);
  await expect(page.getByText(/^\d+ objects?$/)).toHaveCount(0);
  await show.getByRole("radio", { name: "Objects" }).click();
  // target-size: a settings-form row's, owned by the form's own layout work, not this view
  expect(await violations(page, ["target-size"])).toEqual([]);

  // the objects as a label image, named after the stack
  await page.getByRole("button", { name: "More view actions" }).click();
  const download = page.waitForEvent("download");
  await page.getByRole("menuitem", { name: "Save object labels…" }).click();
  const saved = await download;
  expect(saved.suggestedFilename()).toBe("p1_labels.tif");
  const bytes = await (await page.request.get(saved.url())).body();
  expect(bytes.subarray(0, 2).toString("latin1")).toMatch(/^(II|MM)$/);

  // in 3D, the surface of the objects, each vertex in its object's ink; a browser with no WebGL 2 (a GPU-less
  // machine's Firefox) says 3D cannot draw there instead, and asks for no surface (the test below)
  const webgl = await page.evaluate(() => !!document.createElement("canvas").getContext("webgl2"));
  const mesh = webgl ? page.waitForRequest((r) => r.url().includes("/mesh?") && r.url().includes("objects=true")) : null;
  await page.getByRole("radio", { name: "3D" }).click();
  if (mesh) await mesh;
  else await expect(page.getByText("3D needs WebGL 2, which this browser has turned off")).toBeVisible();
});

test("a run with Spheroid shells and depth charts nucleus density from core to rim, and offers scoring", async ({ page }) => {
  test.setTimeout(240_000);
  const params = { split_seeds: "log", spheroid_geometry: true };
  const job = await runJob({ kind: "quant3d", label: `E2E spheroid ${Date.now()}`, input_dir: path.join(dataRoot(), "dense"), params }, 180_000);
  expect(job.status).toBe("succeeded");
  await login(page, `/results?path=${encodeURIComponent(job.output_dir)}`);
  // a run that split touching objects offers scoring
  await expect(page.getByText(/Score how well this run split its objects/)).toBeVisible();
  await showView(page, "Spheroid");
  const summary = page.getByRole("tabpanel", { name: "summary" });
  await expect(summary.getByRole("heading", { name: "Nuclei from core to rim" })).toBeVisible();
  await expect(summary.getByText(/Shell, from the core \(1\) to the rim \(5\)/)).toBeVisible();
  await expect(summary.getByText(/Depth band, from the top \(1\) down \(5\)/)).toBeVisible();
  expect(await violations(page)).toEqual([]);
});

test("the desktop app's window shows the counted objects too", async ({ page }) => {
  test.setTimeout(120_000);
  await asDesktopApp(page);
  await page.goto(`/?token=${TOKEN}`);
  await expect(page).toHaveURL(/\/$/);
  // the folder handed over as Finder's Open With does: the window opens on its first stack
  await opened(page, path.join(dataRoot(), "dense", "Packed"));
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  await splitPacked(page, false);
  await expect(page.getByRole("radiogroup", { name: "Outlines show" }).getByRole("radio", { name: "Objects" })).toHaveAttribute("aria-checked", "true");
  await expect(overlay(page)).toHaveAttribute("src", /\/objects-overlay\?/);
});
