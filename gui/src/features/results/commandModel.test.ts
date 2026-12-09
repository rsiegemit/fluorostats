import { describe, expect, it } from "vitest";
import type { RunFile, Table } from "@/api/types";
import { figureGroups, formatName, powerSeries, samplesNeeded, stratifiedContrasts } from "./commandModel";

const t = (columns: string[], rows: Table["rows"]): Table => ({ columns, rows, truncated: false });
const file = (name: string, kind: RunFile["kind"] = "image"): RunFile => ({ name, path: `/out/${name}`, kind, size: 1 });

describe("stats and power results", () => {
  it("names each stratified test by its stratum", () => {
    const table = t(["day", "metric", "group_a", "group_b", "n_a", "n_b", "p", "q", "cliffs_delta"], [[1, "area", "A", "B", 3, 3, 0.1, 0.2, 0.5]]);
    const [c] = stratifiedContrasts(table);
    expect(c).toMatchObject({ metric: "area", window: "day=1", a: "A", b: "B", p: 0.1, delta: 0.5 });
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
    expect(rows[0]).toEqual({ metric: "area", pair: "B vs A", pilot: "4 vs 3", needed: 6, target: 0.8, maxN: 20, powerAtMax: 1 });
    expect(rows[1]!.needed).toBeNull();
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
