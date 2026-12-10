// Twelve conditions on one chart: more than columns hold, so the chart is drawn in rows, every
// name level on a line of its own and inside the chart, no mean value over another, at 1280 and
// 1440 px; and the figure starts two columns (174 mm) wide, its preview inside the sheet.

import path from "node:path";
import type { Locator, Page } from "@playwright/test";
import { dataRoot, expect, login, runJob, test } from "./fixtures";

const NAMES = Array.from({ length: 12 }, (_, i) => `Group ${String(i + 1).padStart(2, "0")}`);

test.describe.configure({ mode: "default" });

let jobId = "";
test.beforeAll(async () => {
  test.setTimeout(150_000);
  const job = await runJob({ kind: "quant2d", label: `E2E twelve ${Date.now()}`, input_dir: path.join(dataRoot(), "twelve"), params: { workers: "1" } });
  expect(job.status).toBe("succeeded");
  jobId = job.id;
});

/** Each name's room and each mean value's box, as the chart drew them. */
async function layout(chart: Locator) {
  return chart.evaluate((svg) => {
    const box = svg.getBoundingClientRect();
    const texts = (cls: RegExp) => Array.from(svg.querySelectorAll("text")).filter((t) => cls.test(t.getAttribute("class") ?? ""));
    const rect = (e: Element) => e.getBoundingClientRect();
    return {
      svg: { left: box.left, right: box.right },
      names: texts(/_name_/).map((t) => ({ top: rect(t).top, angled: /rotate/.test(t.getAttribute("transform") ?? ""), width: (t as SVGTextElement).getBBox().width, px: parseFloat(getComputedStyle(t).fontSize), right: rect(t).right })),
      means: texts(/_meanValue_/).map((t) => ({ left: rect(t).left, right: rect(t).right, top: rect(t).top, bottom: rect(t).bottom })),
    };
  });
}

function expectReadable(l: Awaited<ReturnType<typeof layout>>) {
  expect(l.names).toHaveLength(NAMES.length);
  const rows = [...l.names].sort((a, b) => a.top - b.top);
  for (const [i, n] of rows.entries()) {
    expect(n.angled, "a name in a row is level").toBe(false);
    if (i > 0) expect(n.top - rows[i - 1]!.top, "names a line apart").toBeGreaterThanOrEqual(n.px);
    expect(n.right, "a name inside the chart").toBeLessThanOrEqual(l.svg.right + 1);
  }
  for (const [i, a] of l.means.entries()) {
    for (const b of l.means.slice(i + 1)) {
      const apart = a.right <= b.left || b.right <= a.left || a.bottom <= b.top || b.bottom <= a.top;
      expect(apart, "two mean values overlap").toBe(true);
    }
  }
}

const panel = (page: Page) => page.getByRole("region", { name: "Run" }).getByRole("tabpanel").getByRole("region", { name: /^Area fraction/ });

for (const width of [1440, 1280]) {
  test(`twelve conditions stay readable on the board at ${width} px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await login(page, `/results?job=${jobId}`);
    const chart = panel(page).getByRole("group", { name: /^Area fraction\. Group 01: mean / });
    await expect(chart).toBeVisible({ timeout: 30_000 });
    expectReadable(await layout(chart));
  });
}

test("the figure of twelve conditions starts two columns (174 mm) wide, inside its sheet", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await login(page, `/results?job=${jobId}`);
  await panel(page).getByRole("button", { name: "Make a figure" }).click();
  const sheet = page.getByRole("dialog", { name: "Make a figure" });
  await expect(sheet.getByRole("combobox", { name: "Width" })).toHaveValue("two");
  await expect(sheet.getByRole("combobox", { name: "Width" }).locator("option:checked")).toHaveText("Two columns, 174 mm");
  const figure = sheet.getByRole("img", { name: /^Area fraction\. Group 01: mean/ });
  await expect(figure).toBeVisible();
  expectReadable(await layout(figure));
  const [fig, box] = await Promise.all([figure.boundingBox(), sheet.boundingBox()]);
  expect(fig!.x + fig!.width, "the preview inside the sheet").toBeLessThanOrEqual(box!.x + box!.width + 1);
});
