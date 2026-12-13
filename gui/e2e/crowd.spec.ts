// Seven and twelve conditions whose means sit among their own samples and whose neighbours
// share their means: on every chart of the board, no mean value may sit on a dot, on a
// mean bar or on another value; a value with no room is said by its bar's tooltip; a count
// every chart shares is said once for the board (r12 aes N11), in one style.

import path from "node:path";
import type { Locator, Page } from "@playwright/test";
import { dataRoot, expect, login, runJob, test } from "./fixtures";

test.describe.configure({ mode: "default" });

const jobs: Record<number, string> = {};
test.beforeAll(async () => {
  test.setTimeout(240_000);
  for (const n of [7, 12]) {
    const job = await runJob({ kind: "quant2d", label: `E2E crowd ${n} ${Date.now()}`, input_dir: path.join(dataRoot(), "crowd", String(n)), params: { no_overlays: true, workers: "1" } });
    expect(job.status).toBe("succeeded");
    jobs[n] = job.id;
  }
});

/** The boxes a chart drew: its mean values, its dots and mean bars, and its count text. */
async function marks(chart: Locator) {
  return chart.evaluate((svg) => {
    const box = (e: Element) => {
      const r = e.getBoundingClientRect();
      return { left: r.left, right: r.right, top: r.top, bottom: r.bottom };
    };
    const of = (pattern: RegExp) => Array.from(svg.querySelectorAll("*")).filter((e) => pattern.test(e.getAttribute("class") ?? ""));
    return {
      values: of(/_meanValue_/).map((e) => ({ ...box(e), text: e.textContent })),
      dots: of(/_dot_/).map(box),
      bars: of(/(^|\s)_mean_/).map((e) => ({ ...box(e), title: e.querySelector("title")?.textContent ?? null })),
      counts: of(/_count_/).map((e) => e.textContent ?? ""),
    };
  });
}

type Box = { left: number; right: number; top: number; bottom: number };
const meets = (a: Box, b: Box) => a.left < b.right - 0.5 && b.left < a.right - 0.5 && a.top < b.bottom - 0.5 && b.top < a.bottom - 0.5;

async function expectClear(page: Page, n: number) {
  const charts = page.getByRole("region", { name: "Run" }).getByRole("tabpanel").getByRole("group", { name: /\. Group 01: mean / });
  await expect(charts.first()).toBeVisible({ timeout: 30_000 });
  const count = await charts.count();
  expect(count).toBeGreaterThan(1);
  for (let c = 0; c < count; c++) {
    const m = await marks(charts.nth(c));
    expect(m.bars.length).toBeGreaterThan(0);
    // most values are written; one with no room is its bar's tooltip
    expect(m.values.length).toBeGreaterThanOrEqual(Math.ceil(m.bars.length / 2));
    expect(m.values.length + m.bars.filter((b) => b.title?.startsWith("Mean ")).length).toBe(m.bars.length);
    for (const [i, v] of m.values.entries()) {
      for (const d of m.dots) expect(meets(v, d), `${v.text} on a dot`).toBe(false);
      for (const b of m.bars) expect(meets(v, b), `${v.text} on a mean bar`).toBe(false);
      for (const o of m.values.slice(i + 1)) expect(meets(v, o), `${v.text} on ${o.text}`).toBe(false);
    }
    // one style of count: words, never "n = 2" under one column and "2 samples" under another
    for (const line of m.counts) expect(line).not.toMatch(/n = /);
    // the count every chart shares is the board's, never repeated under a chart
    if (n === 12) expect(m.counts.join(" ")).not.toContain("in each condition");
  }
  if (n === 12) await expect(page.getByRole("region", { name: "Run" }).getByText("3 samples in each condition", { exact: true })).toHaveCount(1);
}

test("the comparisons of twelve conditions are a dense table: one line a row, no column squeezed into a sliver", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await login(page, `/results?job=${jobs[12]}`);
  await page.getByRole("tab", { name: /^Tables/ }).click();
  const table = page.getByRole("region", { name: "Run" }).getByRole("table").first();
  await expect(table.locator("tbody tr").first()).toBeVisible({ timeout: 30_000 });
  // measured once the layout has settled: the same rows, at the same sizes, over two frames (WebKit lays out the
  // column widths a frame or more after the rows arrive)
  await expect
    .poll(
      () =>
        table.evaluate(async (t) => {
          const shape = () => {
            const rows = Array.from(t.querySelectorAll("tbody tr"));
            const cells = Array.from(t.querySelectorAll("tbody tr:first-child td"));
            return [rows.length, ...rows.slice(0, 40).map((r) => Math.round(r.getBoundingClientRect().height)), ...cells.map((c) => Math.round(c.getBoundingClientRect().width))].join(",");
          };
          const frame = () => new Promise((resolve) => requestAnimationFrame(resolve));
          const a = shape();
          await frame();
          await frame();
          return a === shape();
        }),
      { message: "the table's layout settles", timeout: 15_000 },
    )
    .toBe(true);
  const sizes = await table.evaluate((t) => ({
    rows: Array.from(t.querySelectorAll("tbody tr")).slice(0, 40).map((r) => r.getBoundingClientRect().height),
    cells: Array.from(t.querySelectorAll("tbody tr:first-child td")).map((c) => ({ width: c.getBoundingClientRect().width, text: c.textContent ?? "" })),
    line: parseFloat(getComputedStyle(document.documentElement).getPropertyValue("--row-dense")),
  }));
  for (const h of sizes.rows) expect(h, "a row one line high").toBeLessThanOrEqual(sizes.line + 2);
  for (const c of sizes.cells) if (c.text.length > 3) expect(c.width, `"${c.text}" has room for a word`).toBeGreaterThanOrEqual(40);
});

for (const n of [7, 12]) {
  for (const width of [1440, 1280]) {
    test(`${n} conditions: no mean value sits on a dot, a bar or another value at ${width} px`, async ({ page }) => {
      await page.setViewportSize({ width, height: 900 });
      await login(page, `/results?job=${jobs[n]}`);
      await expectClear(page, n);
    });
  }
}
