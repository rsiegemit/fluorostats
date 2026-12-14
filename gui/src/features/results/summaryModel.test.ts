import type { Table } from "@/api/types";
import {
  chartableMetrics,
  columnSpec,
  parseFailures,
  contrastLabel,
  deltaWords,
  formatTick,
  withUnit,
  groupOrder,
  jitter,
  meanSem,
  boardMetrics,
  metricsFor,
  minimumP,
  nearestPoints,
  orientContrasts,
  parseContrasts,
  profileSeries,
  smallestN,
  stripGroups,
  tickDecimals,
} from "./summaryModel";
import { setPixelUnits } from "@/lib/metrics";
import { summarySpec, usualMeasures } from "@/lib/analyses";
import { TEST_CATALOG } from "@/test/catalog";

const perStack: Table = {
  columns: ["group", "stack", "role", "density_per_mm3"],
  rows: [
    ["Basic", "Basic 1", "primary", 10],
    ["Basic", "Basic 2", "primary", 20],
    ["Basic", "Basic 3", "primary", null],
    ["Agar", "Agar 1", "primary", 30],
    ["Agar", "Agar 1b", "aux", 99],
  ],
  truncated: false,
};

describe("summary specs", () => {
  it("reads each analysis's table from the registry", () => {
    expect(summarySpec("quant3d", TEST_CATALOG)!.groupColumn).toBe("condition");
    expect(summarySpec("depth", TEST_CATALOG)!.profiles).toBe("group_depth_summary.csv");
  });

  it("keeps only metrics present in the table", () => {
    expect(metricsFor("domains", perStack.columns).map((m) => m.column)).toEqual(["density_per_mm3"]);
  });

  it("finds the normalised AUC once per depth window, then λ: the absolute AUC, never tested, is no default", () => {
    const cols = ["auc_normalized_0_100um", "auc_absolute_0_100um", "auc_normalized_full", "lambda_um"];
    expect(metricsFor("depth", cols).map((m) => [m.column, m.label])).toEqual([
      ["auc_normalized_0_100um", "Normalised AUC, 0–100 µm"],
      ["auc_normalized_full", "Normalised AUC, full depth"],
      ["lambda_um", "Penetration constant λ"],
    ]);
  });

  it("puts the signal left at each chosen depth on a depth run's board, as a share of the surface", () => {
    const cols = ["auc_normalized_0_100um", "lambda_um", "retention_240um", "retention_12p5um"];
    expect(metricsFor("depth", cols).map((m) => [m.column, m.label, m.format])).toEqual([
      ["auc_normalized_0_100um", "Normalised AUC, 0–100 µm", "number"],
      ["lambda_um", "Penetration constant λ", "number"],
      ["retention_240um", "Signal left at 240 µm", "percent"],
      ["retention_12p5um", "Signal left at 12.5 µm", "percent"],
    ]);
  });

  it("labels a column by what it means in that analysis", () => {
    const cols = ["volume_fraction"];
    expect(metricsFor("domains", cols)[0]!.label).toBe("Share of material volume");
    expect(metricsFor("quant3d", cols)[0]!.label).toBe("Volume fraction");
  });

  it("reads quant runs' tests from plots/pvalues.csv and their skipped files from failures.csv", () => {
    expect(summarySpec("quant2d", TEST_CATALOG)!).toMatchObject({ comparisons: "plots/pvalues.csv", failures: "failures.csv" });
    expect(summarySpec("domains", TEST_CATALOG)!.comparisons).toBe("contrasts.csv");
  });
});

describe("chartable metrics", () => {
  const table: Table = {
    columns: ["group", "stack", "role", "px_um", "lambda_um", "lambda_fit_ok", "auc_absolute_0_100um", "notes", "mystery_score", "empty"],
    rows: [
      ["A", "a1", "primary", 2.5, 80, 1, 1000, "ok", 3, null],
      ["B", "b1", "primary", 2.5, null, 0, 1200, "", 4, null],
    ],
    truncated: false,
  };

  it("offers every numeric measure, not the condition, sample, bookkeeping, text or empty columns", () => {
    expect(chartableMetrics("depth", table).map((m) => m.column)).toEqual(["lambda_um", "auc_absolute_0_100um", "mystery_score"]);
  });

  it("lists an area once, in µm² when calibrated and by its pixel column when not, never twice as px² (r14 walk-4 G2)", () => {
    const areas: Table = { columns: ["condition", "file", "mean_cluster_area_px", "mean_cluster_area_um2"], rows: [["A", "a.png", 164, 164]], truncated: false };
    expect(chartableMetrics("quant2d", areas).map((m) => m.column)).toEqual(["mean_cluster_area_um2"]);
    setPixelUnits(true);
    try {
      expect(chartableMetrics("quant2d", areas).map((m) => [m.column, m.label])).toEqual([["mean_cluster_area_px", "Mean cluster area"]]);
      // the board's usual measures name the same column, so the area is on the board once
      expect(metricsFor("quant2d", areas.columns).map((m) => m.column)).toEqual(["mean_cluster_area_px"]);
    } finally {
      setPixelUnits(false);
    }
  });

  it("names each from the dictionary, a per-window column with its window, an unknown one readably", () => {
    expect(chartableMetrics("depth", table).map((m) => m.label)).toEqual(["Penetration constant λ", "Absolute AUC, 0–100 µm", "Mystery score"]);
    expect(columnSpec("viability", "viability_count_consensus")).toMatchObject({ label: "Viability (by count)", format: "percent" });
  });
});

