// The runs listed on Home: the rows of one sweep, which differ in a digit of what sets them apart ("by 10", "by 5"), are cut
// at the same word, whatever the window, and a row that fits is not cut at all.

import type { Page } from "@playwright/test";
import path from "node:path";
import { dataRoot, expect, login, test, violations } from "./fixtures";

const HEAD = "Hydrogel permability — Dye penetration";
const NOW = Math.floor(Date.now() / 1000);
// listed as the engine lists them (the jobs the page asks for), named by their labels, each the newest after the one before
const jobs = ["10", "5", "1"].map((by, i) => ({
  id: `homeruns-${i}`, kind: "depth", label: `${HEAD} · Surface slices to normalise by ${by}`, status: "succeeded",
  created: NOW - i * 60, started: NOW - i * 60, finished: NOW - i * 60 + 5, returncode: 0, output_dir: path.join(dataRoot(), "dense"),
  total: 3, measured: 3, done: 3, workers: 1, error: null, record: true, labels: false, source: path.join(dataRoot(), "dense"), parent: null,
  key: `homeruns-key-${i}`, flagged: [], left_out: [], skipped: [], left_out_why: {}, windows_fitted_um: null, sweep: null, after: null,
}));

async function home(page: Page) {
  await page.route(/\/api\/jobs(\?.*)?$/, (route) => (route.request().method() === "GET" ? route.fulfill({ json: jobs }) : route.fallback()));
  await login(page);
  await expect(page.getByRole("list", { name: "Runs" }).getByRole("button")).toHaveCount(3);
}

for (const [width, height] of [[1440, 900], [1280, 800], [720, 450]] as const) {
  test(`at ${width} x ${height} the rows of one sweep are cut at the same word, by the same width`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await home(page);
    // what each row's name box shows of its run: its width, and whether a part of it is out of sight
    const heads = await page.getByRole("list", { name: "Runs" }).evaluate((list) =>
      Array.from(list.querySelectorAll<HTMLElement>("li button > span:first-child > span:first-child")).map((el) => ({ width: Math.round(el.getBoundingClientRect().width * 10) / 10, cut: el.scrollWidth > el.clientWidth + 1, text: el.textContent })),
    );
    expect(heads).toHaveLength(3);
    expect(new Set(heads.map((h) => h.text))).toEqual(new Set([HEAD]));
    expect(new Set(heads.map((h) => h.cut)).size, JSON.stringify(heads)).toBe(1);
    expect(Math.max(...heads.map((h) => h.width)) - Math.min(...heads.map((h) => h.width)), JSON.stringify(heads)).toBeLessThanOrEqual(0.5);
    // each button is named by the whole title and the line under it, whatever is cut of it
    for (const by of ["10", "5", "1"]) await expect(page.getByRole("list", { name: "Runs" }).getByRole("button", { name: new RegExp(`${HEAD} · Surface slices to normalise by ${by} `) })).toBeVisible();
    expect(await violations(page)).toEqual([]);
  });
}
