import { describe, expect, it } from "vitest";
import type { RunFile, Table } from "@/api/types";
import { figureGroups, formatName, neededText, powerSeries, powerVerdict, samplesNeeded, smallestTried, stratifiedContrasts } from "./commandModel";
import { effectRows } from "./statsRows";
import { contrastLabel, type MetricSpec } from "./summaryModel";

const t = (columns: string[], rows: Table["rows"]): Table => ({ columns, rows, truncated: false });
const file = (name: string, kind: RunFile["kind"] = "image"): RunFile => ({ name, path: `/out/${name}`, kind, size: 1 });

describe("stats and power results", () => {
  it("names each stratified test by its stratum", () => {
    const table = t(["day", "metric", "group_a", "group_b", "n_a", "n_b", "p", "q", "cliffs_delta"], [[1, "area", "A", "B", 3, 3, 0.1, 0.2, 0.5]]);
    const [c] = stratifiedContrasts(table);
    expect(c).toMatchObject({ metric: "area", window: "", stratum: "day 1", a: "A", b: "B", p: 0.1, delta: 0.5 });
    // every row says its stratum in words, even where the measure has its own label
    const area: MetricSpec = { column: "area", label: "Area", format: "number" } as MetricSpec;
    expect(contrastLabel(c!, [area])).toBe("Area · day 1");
    const two = t(["day", "site", "metric", "group_a", "group_b", "p"], [[14, "top", "area", "A", "B", 0.1]]);
    expect(stratifiedContrasts(two)[0]!.stratum).toBe("day 14, site top");
    expect(effectRows(stratifiedContrasts(two), [area])[0]!.label).toBe("Area · day 14, site top");
  });

  it("draws one power line per measure and pair, by planned n", () => {
    const curve = t(
      ["group_a", "group_b", "metric", "n", "power"],
      [
        ["A", "B", "area", 6, 0.7],
        ["A", "B", "area", 4, 0.4],
        ["A", "B", "count", 4, null],
      ],
    );
    expect(powerSeries(curve)).toEqual([
      { metric: "area", pair: "B vs A", points: [{ n: 4, power: 0.4 }, { n: 6, power: 0.7 }] },
    ]);
  });

  it("reads the samples needed, empty where the target was not reached", () => {
    const columns = ["group_a", "group_b", "metric", "n_pilot_a", "n_pilot_b", "target_power", "n_required", "max_n", "power_at_max_n"];
    const rows = samplesNeeded(t(columns, [["A", "B", "area", 3, 4, 0.8, 6, 20, 1], ["A", "B", "count", 3, 4, 0.8, null, 20, 0.5]]));
    expect(rows[0]).toEqual({ metric: "area", pair: "B vs A", pilot: "4 vs 3", pilots: [4, 3], needed: 6, target: 0.8, maxN: 20, minN: null, powerAtMax: 1 });
    expect(rows[1]!.needed).toBeNull();
  });

  it("says “or fewer” where the smallest size tried already reaches the target, and answers first in words", () => {
    const columns = ["group_a", "group_b", "metric", "n_pilot_a", "n_pilot_b", "target_power", "n_required", "max_n", "power_at_max_n"];
    const table = t(columns, [["A", "B", "area", 3, 3, 0.8, 4, 20, 1], ["A", "B", "count", 3, 3, 0.8, 8, 20, 1]]);
    const rows = samplesNeeded(table, smallestTried("4,6,8,10"));
    expect(rows.map(neededText)).toEqual(["4 or fewer per group", "8 per group"]);
    expect(powerVerdict(rows, 0.8)).toBe("8 samples per group detect every difference in the pilot with 80 % power.");
    expect(powerVerdict(rows.slice(0, 1), 0.8)).toBe("4 or fewer samples per group detect every difference in the pilot with 80 % power (already at the smallest size tried).");
    const short = samplesNeeded(t(columns, [["A", "B", "area", 3, 3, 0.8, null, 20, 0.4]]));
    expect(powerVerdict(short, 0.8)).toBe("No size tried, up to 20 per group, reaches 80 % power for Area (40 % there).");
    expect(powerVerdict([], 0.8)).toBe("");
    expect(smallestTried(undefined)).toBeNull();
    expect(smallestTried("x")).toBeNull();
  });
});

describe("figure results", () => {
  it("groups each figure's formats under its name, PNG first, and ignores other files", () => {
    const groups = figureGroups([file("box_area.svg", "vector"), file("box_area.png"), file("box_area.pdf", "pdf"), file("run_config.json", "record"), file("mip.png")]);
    expect(groups.map((g) => g.stem)).toEqual(["box_area", "mip"]);
    expect(groups[0]!.formats.map(formatName)).toEqual(["PNG", "SVG", "PDF"]);
    expect(groups[0]!.preview?.name).toBe("box_area.png");
    expect(figureGroups([file("x.svg", "vector")])[0]!.preview).toBeNull();
  });
});