describe("the board's usual measures", () => {
  const of = (id: string) => TEST_CATALOG.find((a) => a.id === id)!;

  it("are what the run tests, the catalog's, in the layout's order first (a new lab's effect in the largest piece is charted)", () => {
    const quant2d = usualMeasures("quant2d", of("quant2d"));
    expect(quant2d.slice(0, 4)).toEqual(["area_fraction", "n_components", "mean_cluster_area_um2", "coverage_tile_cv"]);
    expect(quant2d).toEqual(expect.arrayContaining(["largest_component_fraction", "coverage_morans_i", "median_cluster_area_px"]));
    // a twin in the other unit is listed once
    expect(quant2d).not.toContain("mean_cluster_area_px");
    // an untested measure is no default; one written only when switched on is
    expect(usualMeasures("depth", of("depth"))).toEqual(["auc_normalized", "lambda_um", "retention"]);
    expect(usualMeasures("domains", of("domains"))).toEqual(["density_per_mm3", "volume_fraction", "median_eq_diameter_um", "median_enrichment"]);
    // the layout's own list until the catalog is read
    expect(usualMeasures("depth", undefined)).toEqual(["auc_normalized", "lambda_um", "retention"]);
  });
});

describe("opt-in measures", () => {
  const optional_metrics = { object_homogeneity: ["object_centroid_gini", "object_centroid_cv"], point_pattern: ["morisita_index", "quadrat_vmr"], radial_centre: ["angular_gini"] };
  const optional = { tested_metrics: ["area_fraction"], optional_metrics };
  const columns = ["condition", "area_fraction", "object_centroid_gini", "object_centroid_cv", "morisita_index", "quadrat_vmr", "angular_gini"];

  it("puts the measures of every setting the run turned on first on the board, in the dictionary's words", () => {
    const config = { object_homogeneity: true, point_pattern: true, radial_centre: "off" };
    expect(boardMetrics("quant2d", columns, config, optional).map((m) => m.column)).toEqual(["object_centroid_gini", "object_centroid_cv", "morisita_index", "quadrat_vmr", "area_fraction"]);
    expect(boardMetrics("quant2d", columns, { point_pattern: false }, optional).map((m) => m.column)).toEqual(["area_fraction"]);
    expect(boardMetrics("quant2d", ["area_fraction"], config, optional).map((m) => m.column)).toEqual(["area_fraction"]);
    expect(boardMetrics("quant2d", columns, null, undefined).map((m) => m.column)).toEqual(["area_fraction"]);
  });
});

