// Explore's counted objects where the browser has no WebGL 2, as a GPU-less machine's Firefox (CI's): 3D says it cannot
// draw there and asks for no surface, and the slice view keeps the objects. Firefox goes without WebGL by its own switch,
// as a page script cannot replace its canvas (an init script's function is not callable from the page there); the
// other browsers by a canvas that gives no WebGL 2.

import { expect, login, objectsOverlay as overlay, splitPacked, test } from "./fixtures";

test.use({ launchOptions: { firefoxUserPrefs: { "webgl.disabled": true } } });

test("3D says it cannot draw here and asks for no surface; the slice view keeps the objects", async ({ page, browserName }) => {
  test.setTimeout(120_000);
  if (browserName !== "firefox")
    await page.addInitScript(() => {
      const own = HTMLCanvasElement.prototype.getContext;
      HTMLCanvasElement.prototype.getContext = function (this: HTMLCanvasElement, kind: string, ...rest: unknown[]) {
        return kind === "webgl2" ? null : (own as (...a: unknown[]) => RenderingContext | null).call(this, kind, ...rest);
      } as typeof own;
    });
  await login(page);
  await splitPacked(page);
  const meshes: string[] = [];
  page.on("request", (r) => void (r.url().includes("/mesh?") && meshes.push(r.url())));
  await page.getByRole("radio", { name: "3D" }).click();
  await expect(page.getByText("3D needs WebGL 2, which this browser has turned off")).toBeVisible();
  await page.getByRole("radio", { name: "Slice" }).click();
  await expect(overlay(page)).toHaveAttribute("src", /\/objects-overlay\?/);
  expect(meshes).toEqual([]);
});
