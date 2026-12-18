// A run of one condition with one stack (design r3 R3-5, R3-13, R3-14, R3-20): its values as a table, never a chart of one
// dot per measure; its objects' sizes and centres from objects.csv; and a table cut at the pane's edge says more lies beyond.
// Fixture: spheroid/Packed, one stack of touching nuclei.

import path from "node:path";
import { dataRoot, expect, login, runJob, showView, test, violations } from "./fixtures";

test("one condition's one sample is a table of its values, with its objects' sizes and centres to chart", async ({ page }) => {
  test.setTimeout(180_000);
  const job = await runJob({ kind: "quant3d", label: `E2E one sample ${Date.now()}`, input_dir: path.join(dataRoot(), "spheroid"), params: { split_seeds: "log" } }, 150_000);
  expect(job.status).toBe("succeeded");
  await login(page, `/results?path=${encodeURIComponent(job.output_dir)}`);
  const summary = page.getByRole("tabpanel", { name: "summary" });

  // the values, measures down, as the result: no card of one dot per measure
  const values = summary.getByRole("region", { name: "The sample’s values, every measure" });
  await expect(values).toBeVisible();
  await expect(values.getByRole("columnheader")).toHaveText(["Measure", "Packed"]);
  await expect(values.getByRole("row", { name: /^Objects per mm³/ })).toBeVisible();
  await expect(summary.getByRole("group", { name: /^Volume fraction\./ })).toHaveCount(0);

  // the list says once why nothing is tested; no row says it again
  const list = page.getByRole("navigation", { name: "Results" });
  await expect(list.getByText("One condition: no tests")).toBeVisible();
  await expect(list.getByText("Not tested", { exact: true })).toHaveCount(0);

  // the means view: one sample's value, its key the value alone, never "± SD" or a median of one
  await showView(page, "Means");
  const key = summary.getByRole("list", { name: "Key" });
  await expect(summary.getByText("The value of 1 sample each")).toBeVisible();
  await expect(key.getByRole("listitem")).toHaveText(["value"]);

  // the objects: a count axis, and more than the diameter to chart (size, centre)
  await showView(page, "Objects");
  const objects = summary.getByRole("combobox", { name: "Object measure" });
  await expect(objects.getByRole("option")).toContainText(["Diameter (µm)", "Volume (µm³)", "Centre, z (µm)"]);
  await expect(summary.getByText("Objects per bar")).toBeVisible();
  await expect(summary.getByRole("radiogroup", { name: "Object view" }).getByRole("radio", { name: "Two measures" })).toBeVisible();
  expect(await violations(page)).toEqual([]);

  // a narrow window: the per-object table runs past the pane's edge, and a chevron scrolls on to its other columns
  await page.setViewportSize({ width: 760, height: 600 });
  await page.getByRole("tab", { name: /^Tables/ }).click();
  const tables = page.getByRole("radiogroup", { name: "Tables" }).or(page.getByRole("combobox", { name: "Tables" }));
  if (await tables.getByRole("radio").count()) await tables.getByRole("radio", { name: /Per object/ }).click();
  else await tables.selectOption({ label: "Per object" });
  const more = page.getByRole("button", { name: "Scroll right to more columns" });
  await expect(more).toBeVisible();
  const box = page.getByRole("region", { name: /table$/ });
  const before = await box.evaluate((el) => el.scrollLeft);
  await more.click();
  await expect.poll(() => box.evaluate((el) => el.scrollLeft)).toBeGreaterThan(before);
});
