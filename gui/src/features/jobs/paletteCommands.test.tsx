import { describe, expect, it, vi } from "vitest";
import type { Analysis } from "@/api/types";
import { measureCommands } from "./boardMeasures";
import { actionCommands, analysisCommands, stackCommands } from "./paletteCommands";
import { groupRanked, rank } from "./paletteModel";
import { withMoreRows } from "./usePaletteResults";

const commands = actionCommands(() => () => {});
const found = (query: string) => rank(commands, query).map((r) => r.item.id);

describe("the palette's commands", () => {
  it("finds a figure, the settings and a sweep by the words people type", () => {
    expect(found("fig")[0]).toBe("figures");
    expect(found("settings")[0]).toBe("settings");
    expect(found("preferences")[0]).toBe("settings");
    expect(found("sweep")[0]).toBe("sweep");
    expect(found("export pdf")).toContain("figures");
  });

  it("finds planning, comparing, Methods, exporting and two factors by their words, never a run strewn with the letters", () => {
    expect(found("plan")[0]).toBe("plan");
    expect(found("power")[0]).toBe("plan");
    expect(found("sample size")[0]).toBe("plan");
    expect(found("compare")[0]).toBe("compare");
    expect(found("methods")[0]).toBe("record");
    expect(found("export")[0]).toBe("tables");
    expect(found("make a figure")[0]).toBe("make-figure");
    expect(found("two factors")).toContain("open-table");
  });

  it("opens Compare, Plan and a figure on the board of the run on screen, else the latest", () => {
    const to: string[] = [];
    const go = (t: string) => () => void to.push(t);
    for (const id of ["compare", "plan", "make-figure"]) actionCommands(go, "job=7").find((c) => c.id === id)!.run();
    actionCommands(go).find((c) => c.id === "plan")!.run();
    expect(to).toEqual(["/results?job=7&tool=compare", "/results?job=7&tool=plan", "/results?job=7&tool=figure", "/results?tool=plan"]);
  });

  it("sets up a trend or a score on the run on screen, and says which run (r13 a11y M4)", () => {
    const to: string[] = [];
    const go = (t: string) => () => void to.push(t);
    const here = actionCommands(go, "job=7", true);
    for (const id of ["trend", "score"]) here.find((c) => c.id === id)!.run();
    expect(to).toEqual(["/results?job=7&trend=1", "/results?job=7&score=1"]);
    expect(here.find((c) => c.id === "trend")!.detail).toBe("On this run's board");
    expect(here.find((c) => c.id === "score")!.detail).toBe("Of this run");
    // from elsewhere: the trend on the latest run named, the score on the latest run that can be scored (Results picks it)
    const elsewhere = actionCommands(go, "job=latest", false);
    for (const id of ["trend", "score"]) elsewhere.find((c) => c.id === id)!.run();
    expect(to.slice(2)).toEqual(["/results?job=latest&trend=1", "/results?score=1"]);
    expect(elsewhere.find((c) => c.id === "score")!.detail).toBe("Of the latest 2D or 3D run");
  });

  it("names the latest run in the address from Explore, so the tool asked for is never dropped on the way, and says which run", () => {
    const to: string[] = [];
    const go = (t: string) => () => void to.push(t);
    const fromExplore = actionCommands(go, "job=latest", false);
    fromExplore.find((c) => c.id === "plan")!.run();
    expect(to).toEqual(["/results?job=latest&tool=plan"]);
    expect(fromExplore.find((c) => c.id === "plan")!.detail).toBe("On the latest run's board, its strongest measure");
    expect(actionCommands(go, "job=7", true).find((c) => c.id === "plan")!.detail).toBe("On this run's board, its strongest measure");
  });
});

