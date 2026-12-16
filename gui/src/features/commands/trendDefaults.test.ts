import { describe, expect, it } from "vitest";
import type { Table } from "@/api/types";
import { censoredMeasures, trendDefaults, trendLeftOut } from "./trendDefaults";
import { emptyGroupsNote } from "./commandModel";
import { takeTrendMin, trendMinGroups } from "@/lib/trendMin";
import seriesCases from "../../../../tests/ordered_series_cases.json";
import { CATALOG } from "@/test/catalog";
import { orderedSeries } from "@/lib/series";

describe("a dose or time series", () => {
  it("is the command line's (natural_order.ordered_series): the same names, in the same order", () => {
    // Regression: names the board drew as a series were none in the saved figures, so a condition had two colours
    expect(seriesCases.cases.length).toBeGreaterThanOrEqual(20);
    for (const c of seriesCases.cases) expect(orderedSeries(c.names, c.control), c.names.join(", ")).toEqual(c.series);
  });
});

describe("the fewest conditions of a trend", () => {
  it("is the engine's, as the catalog serves it, for every analysis", () => {
    expect(new Set(CATALOG.map((a) => a.trend_min_groups))).toEqual(new Set([trendMinGroups()]));
  });

  it("is the one the catalog serves once it is read, wherever a view asks (r13 hc N5)", () => {
    const shipped = trendMinGroups();
    try {
      takeTrendMin([{ trend_min_groups: shipped + 1 }]);
      expect(trendMinGroups()).toBe(shipped + 1);
      // a dialog's trend refuses fewer groups than the served minimum, and says the served number
      expect(emptyGroupsNote([], { analyses: ["trend"] }, shipped).problem).toMatch(new RegExp(`^A trend needs ${shipped + 1} or more groups`));
      takeTrendMin([{}]);
      expect(trendMinGroups()).toBe(shipped + 1);
    } finally {
      takeTrendMin([{ trend_min_groups: shipped }]);
    }
  });
});

describe("trendLeftOut", () => {
  // the full depth spans 475.2–499.2 µm with 4.8 µm steps (more than one z-step and 1 %)
  const depths: Table = {
    columns: ["group", "role", "auc_normalized_0_100um", "auc_normalized_full", "window_covered_um_full", "voxel_z_um", "n_objects", "n_components"],
    rows: [
      ["4h", "primary", 1, 10, 475.2, 4.8, 3, 3],
      ["12h", "primary", 2, 20, 480, 4.8, 4, 4],
      ["72h", "primary", 3, 30, 499.2, 4.8, 5, 5],
    ],
    truncated: false,
  };

  it("never ticks a full depth over stacks of different depths (corr M2, paper M3), nor a copy of a measure (quant M12)", () => {
    const measures = ["auc_normalized_0_100um", "auc_normalized_full", "n_objects", "n_components"];
    expect(trendLeftOut(measures, depths)).toEqual([
      { m: "auc_normalized_full", why: "depths" },
      { m: "n_components", why: "copy", of: "n_objects" },
    ]);
    expect(trendDefaults(measures, depths)).toEqual(["auc_normalized_0_100um", "n_objects"]);
  });

  it("ticks the full depth when every stack reaches one depth (within one z-step)", () => {
    const alike: Table = { ...depths, rows: depths.rows.map((r) => [...r.slice(0, 4), 480, ...r.slice(5)]) };
    expect(trendDefaults(["auc_normalized_full"], alike)).toEqual(["auc_normalized_full"]);
    expect(trendLeftOut(["auc_normalized_full"], null)).toEqual([]);
  });
});

const depth: Table = {
  columns: ["group", "role", "auc_normalized_0_100um", "lambda_um", "lambda_censored"],
  rows: [
    ["4h", "primary", 1, 50, ""],
    ["72h", "primary", 2, null, "above"],
    ["72h", "aux", 3, null, "above"],
  ],
  truncated: false,
};

describe("trendDefaults", () => {
  it("ticks every measure but one with right-censored samples (the board's count and the dialog agree)", () => {
    // Regression (corr L2, walk-5 L9): the board offered a trend "in all 2 measures" and the dialog ticked 1
    expect(trendDefaults(["auc_normalized_0_100um", "lambda_um"], depth)).toEqual(["auc_normalized_0_100um"]);
    expect(censoredMeasures(["auc_normalized_0_100um", "lambda_um"], depth)).toEqual(["lambda_um"]);
  });

  it("keeps every measure when all are censored, when no table is read, or for an unknown column", () => {
    expect(trendDefaults(["lambda_um"], depth)).toEqual(["lambda_um"]);
    expect(trendDefaults(["lambda_um", "auc_normalized_0_100um"], null)).toEqual(["lambda_um", "auc_normalized_0_100um"]);
    expect(trendDefaults(["Area µm²", "Ωmega"], depth)).toEqual(["Area µm²", "Ωmega"]);
  });

  it("never counts censoring found only in a run's extra (aux) rows", () => {
    const auxOnly: Table = { ...depth, rows: [["4h", "primary", 1, 50, ""], ["72h", "aux", 3, null, "above"]] };
    expect(trendDefaults(["auc_normalized_0_100um", "lambda_um"], auxOnly)).toEqual(["auc_normalized_0_100um", "lambda_um"]);
  });
});
