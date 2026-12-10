// Many conditions on one chart: a folder run of nine conditions of 2D images, one of
// them with a long name holding %, µ and a dash, each beside a PNG preview no run may
// read. The board and the exported figure must keep every name, count and mean value
// readable (no two overlapping, none past the chart), give every condition its own
// colour (never the control's grey with no control), and order them naturally.

import path from "node:path";
import type { Locator, Page } from "@playwright/test";
import { apiClient, dataRoot, expect, login, runJob, test } from "./fixtures";

const NAMES = [
  "Gel 1 d",
  "Gel 7 d",
  "Gel 14 d",
  "Blend 1 d",
  "Blend 7 d",
  "Blend 14 d",
  "Stack µ 14 d",
  "Stain 14 d (100%)",
  "Long condition name – second acquisition, 10 % w-v gel at 37 °C on a µ-dish",
];

test.describe.configure({ mode: "default" });

let jobId = "";
test.beforeAll(async () => {
  test.setTimeout(150_000);
  const job = await runJob({ kind: "quant2d", label: `E2E many ${Date.now()}`, input_dir: path.join(dataRoot(), "many"), params: { no_overlays: false, workers: "1" } }); // one process: the other specs share the machine
  expect(job.status).toBe("succeeded");
  jobId = job.id;
  // the PNG beside each condition's first image is a preview: 18 images measured, not 27
  const api = await apiClient();
  try {
    const table = (await (await api.get("/api/run/table", { params: { path: path.join(job.output_dir, "per_file.csv") } })).json()) as { rows: unknown[] };
    expect(table.rows).toHaveLength(18);
  } finally {
    await api.dispose();
  }
});

/** What a dot chart drew: its names (with their angle and the room each has), mean values and dot colours. */
async function layout(chart: Locator) {
  return chart.evaluate((svg) => {
    const box = svg.getBoundingClientRect();
    const names = Array.from(svg.querySelectorAll("text")).filter((t) => /_name_/.test(t.getAttribute("class") ?? ""));
    const means = Array.from(svg.querySelectorAll("text")).filter((t) => /_meanValue_/.test(t.getAttribute("class") ?? ""));
    const rect = (e: Element) => e.getBoundingClientRect();
    return {
      svg: { left: box.left, right: box.right },
      names: names.map((t) => ({
        x: Number(t.getAttribute("x")),
        top: t.getBoundingClientRect().top,
        left: t.getBoundingClientRect().left,
        angled: /rotate/.test(t.getAttribute("transform") ?? ""),
        width: (t as SVGTextElement).getBBox().width,
        px: parseFloat(getComputedStyle(t).fontSize),
        title: t.querySelector("title")?.textContent ?? null,
      })),
      means: means.map((t) => ({ left: rect(t).left, right: rect(t).right, top: rect(t).top, bottom: rect(t).bottom })),
      fills: Array.from(svg.querySelectorAll("circle, path")).filter((c) => /_dot_/.test(c.getAttribute("class") ?? "")).map((c) => getComputedStyle(c).fill),
      grey: getComputedStyle(document.documentElement).getPropertyValue("--c-ctrl").trim(),
    };
  });
}

/** Every name has its room: nine conditions are drawn in rows, each name level on a line of its own, none on another; no mean value overlaps another or leaves the chart. */
function expectReadable(l: Awaited<ReturnType<typeof layout>>) {
  expect(l.names).toHaveLength(NAMES.length);
  const rows = [...l.names].sort((a, b) => a.top - b.top);
  for (const n of rows) expect(n.angled, "a name in a row is level").toBe(false);
  for (const [i, n] of rows.slice(1).entries()) expect(n.top - rows[i]!.top, "names a line apart").toBeGreaterThanOrEqual(n.px);
  for (const n of rows) expect(n.left).toBeGreaterThanOrEqual(l.svg.left - 1);
  expect(l.names.some((n) => n.title?.startsWith(NAMES[8]!))).toBe(true); // the long name, cut, keeps its whole text (and its count, when angled)
  for (const [i, a] of l.means.entries()) {
    expect(a.left).toBeGreaterThanOrEqual(l.svg.left - 1);
    expect(a.right).toBeLessThanOrEqual(l.svg.right + 1);
    for (const b of l.means.slice(i + 1)) {
      const apart = a.right <= b.left || b.right <= a.left || a.bottom <= b.top || b.bottom <= a.top;
      expect(apart, "two mean values overlap").toBe(true);
    }
  }
}

const panel = (page: Page) => page.getByRole("region", { name: "Run" }).getByRole("tabpanel").getByRole("region", { name: /^Area fraction/ });

for (const width of [1440, 1280]) {
  test(`nine conditions with a long unicode name stay readable on the board at ${width} px, each in a colour of its own`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await login(page, `/results?job=${jobId}`);
    const chart = panel(page).getByRole("group", { name: /^Area fraction\. Blend 1 d: mean / });
    await expect(chart).toBeVisible({ timeout: 30_000 });
    // natural order, as Experiment lists the folders: 1 d, 7 d, 14 d, not ASCII (14 d before 1 d)
    await expect(chart).toHaveAttribute("aria-label", /^Area fraction\. Blend 1 d: .*; Blend 7 d: .*; Blend 14 d: .*; Gel 1 d: .*; Gel 7 d: .*; Gel 14 d: /);
    const l = await layout(chart);
    expectReadable(l);
    const colours = [...new Set(l.fills)];
    expect(colours).toHaveLength(NAMES.length);
    expect(colours).not.toContain(l.grey);
  });
}

test("the figure of nine conditions starts two columns wide, its names readable in rows at every width", async ({ page }) => {
  await login(page, `/results?job=${jobId}`);
  await panel(page).getByRole("button", { name: "Make a figure" }).click();
  const sheet = page.getByRole("dialog", { name: "Make a figure" });
  await expect(sheet.getByRole("combobox", { name: "Width" })).toHaveValue("two");
  const figure = sheet.getByRole("img", { name: /^Area fraction\. Blend 1 d: mean/ });
  await expect(figure).toBeVisible();
  expectReadable(await layout(figure));
  // the two-column preview fits the sheet: no column cut off at its right edge
  const edges = await figure.evaluate((svg) => {
    const paper = svg.closest("[aria-label$=' figure']")!;
    return { paper: paper.getBoundingClientRect().right, board: paper.closest("[data-artboard]")!.getBoundingClientRect().right };
  });
  expect(edges.paper).toBeLessThanOrEqual(edges.board + 1);
  // one column: the rows still hold every name, so no wider figure is asked for
  await sheet.getByRole("combobox", { name: "Width" }).selectOption({ label: "One column, 85 mm" });
  expectReadable(await layout(figure));
  await expect(sheet.getByText("The names are crowded at this width")).toHaveCount(0);
});
