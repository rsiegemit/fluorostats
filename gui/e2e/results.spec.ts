// Results of a finished run: the board (a panel per measure, Compare and Plan in place,
// the figure sheet, a dot opening its stack), tables, figures and the record.
//
// One run of the two-condition fixture experiment is submitted through the API before
// the tests (the UI submission itself is covered in experiment.spec.ts); each test then
// opens it from its /results?job= link. A folder (quant) run of the three-condition
// fixture, which skips one file that is not an image, covers the all-pairs tests and
// the notice of skipped files.

import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import type { Page } from "@playwright/test";
import { apiClient, chooseTable, dataRoot, expect, experimentManifest, login, panelAction, runExperimentJob, runJob, showView, test } from "./fixtures";

const here = path.dirname(fileURLToPath(import.meta.url));
const VERSION = /^version = "(.+)"$/m.exec(readFileSync(path.resolve(here, "..", "..", "pyproject.toml"), "utf8"))![1]!;
const LABEL = `E2E results ${Date.now()}`;
// the Plan tool's chance and sizes, as the interface sets them (board/plan.ts)
const PLAN = readFileSync(path.resolve(here, "..", "src", "features", "results", "board", "plan.ts"), "utf8");
const PLAN_TARGET = Number(/^export const PLAN_TARGET = ([\d.]+);$/m.exec(PLAN)![1]);
const PLAN_NS = /^export const PLAN_NS = "([^"]+)";$/m.exec(PLAN)![1]!;

// One run per describe, opened by each of its tests in turn.
test.describe.configure({ mode: "default" });

const tab = (page: Page, name: RegExp) => page.getByRole("tablist", { name: "Result views" }).getByRole("tab", { name });
const tabPanel = (page: Page) => page.getByRole("region", { name: "Run" }).getByRole("tabpanel");

/** Submit a "Network in 3D" run of the quant fixture folder and wait until it ends; returns its output folder. */
async function runQuantJob(label: string, timeoutMs = 120_000): Promise<string> {
  const api = await apiClient();
  try {
    const res = await api.post("/api/jobs", { data: { kind: "quant3d", label, input_dir: path.join(dataRoot(), "quant"), params: {} } });
    expect(res.status(), await res.text()).toBe(201);
    const { id } = (await res.json()) as { id: string };
    let job = { status: "", output_dir: "" };
    await expect
      .poll(
        async () => {
          job = (await (await api.get(`/api/jobs/${id}`)).json()) as typeof job;
          return ["succeeded", "failed", "cancelled", "interrupted"].includes(job.status);
        },
        { timeout: timeoutMs },
      )
      .toBe(true);
    // A skipped file makes the command exit with an error after writing every result.
    expect(job.status).toBe("failed");
    return job.output_dir;
  } finally {
    await api.dispose();
  }
}