describe("stripGroups", () => {
  const spec = summarySpec("domains", TEST_CATALOG)!;

  it("groups samples by condition, in manifest order when given", () => {
    const groups = stripGroups(perStack, spec, "density_per_mm3", ["Agar", "Basic"]);
    expect(groups.map((g) => [g.name, g.series])).toEqual([
      ["Agar", 0],
      ["Basic", 1],
    ]);
  });

  it("means primary samples only, counts extra fields and missing values apart", () => {
    const [glass, agar] = stripGroups(perStack, spec, "density_per_mm3");
    expect(glass).toMatchObject({ n: 2, nPrimary: 3, missing: 1, nAux: 0, mean: 15 });
    expect(agar).toMatchObject({ n: 1, nPrimary: 1, nAux: 1, mean: 30 });
    expect(agar!.points.find((p) => p.aux)?.label).toBe("Agar 1b");
    expect(smallestN([glass!, agar!])).toBe(1);
  });

  it("counts the samples with no usable volume apart from other missing values", () => {
    const t: Table = { columns: ["group", "stack", "role", "usable_volume_mm3", "density_per_mm3"], rows: [["Z", "z1", "primary", 0, null], ["Z", "z2", "primary", 0.002, null], ["Z", "z3", "primary", 0.002, 4]], total_rows: 3, truncated: false } as unknown as Table;
    const [z] = stripGroups(t, spec, "density_per_mm3");
    expect(z).toMatchObject({ n: 1, missing: 2, noVolume: 1 });
    expect(stripGroups(perStack, spec, "density_per_mm3")[0]!.noVolume).toBeUndefined();
  });

  it("counts a λ only where the run accepted its fit, as group_depth_summary.csv does", () => {
    // a depth run's auc_per_stack.csv: lambda_um stays filled for rejected fits (lambda_fit_ok = 0)
    const auc: Table = {
      columns: ["group", "stack", "role", "lambda_um", "lambda_fit_ok"],
      rows: [
        ["Agar 0.5%", "d1", "primary", 124, 1],
        ["Agar 0.5%", "d2", "primary", 190, 0],
        ["Agar 0.5%", "d3", "primary", null, 0],
        ["Basic", "g1", "primary", 130, 1],
        ["Basic", "g2", "primary", 144, 1],
      ],
      truncated: false,
    };
    const [agar, gel] = stripGroups(auc, summarySpec("depth", TEST_CATALOG)!, "lambda_um");
    // n_lambda_ok and lambda_mean_um of the run's group summary: 1 and 124; 2 and 137
    expect(agar).toMatchObject({ n: 1, mean: 124, missing: 2, nPrimary: 3 });
    expect(agar!.points.map((p) => p.value)).toEqual([124]);
    expect(gel).toMatchObject({ n: 2, mean: 137, missing: 0 });
    // without the validity column (an older run), every value counts
    const old = { ...auc, columns: auc.columns.slice(0, 4), rows: auc.rows.map((r) => r.slice(0, 4)) };
    expect(stripGroups(old, summarySpec("depth", TEST_CATALOG)!, "lambda_um")[0]).toMatchObject({ n: 2 });
  });

  it("draws an extra field only in the depth windows it reaches, and counts the ones it does not", () => {
    // short extra fields (139 µm deep) beside deep stacks: their 0–200 µm AUC covers only 139 µm
    const auc: Table = {
      columns: ["group", "stack", "role", "auc_normalized_0_100um", "auc_normalized_0_200um", "window_complete_0_100um", "window_complete_0_200um"],
      rows: [
        ["Gel", "deep 1", "primary", 100, 204, 1, 1],
        ["Gel", "deep 2", "primary", 98, 203, 1, 1],
        ["Gel", "short 1", "aux", 99, 138, 1, 0],
        ["Gel", "short 2", "aux", 97, 140, 1, 0],
      ],
      truncated: false,
    };
    const depth = summarySpec("depth", TEST_CATALOG)!;
    const [reached] = stripGroups(auc, depth, "auc_normalized_0_100um");
    expect(reached).toMatchObject({ n: 2, nAux: 2, short: 0 });
    const [cut] = stripGroups(auc, depth, "auc_normalized_0_200um");
    expect(cut).toMatchObject({ n: 2, nAux: 0, short: 2, mean: 203.5 });
    expect(cut!.points.map((p) => p.label)).toEqual(["deep 1", "deep 2"]);
  });

  it("returns nothing for a missing column", () => {
    expect(stripGroups(perStack, spec, "nope")).toEqual([]);
  });

  it("orders unknown groups after preferred ones", () => {
    expect(groupOrder(["b", "a", "c", "a"], ["c", "x", "a"])).toEqual(["c", "a", "b"]);
  });
});

describe("jitter", () => {
  const R = 4.5;
  const overlaps = (ys: number[], xs: number[]) =>
    xs.some((x, i) => xs.some((x2, j) => j > i && Math.hypot(x - x2, ys[i]! - ys[j]!) < 2 * R));

  it("leaves lone values on the centre line", () => {
    expect(jitter([10, 100, 40], R, 40)).toEqual([0, 0, 0]);
    expect(jitter([], R, 40)).toEqual([]);
  });

  it("makes every one of many identical values visible, within the band", () => {
    const ys = new Array(8).fill(120);
    const xs = jitter(ys, R, 50);
    expect(overlaps(ys, xs)).toBe(false);
    expect(xs.every((x) => Math.abs(x) <= 50)).toBe(true);
    expect(xs[0]).toBe(0);
    expect(Math.sign(xs[1]!)).toBe(-1); // odd samples try the left first
    expect(Math.sign(xs[2]!)).toBe(1);
  });

  it("separates near-equal values that would touch", () => {
    const ys = [100, 104, 108, 200];
    const xs = jitter(ys, R, 40);
    expect(overlaps(ys, xs)).toBe(false);
    expect(xs[3]).toBe(0);
  });

  it("is deterministic and stays bounded when the band is too narrow", () => {
    const ys = new Array(12).fill(50);
    expect(jitter(ys, R, 10)).toEqual(jitter(ys, R, 10));
    expect(jitter(ys, R, 10).every((x) => Math.abs(x) <= 10)).toBe(true);
    expect(jitter(ys, R, 0)).toEqual(new Array(12).fill(0));
  });
});

