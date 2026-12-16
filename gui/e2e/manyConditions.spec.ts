// Many conditions on one chart, on the board and in the exported figure, at 1280 and 1440 px: every name has its
// room (on a line in its column, angled a line apart, or level on a row of its own), no mean value overlaps another
// or leaves the chart, and the figure starts two columns (174 mm) wide, its preview inside the sheet.
// - twelve: twelve conditions of 2D images, "Group 01" … "Group 12".
// - many: nine conditions of 2D images, one with a long name holding %, µ and a dash, each beside a PNG preview no
//   run may read; every condition has its own colour (never the control's grey with no control), in natural order.

import path from "node:path";
import type { Locator, Page } from "@playwright/test";
import { apiClient, dataRoot, expect, login, panelAction, runJob, test } from "./fixtures";

const LEAN = Math.sin((40 * Math.PI) / 180);

test.describe.configure({ mode: "default" });

/** What a dot chart drew: its names (with their angle and the room each has), mean values and dot colours. */
async function layout(chart: Locator) {
  return chart.evaluate((svg) => {
    const box = svg.getBoundingClientRect();
    const texts = (cls: RegExp) => Array.from(svg.querySelectorAll("text")).filter((t) => cls.test(t.getAttribute("class") ?? ""));
    const rect = (e: Element) => e.getBoundingClientRect();
    return {
      svg: { left: box.left, right: box.right },
      names: texts(/_name_/).map((t) => ({
        x: Number(t.getAttribute("x")),
        top: rect(t).top,
        left: rect(t).left,
        right: rect(t).right,
        angled: /rotate/.test(t.getAttribute("transform") ?? ""),
        width: (t as SVGTextElement).getBBox().width,
        px: parseFloat(getComputedStyle(t).fontSize),
        title: t.querySelector("title")?.textContent ?? null,
      })),
      means: texts(/_meanValue_/).map((t) => ({ left: rect(t).left, right: rect(t).right, top: rect(t).top, bottom: rect(t).bottom })),
      fills: Array.from(svg.querySelectorAll("circle, path")).filter((c) => /_dot_/.test(c.getAttribute("class") ?? "")).map((c) => getComputedStyle(c).fill),
      grey: getComputedStyle(document.documentElement).getPropertyValue("--c-ctrl").trim(),
    };
  });
}

type Layout = Awaited<ReturnType<typeof layout>>;

/** No two mean values overlap; `inside`: none leaves the chart either. */
function meansApart(l: Layout, inside: boolean) {
  for (const [i, a] of l.means.entries()) {
    if (inside) {
      expect(a.left).toBeGreaterThanOrEqual(l.svg.left - 1);
      expect(a.right).toBeLessThanOrEqual(l.svg.right + 1);
    }
    for (const b of l.means.slice(i + 1)) {
      const apart = a.right <= b.left || b.right <= a.left || a.bottom <= b.top || b.bottom <= a.top;
      expect(apart, "two mean values overlap").toBe(true);
    }
  }
}

const panel = (page: Page) => page.getByRole("region", { name: "Run" }).getByRole("tabpanel").getByRole("region", { name: /^Area fraction/ });

test.describe("twelve conditions", () => {
  const NAMES = Array.from({ length: 12 }, (_, i) => `Group ${String(i + 1).padStart(2, "0")}`);
  let jobId = "";
  test.beforeAll(async () => {
    test.setTimeout(150_000);
    const job = await runJob({ kind: "quant2d", label: `E2E twelve ${Date.now()}`, input_dir: path.join(dataRoot(), "twelve"), params: { workers: "1" } });
    expect(job.status).toBe("succeeded");
    jobId = job.id;
  });

  function expectReadable(l: Layout) {
    expect(l.names).toHaveLength(NAMES.length);
    const step = l.names[1]!.x - l.names[0]!.x;
    // past eight conditions the chart turns on its side: every name level, on a row of its own
    const rows = step === 0;
    for (const n of l.names) {
      if (rows) expect(n.angled, "a name in a row is level").toBe(false);
      else if (n.angled) expect(step * LEAN, "angled names a line apart").toBeGreaterThanOrEqual(n.px);
      else expect(n.width, "a flat name within its column").toBeLessThanOrEqual(step + 1);
      expect(n.right, "a name inside the chart").toBeLessThanOrEqual(l.svg.right + 1);
    }
    meansApart(l, false);
  }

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
    await panelAction(panel(page), "Make a figure…");
    const sheet = page.getByRole("dialog", { name: "Make a figure" });
    await expect(sheet.getByRole("combobox", { name: "Width" })).toHaveValue("two");
    await expect(sheet.getByRole("combobox", { name: "Width" }).locator("option:checked")).toHaveText("Two columns, 174 mm");
    const figure = sheet.getByRole("img", { name: /^Area fraction\. Group 01: mean/ });
    await expect(figure).toBeVisible();
    expectReadable(await layout(figure));
    const [fig, box] = await Promise.all([figure.boundingBox(), sheet.boundingBox()]);
    expect(fig!.x + fig!.width, "the preview inside the sheet").toBeLessThanOrEqual(box!.x + box!.width + 1);
  });
});

test.describe("nine conditions with a long unicode name", () => {
  const NAMES = ["Gel 1 d", "Gel 7 d", "Gel 14 d", "Blend 1 d", "Blend 7 d", "Blend 14 d", "Stack µ 14 d", "Stain 14 d (100%)", "Long condition name – second acquisition, 10 % w-v gel at 37 °C on a µ-dish"];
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

  /** Every name has its room: nine conditions are drawn in rows, each name level on a line of its own, none on another; no mean value overlaps another or leaves the chart. */
  function expectReadable(l: Layout) {
    expect(l.names).toHaveLength(NAMES.length);
    const rows = [...l.names].sort((a, b) => a.top - b.top);
    for (const n of rows) expect(n.angled, "a name in a row is level").toBe(false);
    for (const [i, n] of rows.slice(1).entries()) expect(n.top - rows[i]!.top, "names a line apart").toBeGreaterThanOrEqual(n.px);
    for (const n of rows) expect(n.left).toBeGreaterThanOrEqual(l.svg.left - 1);
    expect(l.names.some((n) => n.title?.startsWith(NAMES[8]!))).toBe(true); // the long name, cut, keeps its whole text (and its count, when angled)
    meansApart(l, true);
  }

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
    await panelAction(panel(page), "Make a figure…");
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
    await expect(sheet.getByText("Some names are cut short at this width")).toHaveCount(0);
  });
});