describe("the palette's measures of a run", () => {
  const depth = { id: "depth", title: "Dye penetration with depth", tested_metrics: ["lambda_um", "auc_normalized"], optional_metrics: {} } as unknown as Analysis;
  const measures = measureCommands(depth, "job=4", "Measures of the latest run", () => () => {});
  const ids = (query: string) => rank(measures, query).map((r) => r.item.id);

  it("finds λ by the words people type for it, and the AUC by its own, each its card's measure", () => {
    expect(ids("lambda")[0]).toBe("measure:lambda_um");
    expect(ids("censored")[0]).toBe("measure:lambda_um");
    expect(ids("auc")[0]).toBe("measure:auc_normalized");
    expect(ids("area under")[0]).toBe("measure:auc_normalized");
  });

  it("finds every measure on the run's board once its table is read: the absolute AUC and each window (r14 walk-6 L23)", () => {
    const board = ["auc_absolute_0_100um", "auc_normalized_0_100um", "auc_absolute_full", "lambda_um"];
    const found = (query: string) => rank(measureCommands(depth, "job=4", "x", () => () => {}, board), query).map((r) => r.item.id);
    expect(found("absolute auc")[0]).toMatch(/^measure:auc_absolute_/);
    expect(found("absolute")).toEqual(expect.arrayContaining(["measure:auc_absolute_0_100um", "measure:auc_absolute_full"]));
    expect(found("lambda")[0]).toBe("measure:lambda_um");
  });

  it("finds a measure the run tests separately too (dead coverage beside the main family)", () => {
    const ld = { id: "viability", title: "Live/Dead", tested_metrics: ["live_cov_frac"], secondary_metrics: ["dead_cov_frac"] } as unknown as Analysis;
    expect(measureCommands(ld, "job=4", "x", () => () => {}).map((c) => c.id)).toEqual(["measure:live_cov_frac", "measure:dead_cov_frac"]);
  });

  it("names the run on screen as this run, never the latest", () => {
    const go = () => () => {};
    const titles = actionCommands(go, "job=7", true).map((c) => `${c.title} ${c.detail ?? ""}`).join(" | ");
    expect(titles).not.toMatch(/latest/);
  });

  it("lists nothing without a finished run to open", () => {
    expect(measureCommands(depth, null, "x", () => () => {})).toEqual([]);
    expect(measureCommands(undefined, "job=4", "x", () => () => {})).toEqual([]);
  });

  it("opens the run's board and scrolls its card into view once drawn, with focus on it", async () => {
    const to: string[] = [];
    const [lambda] = measureCommands(depth, "job=4", "x", (t) => () => void to.push(t));
    lambda!.run();
    expect(to).toEqual(["/results?job=4"]);
    const card = document.createElement("section");
    card.id = "result-lambda_um";
    card.scrollIntoView = vi.fn();
    document.body.append(card);
    await vi.waitFor(() => expect(card.scrollIntoView).toHaveBeenCalled());
    expect(document.activeElement).toBe(card);
    card.remove();
  });
});

describe("a group cut short", () => {
  it("ends in an “and N more” row that shows the rest, and keeps the palette open", () => {
    const show = vi.fn();
    const items = Array.from({ length: 9 }, (_, i) => ({ id: `s${i}`, group: "Stacks in Gel A", title: `sample ${i}`, icon: null, run: () => {} }));
    const [group] = withMoreRows(groupRanked(rank(items, "sample"), "sample"), show);
    const last = group!.entries.at(-1)!.item;
    expect(group!.entries).toHaveLength(9);
    expect(last.title).toBe("and 1 more");
    expect(last.keepOpen).toBe(true);
    last.run();
    expect(show).toHaveBeenCalledWith("Stacks in Gel A");
    expect(withMoreRows(groupRanked(rank(items, "sample"), "sample", new Set(["Stacks in Gel A"])), show)[0]!.entries).toHaveLength(9);
  });
});

// r15 timecourse L23: "blank" found only "Run an experiment"
describe("the palette's blanks", () => {
  it("finds the analyses that take a blank, and the stacks named like one, by \"blank\"", () => {
    const depth = { id: "depth", title: "Dye penetration with depth", summary: "How deep the dye gets.", uses_blank: true, params: [], tested_metrics: [], optional_metrics: {} } as unknown as Analysis;
    const live = { id: "viability", title: "Live/Dead viability", summary: "Live and dead cells.", uses_blank: false, params: [], tested_metrics: [], optional_metrics: {} } as unknown as Analysis;
    const ids = (query: string) => rank([...analysisCommands([depth, live], () => () => {}), ...stackCommands(["/d/A/no fluoro.oib", "/d/A/s1.oib"], "Stacks", () => {}, () => {})], query).map((r) => r.item.id);
    expect(ids("blank")).toEqual(expect.arrayContaining(["analysis:depth", "stack:/d/A/no fluoro.oib"]));
    expect(ids("blank")).not.toContain("analysis:viability");
    expect(ids("blank")).not.toContain("stack:/d/A/s1.oib");
  });
});