describe("depth profiles", () => {
  const summary: Table = {
    columns: ["group", "n_primary_stacks", "depth_um", "normalized_mean", "normalized_sem"],
    rows: [
      ["Basic", 3, 4.8, 0.9, 0.01],
      ["Basic", 3, 0, 1, 0.001],
      ["Agar", 3, 0, 1, null],
      ["Agar", 3, 4.8, null, null],
    ],
    truncated: false,
  };

  it("reshapes the group summary into sorted series", () => {
    const series = profileSeries(summary, "normalized");
    expect(series.map((s) => [s.name, s.n, s.points.length])).toEqual([
      ["Basic", 3, 2],
      ["Agar", 3, 1],
    ]);
    expect(series[0]!.points.map((p) => p.depth)).toEqual([0, 4.8]);
    expect(series[1]!.points[0]!.sem).toBeNull();
    expect(profileSeries(summary, "bg_subtracted")).toEqual([]);
  });

  it("reads viability's per-depth group table, its n from n_stacks", () => {
    const viability: Table = {
      columns: ["group", "n_stacks", "depth_um", "viability_by_z_mean", "viability_by_z_sem"],
      rows: [
        ["Day 1", 2, 0, 0.9, 0.02],
        ["Day 1", 2, 5, 0.8, 0.05],
        ["Day 5", 3, 0, 0.6, 0.1],
      ],
      truncated: false,
    };
    const series = profileSeries(viability, "viability_by_z", ["Day 5", "Day 1"]);
    expect(series.map((s) => [s.name, s.series, s.n, s.points.length])).toEqual([
      ["Day 5", 0, 3, 1],
      ["Day 1", 1, 2, 2],
    ]);
  });

  it("gives a mean and its standard error, none from one value", () => {
    expect(meanSem([2, 4])).toEqual({ mean: 3, sem: 1 });
    expect(meanSem([5])).toEqual({ mean: 5, sem: null });
  });

  it("reads the nearest point of each series", () => {
    const read = nearestPoints(profileSeries(summary, "normalized"), 4);
    expect(read.map((r) => r.point?.depth)).toEqual([4.8, 0]);
  });
});

describe("contrasts", () => {
  const table: Table = {
    columns: ["metric", "window", "group_a", "group_b", "n_a", "n_b", "U", "p", "q", "cliffs_delta", "test", "correction", "reason", "n_partial"],
    rows: [
      ["auc_normalized", "0_100um", "Basic", "Agar", 3, 3, 2, 0.4, 0.4, -0.5556, "Mann-Whitney U, two-sided", "BH", null, 0],
      ["median_enrichment", null, "Basic", "Agar", 1, 3, null, null, null, null, "Mann-Whitney U, two-sided", "BH", "n<2", 0],
    ],
    truncated: false,
  };

  it("parses rows, keeping missing values as null", () => {
    const [a, b] = parseContrasts(table);
    expect(a).toMatchObject({ metric: "auc_normalized", window: "0_100um", nA: 3, p: 0.4, delta: -0.5556 });
    expect(b).toMatchObject({ window: "", p: null, reason: "n<2" });
  });

  it("labels contrasts with the summary's names", () => {
    const metrics = metricsFor("depth", ["auc_normalized_0_100um"]);
    expect(contrastLabel({ metric: "auc_normalized", window: "0_100um" }, metrics)).toBe("Normalised AUC, 0–100 µm");
    expect(contrastLabel({ metric: "lambda_um", window: "" }, [])).toBe("Penetration constant λ");
    expect(contrastLabel({ metric: "auc_absolute", window: "full" }, [])).toBe("Absolute AUC, full depth");
    expect(contrastLabel({ metric: "porosity_pct", window: "" }, [])).toBe("Porosity (%)");
  });

  it("reads the quant commands' pvalues.csv, all pairs, in the same shape", () => {
    const pv: Table = {
      columns: ["metric", "condition_a", "condition_b", "n_a", "n_b", "p_value", "q_value", "significance", "cliffs_delta", "test", "correction", "reason"],
      rows: [
        ["area_fraction", "A", "B", 3, 3, 0.1, 0.15, "ns", -1, "Mann-Whitney U, two-sided", "BH", null],
        ["area_fraction", "A", "C", 3, 2, null, null, null, 0, "Mann-Whitney U, two-sided", "BH", "all values tied"],
      ],
      truncated: false,
    };
    const [ab, ac] = parseContrasts(pv);
    expect(ab).toMatchObject({ metric: "area_fraction", window: "", a: "A", b: "B", nA: 3, nB: 3, p: 0.1, q: 0.15, delta: -1, correction: "BH" });
    expect(ac).toMatchObject({ a: "A", b: "C", p: null, q: null, reason: "all values tied" });
  });

  it("reads each test treated against control: the control, else the earlier condition, second", () => {
    const [auc, untested] = parseContrasts(table);
    // Basic is the control: the pair reads Agar against Basic, δ and the sample sizes swapped with it
    const [flipped] = orientContrasts([auc!], ["Basic", "Agar"], "Basic");
    expect(flipped).toMatchObject({ a: "Agar", b: "Basic", nA: 3, nB: 3, delta: 0.5556, u: 2 });
    // without a control, the later condition of the run's order comes first
    expect(orientContrasts([auc!], ["Agar", "Basic"])[0]).toMatchObject({ a: "Basic", b: "Agar", delta: -0.5556 });
    // conditions the order does not name fall back to natural order (day 5 after day 1); an untested δ stays null
    const days = { ...untested!, a: "day 1", b: "day 5", nA: 6, nB: 6, delta: -1, u: 0 };
    expect(orientContrasts([days])[0]).toMatchObject({ a: "day 5", b: "day 1", delta: 1, u: 0 });
    expect(orientContrasts([{ ...days, u: 36 }])[0]!.u).toBe(0);
    expect(orientContrasts([untested!])[0]).toMatchObject({ a: "Basic", b: "Agar", delta: null });
  });
});