test.describe("a finished domains run", () => {
  let jobId = "";
  test.beforeAll(async () => {
    test.setTimeout(150_000);
    jobId = await runExperimentJob(LABEL);
  });

  test.beforeEach(async ({ page }) => {
    await login(page, `/results?job=${jobId}`);
    const header = page.getByRole("region", { name: "Run" }).locator("header");
    await expect(header.getByRole("heading", { level: 1 })).toHaveText(LABEL);
    await expect(header).toHaveAttribute("data-status", "succeeded");
    await expect(header).toContainText("Bright regions");
  });

  test("a run row's menu opens from the keyboard too (Shift+F10), in every engine", async ({ page }) => {
    // WebKit sends no contextmenu event for the key, so the row listens for it itself
    await page.getByRole("button", { name: "All runs" }).click();
    const row = page.getByRole("list", { name: "Analyses run here" }).getByRole("button", { name: new RegExp(LABEL) }).first();
    await row.focus();
    await expect(row).toBeFocused();
    await page.keyboard.press("Shift+F10");
    const menu = page.getByRole("menu", { name: LABEL });
    await expect(menu.getByRole("menuitem", { name: "Open", exact: true })).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(menu).toHaveCount(0);
    await expect(row).toBeFocused();
  });

  test("a tab opens at its top, not at the scroll the last tab left", async ({ page }) => {
    const scrollTopOf = () =>
      tabPanel(page).evaluate((el) => {
        for (let n: HTMLElement | null = el as HTMLElement; n; n = n.parentElement) if (n.scrollHeight > n.clientHeight && /auto|scroll/.test(getComputedStyle(n).overflowY)) return n.scrollTop;
        return 0;
      });
    // the board and the views below it drawn first, so the page is long enough to scroll
    await showView(page, "Tests");
    await expect(tabPanel(page).getByRole("heading", { name: "Every test in this run" })).toBeVisible();
    const scrollDown = () =>
      tabPanel(page).evaluate((el) => {
        for (let n: HTMLElement | null = el as HTMLElement; n; n = n.parentElement) if (n.scrollHeight > n.clientHeight && /auto|scroll/.test(getComputedStyle(n).overflowY)) return void (n.scrollTop = 400);
      });
    await expect.poll(async () => (await scrollDown(), scrollTopOf())).toBeGreaterThan(0);
    await tab(page, /^Figures/).click();
    await expect(tab(page, /^Figures/)).toHaveAttribute("aria-selected", "true");
    await expect.poll(scrollTopOf).toBe(0);
  });

  test("Summary is a board: a panel per measure with its finding, dots and caption, then the analysis's views and every test", async ({ page }) => {
    await expect(tab(page, /^Summary/)).toHaveAttribute("aria-selected", "true");
    const panel = tabPanel(page);
    const share = panel.getByRole("region", { name: /Share of material volume/ });
    await expect(share.getByRole("group", { name: /^Share of material volume\. Control: mean .*, 2 samples; Treated: mean .*, 2 samples$/ })).toBeVisible();
    // The lead reads the run's own numbers in one line, its q last; with two samples each no q can be below 0.05, so it
    // never claims a difference (the board's header says none is clear, so the lead does not say it again)
    const finding = share.getByText(/^(Control|Treated) higher · (samples overlap|no overlap) · not resolved, q\s[=<]\s\S+$/);
    await expect(finding).toBeVisible();
    await expect(finding).not.toContainText(/significan|differs|clear|;/i);
    // one phrase for samples that do not overlap with no clear q, on every card (S7)
    await expect(tabPanel(page).getByText(/^No difference in this run is clear/)).toBeVisible();
    // the statistics as a results-sheet line, on the lead's hover: never a second line saying its q again
    await expect(finding).toHaveAttribute("title", /^\u2068?(Control|Treated)\u2069? vs \u2068?(Control|Treated)\u2069? · δ [+−]?\d\.\d\d · (U \d+ · )?q /);
    await expect(share.getByText(/ vs .* · δ /)).toHaveCount(0);
    // one action as a word, the rest in the "⋯" menu, both on the head's line
    const actions = share.getByRole("group", { name: "What to do with Share of material volume" });
    await expect(actions.getByRole("button")).toHaveText(["Compare", ""]);
    await actions.getByRole("button", { name: "More for Share of material volume" }).press("Enter");
    await expect(page.getByRole("menu", { name: "More for Share of material volume" }).getByRole("menuitem").or(page.getByRole("menu").getByRole("menuitemcheckbox"))).toHaveText([
      "Plan sample size",
      "Make a figure…",
      "Agree with another measure…",
      "Show samples",
      "Download values as CSV",
    ]);
    await page.keyboard.press("Escape");
    await expect(page.getByRole("navigation", { name: "Results" }).getByRole("button", { name: /^Share of material volume/ })).toBeVisible();
    // The analysis's own views: every structure's size, and inside vs surrounding material by depth; then every test.
    await showView(page, "Structures");
    await expect(panel.getByRole("heading", { name: "Structures", exact: true })).toBeVisible();
    await expect(panel.getByRole("img", { name: /^Structure diameters\. Control: 0 structures.*; Treated: \d+ structures/ })).toBeVisible();
    await expect(panel.getByText(/^Large: ≥ 50 µm$/)).toBeVisible();
    await showView(page, "Inside vs around");
    await expect(panel.getByRole("heading", { name: "Inside structures and surrounding material, by depth" })).toBeVisible();
    // small multiples: one depth profile per condition, on one shared scale
    await expect(panel.getByRole("img", { name: /^Mean intensity against depth for / })).toHaveCount(2);
    await showView(page, "Tests");
    await expect(panel.getByRole("heading", { name: "Every test in this run" })).toBeVisible();
    // every test charted as well as listed: Cliff's δ per measure and pair
    await expect(panel.getByRole("region", { name: "Every test in this run" }).getByRole("img", { name: /^Cliff's δ per measure\. / })).toBeVisible();
  });

  test("the depth profiles save as one set, each panel named by its condition", async ({ page }) => {
    await showView(page, "Inside vs around");
    const section = tabPanel(page).getByRole("region", { name: "Inside structures and surrounding material, by depth" });
    await section.scrollIntoViewIfNeeded();
    // one save for the set, none on each panel
    await expect(section.getByRole("button", { name: /^Save .* as SVG$/ })).toHaveCount(1);
    const saved = page.waitForEvent("download");
    await section.hover();
    await section.getByRole("button", { name: "Save Inside structures and surrounding material, by depth as SVG" }).click();
    const download = await saved;
    expect(download.suggestedFilename()).toMatch(/^.+ — Inside structures and surrounding material, by depth\.svg$/);
    const svg = readFileSync((await download.path())!, "utf8");
    expect(svg.match(/<\?xml/g)).toHaveLength(1);
    for (const name of ["Control", "Treated"]) expect(svg).toMatch(new RegExp(`>${name}(, \\d+ samples?)?</text><svg x="`));
    expect(svg.match(/<svg x="/g)).toHaveLength(2);
  });

  test("the results list adds and takes off measures, named from the metric dictionary", async ({ page }) => {
    const panel = tabPanel(page);
    const list = page.getByRole("navigation", { name: "Results" });
    const chart = (name: string) => panel.getByRole("group", { name: new RegExp(`^${name}\\. Control: mean`) });
    await expect(chart("Share of material volume")).toBeVisible();
    await expect(chart("Structures found")).toHaveCount(0);

    await list.getByRole("button", { name: /^\d+ more measures$/ }).click();
    await list.getByRole("list", { name: "Measures to add" }).getByRole("button", { name: "Structures found", exact: true }).click();
    await expect(chart("Structures found")).toBeVisible();
    await list.getByRole("button", { name: "Take Share of material volume off the board" }).click();
    await expect(chart("Share of material volume")).toHaveCount(0);

    // The choice is kept for this analysis, and "Usual measures" brings the usual set back.
    await page.reload();
    await expect(chart("Structures found")).toBeVisible();
    await list.getByRole("button", { name: /^\d+ more measures$/ }).click();
    await list.getByRole("button", { name: "Usual measures" }).click();
    await expect(chart("Share of material volume")).toBeVisible();
    await expect(chart("Structures found")).toHaveCount(0);
  });

  test("a measure chosen in the results list scrolls the board to it, never the window", async ({ page }) => {
    const list = page.getByRole("navigation", { name: "Results" });
    // each measure's own button (not its "Take … off the board", shown on hover)
    for (const item of await list.getByRole("list").first().getByRole("button", { name: /^(?!Take )/ }).all()) {
      await item.click();
      await page.waitForTimeout(400); // past a smooth scroll
      expect(await page.evaluate(() => [window.scrollY, document.documentElement.scrollTop, document.body.scrollTop])).toEqual([0, 0, 0]);
    }
  });

  test("Compare conditions opens in place: the pair bracketed, an honest verdict, its facts, and a copyable sentence", async ({ page }) => {
    const share = tabPanel(page).getByRole("region", { name: /Share of material volume/ });
    await share.getByRole("button", { name: "Compare conditions" }).click();
    const tool = tabPanel(page).getByRole("region", { name: "Compare conditions" });
    await expect(tool.getByRole("combobox", { name: "First condition" })).toBeVisible();
    await expect(share.getByRole("button", { name: "Compare conditions" })).toHaveAttribute("aria-pressed", "true");
    // Two samples each: the verdict names q as not a clear result, and the note gives the floor on p.
    await expect(tool.getByText(/the difference isn't clear\.$|Not tested(: .*)?\.$/)).toBeVisible();
    await expect(tool.getByText(/^p = .* before the Benjamini–Hochberg correction over this run's \d+ tests$/)).toBeVisible();
    await expect(tool.getByText(/^2 samples against 2\. The smallest p this test can reach is 0\.33/)).toBeVisible();
    await expect(page.getByRole("navigation", { name: "Results" }).getByText("Comparing conditions")).toBeVisible();
    // Plan sample size from the note opens the planner on the same panel.
    await tool.getByRole("button", { name: "Plan sample size" }).click();
    await expect(tabPanel(page).getByRole("region", { name: "Plan sample size" })).toBeVisible();
    await tabPanel(page).getByRole("region", { name: "Plan sample size" }).getByRole("button", { name: "Close" }).click();
    await expect(tabPanel(page).getByRole("region", { name: "Plan sample size" })).toHaveCount(0);
  });

  test("Compare and Plan open under their panel's row: no panel moves column, none above or beside moves at all", async ({ page }) => {
    const panels = tabPanel(page).locator("section[id^='result-']");
    await expect(panels).not.toHaveCount(0);
    const boxes = () => panels.evaluateAll((els) => els.map((el) => ({ id: el.id, ...el.getBoundingClientRect().toJSON() }) as { id: string; x: number; y: number }));
    const before = await boxes();
    expect(before.length).toBeGreaterThanOrEqual(2);
    // every panel on the board in turn, so a panel in each column is opened
    for (const [i, opened] of before.entries()) {
      for (const tool of ["Compare conditions", "Plan sample size"]) {
        const panel = tabPanel(page).locator(`#${opened.id}`);
        const button = panel.getByRole("button", { name: tool });
        if ((await button.count()) === 0) continue;
        await button.click();
        const region = tabPanel(page).getByRole("region", { name: tool });
        await expect(region).toBeVisible();
        const after = await boxes();
        const toolTop = (await region.boundingBox())!.y;
        for (const [j, b] of before.entries()) {
          const a = after.find((x) => x.id === b.id)!;
          expect(a.x, `${b.id} keeps its column with ${tool} open on panel ${i}`).toBeCloseTo(b.x, 0);
          // a panel above the tool stays where it was; one below moves down, never up
          if (a.y < toolTop) expect(a.y - after[0]!.y, `${b.id} stays put`).toBeCloseTo(b.y - before[0]!.y, 0);
          else expect(j, `${b.id} is after the opened panel`).toBeGreaterThan(i);
        }
        await region.getByRole("button", { name: "Close" }).click();
        await expect(region).toHaveCount(0);
      }
    }
  });

  test("the palette's Compare, Plan and Make a figure open that tool on the run on screen", async ({ page }) => {
    const palette = page.getByRole("dialog", { name: "Command palette" });
    const choose = async (words: string) => {
      await page.keyboard.press("ControlOrMeta+k");
      await palette.getByRole("combobox").fill(words);
      await palette.getByRole("listbox", { name: "Commands" }).getByRole("option").first().click();
      await expect(page).toHaveURL(new RegExp(`job=${jobId}&tool=`));
    };
    await choose("compare conditions");
    const compare = tabPanel(page).getByRole("region", { name: "Compare conditions" });
    await expect(compare).toBeVisible();
    // focus lands in the tool it asked for, never on the run's title (a11y R6)
    await expect.poll(() => compare.evaluate((el) => el.contains(document.activeElement)), { message: "focus inside Compare" }).toBe(true);
    // on the board's strongest measure: the first of its results list ("Strongest first")
    const on = await tabPanel(page).getByRole("button", { name: /^Compare conditions on /, pressed: true }).getAttribute("aria-label");
    const strongest = page.getByRole("navigation", { name: "Results" }).getByRole("listitem").first();
    await expect(strongest).toContainText(on!.replace(/^Compare conditions on /, ""));
    await choose("plan sample size");
    await expect(tabPanel(page).getByRole("region", { name: "Plan sample size" })).toBeVisible();
    await choose("make a figure");
    await expect(page.getByRole("dialog", { name: "Make a figure" })).toBeVisible();
  });

  test("Plan sample size runs the power command on the per-sample table and reads its curve in place", async ({ page }) => {
    test.setTimeout(120_000);
    const share = tabPanel(page).getByRole("region", { name: /Share of material volume/ });
    const submitted = page.waitForRequest((r) => r.url().endsWith("/api/jobs") && r.method() === "POST");
    await panelAction(share, "Plan sample size");
    const body = (await submitted).postDataJSON() as { kind: string; input_file: string; params: Record<string, unknown> };
    expect(body.kind).toBe("power");
    expect(body.input_file).toMatch(/domains_per_stack\.csv$/);
    expect(body.params).toMatchObject({ group: "group", metrics: ["volume_fraction"], ns: PLAN_NS, where: ["role=primary"] });
    await expect(share.getByRole("img", { name: /^Chance of a clear result against samples per condition: 3: / })).toBeVisible({ timeout: 90_000 });
    const tool = tabPanel(page).getByRole("region", { name: "Plan sample size" });
    await expect(tool.getByText(/samples per condition would (give about (a|an) \d+\u00a0% chance of a clear result|almost certainly)|^Even 12 samples per condition/)).toBeVisible();
    await expect(tool.getByRole("slider", { name: "Chance of a clear result" })).toHaveValue(String(Math.round(PLAN_TARGET * 100)));
  });

  test("Make a figure opens a sheet with the exported figure live, exports it, and copies its caption", async ({ page }) => {
    const share = tabPanel(page).getByRole("region", { name: /Share of material volume/ });
    await panelAction(share, "Make a figure…");
    const sheet = page.getByRole("dialog", { name: "Make a figure" });
    const figure = sheet.getByRole("img", { name: /^Share of material volume\. Control: mean/ });
    await expect(figure).toBeVisible();
    const width = async () => Number(await figure.getAttribute("width"));
    const narrow = await width();
    await sheet.getByRole("combobox", { name: "Width" }).selectOption({ label: "1.5 columns, 114 mm" });
    expect(await width()).toBeGreaterThan(narrow);
    await sheet.getByRole("radio", { name: "SVG" }).click();
    const downloads: string[] = [];
    page.on("download", (d) => downloads.push(d.suggestedFilename()));
    await sheet.getByRole("button", { name: "Export figure" }).click();
    await expect.poll(() => downloads.sort()).toEqual([expect.stringMatching(/^.+ — Share of material volume\.svg$/)]);
    // the caption is copied, never a second download a browser may drop (r7 #27)
    await expect(sheet.getByRole("button", { name: "Copy caption" })).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(sheet).toHaveCount(0);
  });

  test("the figure sheet's effect-size link opens the board's Tests view at its charts", async ({ page }) => {
    const share = tabPanel(page).getByRole("region", { name: /Share of material volume/ });
    await panelAction(share, "Make a figure…");
    const sheet = page.getByRole("dialog", { name: "Make a figure" });
    await sheet.getByRole("button", { name: "Effect-size charts →" }).click();
    await expect(sheet).toHaveCount(0);
    await expect(page.getByRole("radiogroup", { name: "More views" }).getByRole("radio", { name: "Tests", exact: true })).toHaveAttribute("aria-checked", "true");
    await expect(tabPanel(page).getByRole("heading", { name: "Every test in this run" })).toBeInViewport();
  });

  test("the charts of one board row start on one line, however their leads wrap (r10 aesthetic N24)", async ({ page }) => {
    await page.setViewportSize({ width: 1680, height: 1050 });
    const panels = tabPanel(page).locator("section[id^='result-']");
    await expect(panels.first().locator("svg").first()).toBeVisible();
    const tops = await panels.evaluateAll((all) => all.map((p) => ({ row: Math.round(p.getBoundingClientRect().top), chart: Math.round(p.querySelector("svg")?.getBoundingClientRect().top ?? -1) })));
    const rows = new Map<number, number[]>();
    for (const t of tops) if (t.chart >= 0) rows.set(t.row, [...(rows.get(t.row) ?? []), t.chart]);
    expect([...rows.values()].some((r) => r.length > 1)).toBe(true);
    for (const charts of rows.values()) expect(new Set(charts).size).toBe(1);
  });

  for (const viewport of [
    { width: 1280, height: 800 },
    { width: 1680, height: 1050 },
  ]) {
    test(`at ${viewport.width}×${viewport.height} the window never scrolls, on any tab or view`, async ({ page }) => {
      await page.setViewportSize(viewport);
      const still = () => page.evaluate(() => document.scrollingElement!.scrollHeight === window.innerHeight && document.scrollingElement!.scrollWidth === window.innerWidth);
      const views = page.getByRole("radiogroup", { name: "More views" }).getByRole("radio");
      await expect(views.first()).toBeVisible();
      for (const name of await views.allTextContents()) {
        await showView(page, name);
        await expect.poll(still, { message: `the ${name} view` }).toBe(true);
      }
      for (const name of [/^Tables/, /^Figures/, /^Record/]) {
        await tab(page, name).click();
        await expect(tab(page, name)).toHaveAttribute("aria-selected", "true");
        await expect.poll(still, { message: String(name) }).toBe(true);
      }
    });
  }

  test("Tables › Make a figure keeps the run's condition colours and waits for a measure", async ({ page }) => {
    await tab(page, /^Tables/).click();
    await chooseTable(tabPanel(page), "Per stack");
    await tabPanel(page).getByRole("button", { name: "Analyse", exact: true }).click();
    await page.getByRole("menu", { name: "Analyse" }).getByRole("menuitem", { name: "Make a figure…" }).click();
    const dialog = page.getByRole("dialog", { name: "Make a figure" });
    const run = dialog.getByRole("button", { name: "Run" });
    await expect(dialog.getByText("Choose measures to plot.")).toBeVisible();
    await expect(run).toBeDisabled();
    await dialog.getByRole("group", { name: "Measures to plot" }).getByRole("switch").first().check();
    await expect(run).toBeEnabled();
    // the request is what is checked: it is not sent on, so no figure job runs beside the other tests; the route is in
    // place before Run is pressed (under load an unawaited route let the request through, and no body ever came)
    let resolveBody: (body: Record<string, unknown>) => void = () => {};
    const submitted = new Promise<Record<string, unknown>>((resolve) => (resolveBody = resolve));
    await page.route("**/api/jobs", (route) => {
      if (route.request().method() !== "POST") return route.fallback();
      resolveBody(route.request().postDataJSON() as Record<string, unknown>);
      return route.abort();
    });
    await run.click();
    const body = (await submitted) as { kind: string; params: Record<string, unknown> };
    expect(body.kind).toBe("figure");
    expect(body.params.order).toBe("Control, Treated");
    expect(body.params.colors).toMatch(/^Control=#[0-9a-f]{6}, Treated=#[0-9a-f]{6}$/);
  });

  test("a dot opens its stack in Explore", async ({ page }) => {
    const share = tabPanel(page).getByRole("region", { name: /Share of material volume/ });
    await share.getByRole("button", { name: /^c1, Control: / }).click();
    await share.getByRole("dialog", { name: "c1" }).getByRole("button", { name: "Open in Explore" }).click();
    await expect(page).toHaveURL(/\/$/);
    await expect(page.getByRole("heading", { level: 1, name: "c1", exact: true })).toBeVisible();
  });

  test("⌘E opens the run's Export menu and closes it again", async ({ page }) => {
    const index = page.getByRole("group", { name: "Run index" });
    await expect(index.getByRole("button", { name: "Export" })).toHaveAttribute("aria-expanded", "false");
    await page.locator("body").press("ControlOrMeta+e");
    await expect(index.getByRole("menu", { name: "Export" }).getByRole("menuitem", { name: "Per stack" })).toBeVisible();
    await page.locator("body").press("ControlOrMeta+e");
    await expect(index.getByRole("menu", { name: "Export" })).toHaveCount(0);
  });

  test("Export gives the whole run as one .zip", async ({ page }) => {
    // the server zips the whole run before the download starts: slow while other runs share it
    test.slow();
    const index = page.getByRole("group", { name: "Run index" });
    await index.getByRole("button", { name: "Export" }).click();
    // the menu is placed, then shown and focused: a click before that lands outside it and closes it
    await expect(index.getByRole("menu", { name: "Export" }).getByRole("menuitem").first()).toBeFocused();
    const saved = page.waitForEvent("download");
    await index.getByRole("menu", { name: "Export" }).getByRole("menuitem", { name: /everything as a \.zip/ }).click();
    const download = await saved;
    // the menu is put away once the save starts
    await expect(index.getByRole("menu", { name: "Export" })).toHaveCount(0);
    expect(download.suggestedFilename()).toMatch(/\.zip$/);
    const bytes = readFileSync((await download.path())!);
    // a zip archive, holding the run's record
    expect(bytes.subarray(0, 2).toString()).toBe("PK");
    expect(bytes.includes("run_config.json")).toBe(true);
  });

  test("below 1280 px the board takes the width in one column and the index folds to its button", async ({ page }) => {
    await page.setViewportSize({ width: 1200, height: 800 });
    const index = page.getByRole("group", { name: "Run index" });
    const list = page.getByRole("navigation", { name: "Results" });
    await expect(list).toBeHidden();
    const share = tabPanel(page).getByRole("region", { name: /Share of material volume/ });
    // measured only once both are laid out at the new width (a box is null until then)
    await expect(share).toBeVisible();
    const ratio = async () => {
      const [panel, board] = [await share.boundingBox(), await tabPanel(page).boundingBox()];
      return panel && board ? panel.width / board.width : 0;
    };
    await expect.poll(ratio).toBeGreaterThan(0.9);

    await index.getByRole("button", { name: "Show the run index" }).click();
    await expect(list).toBeVisible();
    await list.getByRole("button", { name: /^Share of material volume/ }).click();
    await expect(list).toBeHidden();
  });

  test("Tables runs Compare groups on the open table of structures, and on the per-sample table while the tests are open", async ({ page }) => {
    await tab(page, /^Tables/).click();
    const compareOn = async (name: string) => {
      await tabPanel(page).getByRole("button", { name: "Analyse" }).click();
      await page.getByRole("menu", { name: "Analyse" }).getByRole("menuitem", { name: "Compare conditions…" }).click();
      const dialog = page.getByRole("dialog", { name: "Compare conditions" });
      await expect(dialog.getByText(new RegExp(`On ${name}\\.$`))).toBeVisible();
      // the side run is written with FluoroStats's runs, never into the run or beside it (a folder the user may have opened as data)
      await expect(dialog.getByRole("textbox", { name: "Save in" })).toHaveValue("");
      await page.keyboard.press("Escape");
      await expect(dialog).toHaveCount(0);
    };
    await chooseTable(tabPanel(page), "Per structure");
    await compareOn("the per structure table");
    await chooseTable(tabPanel(page), "Comparisons");
    await compareOn("the per stack table");
  });

  test("Tables lists the run's CSV files and sorts a column both ways", async ({ page }) => {
    await tab(page, /^Tables/).click();
    await expect(page).toHaveURL(/tab=tables/);
    // each file named in words in the toolbar, no column of names beside the table
    const files = tabPanel(page).getByRole("radiogroup", { name: "Tables" }).or(tabPanel(page).getByRole("combobox", { name: "Tables" }));
    for (const words of ["Per stack", "Per structure", "Per condition", "Comparisons"]) await expect(files).toContainText(words);
    await expect(tabPanel(page).getByRole("navigation", { name: "Tables" })).toHaveCount(0);

    // the test every comparison shares is said once above the table, not repeated down a column
    await chooseTable(tabPanel(page), "Comparisons");
    await expect(tabPanel(page).getByText(/^Mann–Whitney U, two-sided · Benjamini–Hochberg FDR/)).toBeVisible();
    await expect(tabPanel(page).getByRole("columnheader", { name: "Test", exact: true })).toHaveCount(0);

    await chooseTable(tabPanel(page), "Per stack");
    const table = tabPanel(page).getByRole("table");
    await expect(tabPanel(page).getByText(/^4 rows · \d+ columns$/)).toBeVisible();
    const header = table.getByRole("columnheader", { name: "Stack", exact: true });
    const firstStack = async () => {
      const col = await table.getByRole("columnheader").allInnerTexts();
      const index = col.findIndex((c) => c.trim() === "Stack");
      return table.getByRole("row").nth(1).getByRole("cell").nth(index);
    };
    await expect(header).toHaveAttribute("aria-sort", "none");
    await header.getByRole("button").click();
    await expect(header).toHaveAttribute("aria-sort", "ascending");
    await expect(await firstStack()).toHaveText("c1");
    await header.getByRole("button").click();
    await expect(header).toHaveAttribute("aria-sort", "descending");
    await expect(await firstStack()).toHaveText("t2");

    // a column widens by dragging its heading's right edge, as in Numbers, and double-click gives its own width back
    const before = (await header.boundingBox())!;
    // the edge is the pointer's (the keyboard resizes from the heading, with Option or Alt)
    const edge = header.locator("[title^='Drag to resize']");
    const grip = (await edge.boundingBox())!;
    await page.mouse.move(grip.x + grip.width / 2, grip.y + grip.height / 2);
    await page.mouse.down();
    await page.mouse.move(grip.x + grip.width / 2 + 80, grip.y + grip.height / 2, { steps: 4 });
    await page.mouse.up();
    await expect.poll(async () => (await header.boundingBox())!.width).toBeGreaterThan(before.width + 60);
    await expect(header).toHaveAttribute("aria-sort", "descending"); // the drag did not sort
    await edge.dblclick();
    await expect.poll(async () => Math.round((await header.boundingBox())!.width)).toBe(Math.round(before.width));
  });

  test("Figures lists every figure beside a large view, and the lightbox opens and closes with Esc", async ({ page }) => {
    await tab(page, /^Figures/).click();
    const panel = tabPanel(page);
    const rows = panel.getByRole("navigation", { name: "Figures" }).getByRole("button");
    await expect(rows).toHaveCount(8); // a QC overlay and a 3D render per stack
    // the first is chosen and shown large, a real, loaded image, whole inside its pane
    const title = (await rows.first().getAttribute("title"))!;
    await expect(rows.first()).toHaveAttribute("aria-current", "true");
    const view = panel.getByRole("region", { name: title });
    const img = view.getByRole("img", { name: title });
    await expect(img).toBeVisible();
    await expect.poll(() => img.evaluate((el: HTMLImageElement) => el.complete && el.naturalWidth > 0)).toBe(true);
    const [pane, print] = [(await view.boundingBox())!, (await img.boundingBox())!];
    expect(print.x + print.width).toBeLessThanOrEqual(pane.x + pane.width + 0.5);
    expect(print.y + print.height).toBeLessThanOrEqual(pane.y + pane.height + 0.5);
    // ↓ steps to the next figure in the list
    await rows.first().focus();
    await page.keyboard.press("ArrowDown");
    await expect(rows.nth(1)).toBeFocused();
    await expect(rows.nth(1)).toHaveAttribute("aria-current", "true");
    await page.keyboard.press("ArrowUp");

    await view.getByRole("button", { name: `Enlarge ${title}` }).click();
    const lightbox = page.getByRole("dialog", { name: title });
    await expect(lightbox).toBeVisible();
    await expect(lightbox.getByRole("img", { name: title })).toBeVisible();
    await expect(lightbox).toContainText("1 of 8");
    // it opens on Close, as every sheet does, and says aloud where each step lands
    await expect(lightbox.getByRole("button", { name: "Close (Esc)" })).toBeFocused();
    await page.keyboard.press("ArrowRight");
    await expect(page.getByRole("dialog")).toContainText("2 of 8");
    const second = (await rows.nth(1).getAttribute("title"))!;
    await expect(page.getByRole("dialog").getByRole("status")).toHaveText(`Figure 2 of 8: ${second}`);
    await page.keyboard.press("Escape");
    await expect(page.getByRole("dialog")).toHaveCount(0);
  });

  test("Record shows the FluoroStats version and a Methods paragraph", async ({ page }) => {
    await tab(page, /^Record/).click();
    const panel = tabPanel(page);
    const version = panel.getByText("FluoroStats version", { exact: true }).locator("xpath=..");
    await expect(version).toHaveText(new RegExp(`^FluoroStats version\\s*${VERSION.replace(/\./g, "\\.")}$`));
    await expect(panel.getByRole("heading", { name: "Methods paragraph" })).toBeVisible();
    const methods = panel.getByText(/^Regions brighter than the material around them were segmented with fluorostats /i);
    await expect(methods).toContainText(VERSION);
    await expect(methods).toContainText("Conditions: Control (n = 2) and Treated (n = 2).");
    const conditions = panel.getByRole("table");
    await expect(conditions.getByRole("rowheader", { name: "Control" })).toBeVisible();
    await expect(conditions.getByRole("rowheader", { name: "Treated" })).toBeVisible();
  });
});

test.describe("a run whose labels repeat in every condition (corr L9.2)", () => {
  let jobId = "";
  test.beforeAll(async () => {
    test.setTimeout(150_000);
    // the fixture experiment with each condition's stacks labelled alike: "sample 1", "sample 2"
    const manifest = experimentManifest() as { groups: { stacks: { label: string }[] }[] };
    const groups = manifest.groups.map((g) => ({ ...g, stacks: g.stacks.map((st, i) => ({ ...st, label: `sample ${i + 1}` })) }));
    const job = await runJob({ kind: "domains", label: `E2E repeated labels ${Date.now()}`, manifest: { ...manifest, groups } }, 150_000);
    expect(job.status).toBe("succeeded");
    jobId = job.id;
  });

  test("a dot opens its own condition's stack in Explore, never another's of the same label", async ({ page }) => {
    await login(page, `/results?job=${jobId}`);
    const share = tabPanel(page).getByRole("region", { name: /Share of material volume/ });
    await share.getByRole("button", { name: /^sample 1, Treated: / }).click();
    await share.getByRole("dialog", { name: "sample 1" }).getByRole("button", { name: "Open in Explore" }).click();
    await expect(page).toHaveURL(/\/$/);
    // Treated's first stack (t1.tif), placed in its folder: never Control's "sample 1" (c1.tif)
    await expect(page.getByRole("heading", { level: 1, name: "t1", exact: true })).toBeVisible();
    await expect(page.getByText(/^Treated · \d+ of \d+$/)).toBeVisible();
  });
});

test.describe("a folder run that skipped a file", () => {
  let outputDir = "";
  test.beforeAll(async () => {
    test.setTimeout(150_000);
    outputDir = await runQuantJob(`E2E quant ${Date.now()}`);
  });

  test.beforeEach(async ({ page }) => {
    await login(page, `/results?path=${encodeURIComponent(outputDir)}`);
    await expect(page.getByRole("region", { name: "Run" }).locator("header")).toContainText("3D network and coverage");
  });

  test("names the skipped file and why, above every view", async ({ page }) => {
    const notice = page.getByRole("region", { name: "Run" }).getByRole("note").filter({ hasText: "Incomplete" });
    await expect(notice).toContainText("Incomplete: 1 file could not be measured");
    const files = notice.getByRole("list", { name: "Files not measured" });
    await expect(files.getByRole("listitem")).toHaveCount(1);
    await expect(files.getByRole("listitem")).toContainText("Treated/broken.tif");
    await expect(files.getByRole("listitem")).toContainText(/TIFF/i);
    await tab(page, /^Tables/).click();
    await expect(notice).toBeVisible();
  });

  test("compares every pair of conditions in the comparison table", async ({ page }) => {
    const panel = tabPanel(page);
    await showView(page, "Tests");
    await expect(panel.getByRole("heading", { name: "Every test in this run" })).toBeVisible();
    const tests = panel.getByRole("table").filter({ has: page.getByRole("columnheader", { name: "Conditions" }) });
    await expect(tests.getByRole("columnheader", { name: "Cliff's δ" })).toBeVisible();
    const volume = tests.getByRole("row").filter({ has: page.getByRole("rowheader", { name: "Volume fraction", exact: true }) });
    await expect(volume).toHaveCount(3); // Control, Treated and Mixed, two at a time
    for (const pair of [/Control vs Treated|Treated vs Control/, /Control vs Mixed|Mixed vs Control/, /Treated vs Mixed|Mixed vs Treated/]) {
      await expect(volume.filter({ hasText: pair })).toHaveCount(1);
    }
    // what the columns mean is folded under one quiet line
    await panel.getByText("What n, p, q and Cliff's δ mean").click();
    await expect(panel.getByText(/^Every pair of conditions, one row per measure and pair, Mann-Whitney U, two-sided\.$/)).toBeVisible();
  });
});

test("each stack the experiment left out is named on the run with why", async ({ page }) => {
  test.setTimeout(150_000);
  const manifest = experimentManifest() as { groups: { stacks: { path: string }[] }[] };
  const gone = manifest.groups[1]!.stacks.pop()!.path;
  const mine = manifest.groups[0]!.stacks.pop()!.path;
  const why = { [gone]: "no live or dead dye in its channel names", [mine]: "left out by you" };
  const run = await runJob({ kind: "domains", label: `E2E left out why ${Date.now()}`, manifest, left_out: [gone, mine], left_out_why: why });
  expect(run.status).toBe("succeeded");
  await login(page, `/results?job=${run.id}`);
  const note = page.getByRole("region", { name: "Run" }).locator("details").filter({ hasText: "2 stacks left out" });
  await note.locator("summary").click();
  // by whole file name, as the Record names them; a name two stacks shared would keep its folder
  // one a line (r13 walk-4 N7, r15 walk G-1)
  const file = (p: string) => p.split(/[\\/]/).pop()!;
  await expect(note.getByRole("listitem")).toHaveText([`${file(gone)} (no live or dead dye in its channel names)`, `${file(mine)} (left out by you)`]);
});