describe("failures", () => {
  it("lists each file not measured with its condition and reason", () => {
    const table: Table = {
      columns: ["file", "condition", "error"],
      rows: [
        ["broken.tif", "Treated", "TiffFileError: not a TIFF file"],
        ["cut.tif", "A", "ValueError: cut.tif: the file is truncated or damaged"],
        ["x.tif", null, null],
      ],
      truncated: false,
    };
    // the reason in words: no Python error type, no repeat of the file's name
    expect(parseFailures(table)).toEqual([
      { file: "broken.tif", condition: "Treated", error: "not a TIFF file" },
      { file: "cut.tif", condition: "A", error: "the file is truncated or damaged" },
      { file: "x.tif", condition: "", error: "" },
    ]);
  });

  it("puts Cliff's δ in words naming the condition that tends higher", () => {
    expect(deltaWords(-0.5556, "Basic", "Agar")).toBe("Agar tends higher (large)");
    expect(deltaWords(0.4, "Basic", "Agar")).toBe("Basic tends higher (medium)");
    expect(deltaWords(0.2, "Basic", "Agar")).toBe("Basic tends higher (small)");
    expect(deltaWords(0.1, "Basic", "Agar")).toBe("no clear tendency");
    expect(deltaWords(null, "Basic", "Agar")).toBe("not computed");
  });

  it("knows the smallest p an exact Mann-Whitney test can reach", () => {
    expect(minimumP(3, 3)).toBeCloseTo(0.1);
    expect(minimumP(4, 4)).toBeCloseTo(2 / 70);
    expect(minimumP(1, 3)).toBe(0.5);
    expect(minimumP(0, 3)).toBe(1);
  });
});

describe("axis ticks", () => {
  it("uses as many decimals as the tick step needs", () => {
    expect(tickDecimals([0, 50, 100])).toBe(0);
    expect(tickDecimals([0, 0.5, 1])).toBe(1);
    expect(tickDecimals([0.1, 0.2])).toBe(1);
    expect(tickDecimals([0, 0.02, 0.04])).toBe(2);
    expect(tickDecimals([0.0358, 0.0359], 100)).toBe(2);
    expect(tickDecimals([1])).toBe(0);
  });

  it("formats ticks in the metric's style, the unit left to the axis title once", () => {
    expect(formatTick(0.035, "percent", 1)).toBe("3.5");
    expect(formatTick(2.5, "fold", 1)).toBe("2.5");
    expect(formatTick(1500, "number", 0)).toBe("1,500");
    expect(withUnit("Viability", "percent")).toBe("Viability (%)");
    expect(withUnit("Fold change (×)", "fold")).toBe("Fold change (×)");
    expect(withUnit("Fold change", "fold")).toBe("Fold change (×)");
    expect(withUnit("Count", "number")).toBe("Count");
  });
});
