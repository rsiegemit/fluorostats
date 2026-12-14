import { describe, expect, it } from "vitest";
import type { Command, Param, Table } from "@/api/types";
import { fileLabels } from "@/features/results/columnNames";
import { TEST_CATALOG } from "@/test/catalog";

const FILES = fileLabels(TEST_CATALOG);
import { colourColumnOf, commandHeading, figureLook, emptyGroups, emptyGroupsNote, withoutGroups, firstPresent, followMeasures, formFields, formParams, groupAxis, groupColumnOf, shownLabels, initialValues, isCommandId, jobLabel, joinKeys, listedMeasures, leavesExtraOut, missingColumns, orderStart, referenceStart, runColorsStart, rejectedOut, rowFilterStart, sharedColumns, sideRunKind, baseFirstNote, tableContext, tableName, trendGiven, untickedNote } from "./commandModel";
import { TOOLS } from "@/lib/tools";
import { setPixelUnits } from "@/lib/metrics";
import { seriesNumbers, orderedSeries, trendOrder } from "@/lib/series";

const param = (name: string, kind: Param["kind"], value: unknown = null): Param => ({
  name,
  label: name,
  help: "",
  kind,
  default: value,
  min: null,
  max: null,
  step: null,
  unit: null,
  choices: null,
  choice_labels: null,
  advanced: false,
  invert: false,
});

const figure: Command = {
  id: "figure",
  title: "Make a figure",
  summary: "",
  input: "table",
  params: [param("group", "column"), param("metric", "metrics", []), param("rows", "column"), param("style", "choice", "house")],
  variants: [
    { id: "box", label: "Box plot", help: "", takes: ["group", "metric", "style"], defaults: { group: "condition" } },
    { id: "heatmap", label: "Effect-size heatmap", help: "", takes: ["rows", "style"], defaults: { rows: "metric" } },
  ],
  column_defaults: { group: ["group", "condition"] },
  outputs: [],
};

const table: Table = {
  columns: ["group", "file", "area", "count", "flag"],
  rows: [
    ["B", "b1", 1.5, 3, "yes"],
    ["A", "a1", 2, null, "no"],
    ["B", "b2", 1, 4, "yes"],
  ],
  truncated: false,
};

describe("command forms", () => {
  it("shows a figure kind's own settings, its column settings preset to the column the command would use", () => {
    const box = figure.variants[0]!;
    expect(formParams(figure, box).map((p) => p.name)).toEqual(["group", "metric", "style"]);
    expect(formParams(figure, null)).toHaveLength(4);
    // the kind's default "condition" is absent: the command's fallback "group" is present
    expect(initialValues(figure, box, table.columns)).toEqual({ group: "group", metric: [], style: "house" });
    expect(initialValues(figure, figure.variants[1]!, ["metric", "x"], { style: "compact" })).toEqual({ rows: "metric", style: "compact" });
    // Regression: Plan opened on "Compare against: Not set" though the run has a control; it starts on it
    const plan = { ...figure, id: "power" as const, params: [param("reference", "group")] };
    expect(referenceStart(plan, ["Day 1", "Day 5"], "Day 1")).toEqual({ reference: "Day 1" });
    expect(referenceStart(plan, ["Day 1", "Day 5"], "Gone")).toEqual({});
    expect(referenceStart(plan, ["Day 1"], null)).toEqual({});
    // Regression: the dialog showed "Bar across each group: None" while the figure drew a bar; a choice left to the kind shows its own value
    const center = { ...param("center", "choice", null), choices: ["median", "mean"] };
    const strip = { id: "strip", label: "Dot plot", help: "", takes: ["center"], defaults: { center: "median" } };
    const withCenter = { ...figure, params: [...figure.params, center], variants: [strip] };
    expect(initialValues(withCenter, strip, [])).toEqual({ center: "median" });
    expect(initialValues(withCenter, strip, [], { center: "mean" })).toEqual({ center: "mean" });
    expect(firstPresent([undefined, 3, "x"], ["x"])).toBe("x");
    // a table that spells its condition column another way still has its groups found, as the table spells it
    expect(firstPresent(["condition", "group"], ["Stack", "Condition", "Area"])).toBe("Condition");
    expect(firstPresent(["condition", "group"], ["condition", "Group"])).toBe("condition"); // an exact match first
    expect(firstPresent(["condition"], ["Stack"])).toBeNull();
  });

  it("knows a table's continuous measures and its ids, which no grouping or method offers", () => {
    const t = {
      columns: ["stack_index", "sample_id", "day", "area", "manual_count", "volume_fraction"],
      rows: [
        [0, "s1", 1, 2.5, 40, 0.1],
        [1, "s2", 1, 3.5, 17, 0.2],
        [2, "s3", 3, 4.25, 52, 0.3],
      ],
      truncated: false,
    };
    const ctx = tableContext(t, null);
    expect(ctx.ids).toEqual(["stack_index", "sample_id"]);
    // a text column naming every row apart is an id, unless it holds the groups (one sample per condition)
    const named = { columns: ["condition", "stack", "area"], rows: [["A", "a1", 1.5], ["B", "b1", 2.25], ["C", "c1", 3.75]], truncated: false };
    expect(tableContext(named, "condition").ids).toEqual(["stack"]);
    // a count of whole numbers is no id, however distinct its values
    expect(ctx.ids).not.toContain("manual_count");
    // a short table: a numeric column the dictionary does not know may still group (a dose of 0.5 % or 1.5 %);
    // one it knows as a measure never does
    expect(ctx.continuous).toEqual(["volume_fraction"]);
    const many = { ...t, rows: Array.from({ length: 13 }, (_, i) => [i, `s${i}`, 1 + (i % 3), 2.5 + i * 0.37, i * 3 + 1, i / 20]) };
    expect(tableContext(many, null).continuous).toEqual(["stack_index", "area", "manual_count", "volume_fraction"]);
  });

  it("offers an area once: by its calibrated twin, or by its pixel one in a run of uncalibrated files (r13 ood M4, r14 walk-4 G2)", () => {
    const areas: Table = {
      columns: ["condition", "mean_cluster_area_px", "mean_cluster_area_um2"],
      rows: [["A", 10, 10], ["A", 12, 12], ["B", 20, 20]],
      truncated: false,
    };
    const calibrated: Table = { ...areas, rows: [["A", 10, 2.5], ["A", 12, 3], ["B", 20, 5]] };
    expect(tableContext(calibrated, "condition").numeric).toEqual(["mean_cluster_area_um2"]);
    const alone = { ...areas, columns: ["condition", "mean_cluster_area_px", "other_um2"] };
    expect(tableContext(alone, "condition").numeric).toEqual(["mean_cluster_area_px", "other_um2"]);
    setPixelUnits(true);
    try {
      expect(tableContext(areas, "condition").numeric).toEqual(["mean_cluster_area_px"]);
      expect(tableContext(alone, "condition").numeric).toEqual(["mean_cluster_area_px", "other_um2"]);
    } finally {
      setPixelUnits(false);
    }
  });

  it("offers a table's columns, numeric columns and groups", () => {
    expect(tableContext(table, "group")).toMatchObject({ columns: table.columns, numeric: ["area", "count"], groups: ["B", "A"] });
    expect(tableContext(table, null).groups).toEqual([]);
    // a check of the image (signal-to-noise, crowding) is never offered as a measure to test
    const checked: Table = { ...table, columns: [...table.columns, "regime_snr"], rows: table.rows.map((r, i) => [...r, 10 + i]) };
    expect(tableContext(checked, "group").numeric).toEqual(["area", "count"]);
    // a column empty in every row (a note no stack needed, a counting method not used) is never offered as a measure
    const notes = { ...table, columns: [...table.columns, "channel_note"], rows: table.rows.map((r) => [...r, null]) };
    expect(tableContext(notes, "group").numeric).toEqual(["area", "count"]);
    // a measure the dictionary knows stays offered even with no value (it says why it has none)
    const lam = { ...table, columns: [...table.columns, "lambda_um"], rows: table.rows.map((r) => [...r, null]) };
    expect(tableContext(lam, "group").numeric).toEqual(["area", "count", "lambda_um"]);
    // a part of a fit the run may not have made (a fitted floor, the share with no surface) only when it was recorded
    const unfitted = { ...table, columns: [...table.columns, "lambda_offset", "surface_censored_fraction"], rows: table.rows.map((r) => [...r, null, null]) };
    expect(tableContext(unfitted, "group").numeric).toEqual(["area", "count"]);
    const fitted = { ...unfitted, rows: unfitted.rows.map((r, i) => [...r.slice(0, -2), i, 0.1]) };
    expect(tableContext(fitted, "group").numeric).toEqual(["area", "count", "lambda_offset", "surface_censored_fraction"]);
    // row filters keep text columns only (area and count are numbers; a true/false column would be left out too)
    expect(tableContext(table, "group").values).toEqual({ group: ["B", "A"], file: ["b1", "a1", "b2"], flag: ["yes", "no"] });
    expect(tableContext({ ...table, rows: [[...table.rows[0]!.slice(0, 4), "true"]] }, null).values).not.toHaveProperty("flag");
    expect(groupColumnOf(figure, { group: "file" }, table.columns)).toBe("file");
    expect(groupColumnOf(figure, { group: null }, table.columns)).toBe("group");
  });

  it("offers measures with values to test, and only columns that can name groups to group by", () => {
    // Regression (walk-5 P40, ood P40): a column with one value was a measure, and measures, notes and
    // per-sample reasons were offered as "Groups come from"
    const wide: Table = {
      columns: ["condition", "stack", "day", "area", "lone", "channel_note", "count_reason_live", "empty", "lambda_um", "n_slices"],
      rows: Array.from({ length: 14 }, (_, i) => [`C${i % 13}`, `s${i}`, 1 + (i % 3), 0.5 * i, i === 0 ? 1 : null, "no DAPI", "few", null, null, 30 + i]),
      truncated: false,
    };
    const ctx = tableContext(wide, "condition");
    // a measure needs two values to compare; a known measure stays and says why it has none
    expect(ctx.numeric).toEqual(["day", "area", "lambda_um", "n_slices"]);
    // groups: any text column of two or more values (13 conditions too), whole numbers of shared levels (a day);
    // never a measure, a note, a per-sample reason or an empty column
    // never a column naming every row apart (a stack each): one sample per group is no grouping (walk S10)
    expect(ctx.groupable).toEqual(["condition", "day"]);
    // nor the record of each sample's file and imaging, shared by several samples as it may be (r14 walk-4)
    const record = ["file", "shape", "voxel_size_um", "channel_used"];
    const imaged: Table = { ...wide, columns: [...wide.columns, ...record], rows: wide.rows.map((r, i) => [...r, `f${i % 2}.tif`, "(2, 64, 64)", "(1, 0.5, 0.5)", i % 2 ? "GFP" : "DAPI"]) };
    expect(tableContext(imaged, "condition").groupable).toEqual(["condition", "day"]);
    // nor a sample-or-extra-field column, nor a check of the stack or the fit offered as a measure (r14 walk-1 L-19)
    // nor how much of a depth window each stack covers (r15 paper N21), nor the fit's surface intensity (r15 walk-6 P40)
    const checks = ["role", "max_depth_um", "usable_depth_um", "usable_volume_mm3", "lambda_rmse", "window_covered_um_0_100um", "window_covered_um_full", "lambda_I0"];
    const run: Table = { ...wide, columns: [...wide.columns, ...checks], rows: wide.rows.map((r, i) => [...r, i % 3 ? "primary" : "aux", 300 + i, 200 + i, 0.1 * i, 5 + i, 100 - i, 400 + i, 4000 + i]) };
    const offered = tableContext(run, "condition");
    expect(offered.groupable).toEqual(["condition", "day"]);
    expect(offered.numeric).toEqual(["day", "area", "lambda_um", "n_slices"]);
  });

  it("offers whole numbers of many levels as the groups: a time course of days 0 to 20, three samples each (gen-gui 15)", () =>
    expect(tableContext({ columns: ["condition", "day", "area"], rows: Array.from({ length: 63 }, (_, i) => ["A", i % 21, 0.5 + i]), truncated: false }, "condition").groupable).toEqual(["condition", "day"]));
  it("never offers a count with no value, or a measured count as the groups", () => {
    // Regression (walk S10): live and dead cells offered when every stack was counted as a whole,
    // and a hand-made table's "Nuclei count" offered as "Groups come from"
    const counts: Table = {
      columns: ["Formulation", "Sample", "n_live", "n_dead", "viability", "Nuclei count"],
      rows: Array.from({ length: 12 }, (_, i) => [`F${i % 3}`, `S${i}`, null, null, 0.5 + i / 100, [3, 5, 7, 3, 9, 11, 5, 13, 2, 4, 6, 8][i]!]),
      truncated: false,
    };
    const ctx = tableContext(counts, "Formulation");
    expect(ctx.numeric).toEqual(["viability", "Nuclei count"]);
    expect(ctx.groupable).toEqual(["Formulation"]);
    // a whole number shared by several samples (a day, a batch) still groups them
    const days = { ...counts, rows: counts.rows.map((r, i) => [...r.slice(0, 5), 1 + (i % 4)]) };
    expect(tableContext(days, "Formulation").groupable).toEqual(["Formulation", "Nuclei count"]);
  });

  it("never starts a trend ticked on a measure with censored samples, and says so", () => {
    // Regression (corr M1.2, walk-5 L10): λ beyond the stack was preselected beside the warning that its trend is not reliable
    const depth: Table = {
      columns: ["group", "role", "auc_normalized_0_100um", "lambda_um", "lambda_censored"],
      rows: [
        ["4h", "primary", 1, 50, ""],
        ["72h", "primary", 2, null, "above"],
        ["72h", "aux", 3, null, "above"],
      ],
      truncated: false,
    };
    const asked = { analyses: ["trend"], metrics: ["auc_normalized_0_100um", "lambda_um"] };
    const start = trendGiven(depth, asked);
    expect(start.metrics).toEqual(["auc_normalized_0_100um"]);
    expect(untickedNote(asked, start)).toMatch(/^Penetration constant λ is not ticked: some samples lie beyond the depths sampled/);
    // every measure censored: kept (none ticked would test every column); Compare groups and other forms as given
    expect(trendGiven(depth, { ...asked, metrics: ["lambda_um"] }).metrics).toEqual(["lambda_um"]);
    expect(trendGiven(depth, { metrics: ["lambda_um"] })).toEqual({ metrics: ["lambda_um"] });
    expect(untickedNote(asked, asked)).toBeNull();
  });

  it("says why a full depth over stacks of different depths, or a copy of a measure, is not ticked", () => {
    // Regression (corr M2, paper M3, quant M12): the trend ticked the full depth the board calls not comparable
    const t: Table = {
      columns: ["group", "auc_normalized_full", "window_covered_um_full", "voxel_z_um", "n_objects", "n_components"],
      rows: [
        ["4h", 10, 475.2, 4.8, 3, 3],
        ["72h", 30, 499.2, 4.8, 5, 5],
      ],
      truncated: false,
    };
    const asked = { analyses: ["trend"], metrics: ["auc_normalized_full", "n_objects", "n_components"] };
    const start = trendGiven(t, asked);
    expect(start.metrics).toEqual(["n_objects"]);
    const note = untickedNote(asked, start, t)!;
    expect(note).toMatch(/^Normalised AUC, full depth is not ticked: the stacks reach different depths, so full-depth values do not compare between samples\./); // its window named (r13 corr L2)
    expect(note).toMatch(/is not ticked: its values are the same as another measure's in every sample/);
  });

  it("starts Compare groups without a full depth over stacks of different depths, and says which pairs it tests (r14 walk-6 N2)", () => {
    const t: Table = {
      columns: ["group", "auc_absolute_0_100um", "auc_absolute_full", "window_covered_um_full", "voxel_z_um"],
      rows: [
        ["4h", 1, 10, 475.2, 4.8],
        ["72h", 3, 30, 499.2, 4.8],
      ],
      truncated: false,
    };
    const asked = { group: "group", metrics: ["auc_absolute_0_100um", "auc_absolute_full"] };
    const start = trendGiven(t, asked, "stats");
    expect(start.metrics).toEqual(["auc_absolute_0_100um"]);
    expect(untickedNote(asked, start, t, "stats")).toBe(
      "Absolute AUC, full depth is not ticked: the stacks reach different depths, so full-depth values are compared only between conditions whose stacks reach one depth. Tick it to test those pairs.",
    );
    // the full depth alone (its card's Test): kept, and the dialog warns which pairs are tested
    const alone = { group: "group", metrics: ["auc_absolute_full"] };
    expect(trendGiven(t, alone, "stats").metrics).toEqual(["auc_absolute_full"]);
    expect(untickedNote(alone, alone, t, "stats")).toBe(
      "Absolute AUC, full depth: the stacks reach different depths, so full-depth values are compared only between conditions whose stacks reach one depth; the other pairs are listed as not tested.",
    );
    // another command, or stacks of one depth: as given, no note
    expect(trendGiven(t, asked, "power")).toEqual(asked);
    expect(untickedNote(alone, alone, t, "power")).toBeNull();
    const one: Table = { ...t, rows: [["4h", 1, 10, 480, 4.8], ["72h", 3, 30, 475.2, 4.8]] };
    expect(trendGiven(one, asked, "stats").metrics).toEqual(asked.metrics);
  });

  it("names a run's label by what it did", () => {
    expect(jobLabel(figure, "/d/t.csv", figure.variants[0]!)).toBe("Make a figure (Box plot): t.csv");
    expect(jobLabel({ id: "stats", title: "Compare groups" }, "/d/t.csv")).toBe("Compare groups: t.csv");
    expect(isCommandId("power") && !isCommandId("quant3d")).toBe(true);
    expect(isCommandId("agreement") && isCommandId("validate")).toBe(true);
  });

  it("starts a trend's order at the table's groups, in the order they first appear", () => {
    const stats: Command = { ...figure, id: "stats", variants: [], params: [param("group", "column"), param("order", "order")] };
    expect(orderStart(stats, ["B", "A"])).toEqual({ order: "B, A" });
    expect(orderStart(figure, ["B", "A"])).toEqual({});
    expect(initialValues(stats, null, table.columns, {}, ["B", "A"])).toEqual({ group: "group", order: "B, A" });
    expect(initialValues(stats, null, table.columns, { order: "A" }, ["B", "A"]).order).toBe("A");
  });

  it("starts a trend at the control, then the groups in their numbers' order, never the base gel last", () => {
    const series = ["Agar 0.5%", "Agar 1%", "Agar 1.5%", "Glass"];
    expect(trendOrder(series, null)).toEqual(["Glass", "Agar 0.5%", "Agar 1%", "Agar 1.5%"]);
    expect(trendOrder(["Agar 1.5%", "Glass", "Agar 1%", "Agar 0.5%"], null)).toEqual(["Glass", "Agar 0.5%", "Agar 1%", "Agar 1.5%"]);
    expect(trendOrder(["Day 14", "Day 2", "Day 7"], null)).toEqual(["Day 2", "Day 7", "Day 14"]);
    expect(trendOrder(["10 kDa", "2 kDa", "Blank"], "2 kDa")).toEqual(["2 kDa", "Blank", "10 kDa"]);
    expect(trendOrder(["B", "A"], null)).toEqual(["B", "A"]);
    const stats: Command = { ...figure, id: "stats", variants: [], params: [param("order", "order")] };
    expect(orderStart(stats, series, "Glass")).toEqual({ order: "Glass, Agar 0.5%, Agar 1%, Agar 1.5%" });
    // the dialog says why the group with no number starts the order, so the user can move it
    expect(baseFirstNote({ order: "Glass, Agar 0.5%, Agar 1%, Agar 1.5%" }, null)).toBe("“Glass” has no number in its name, so the order starts with it, as the base the numbered groups build on. Move it if it is not.");
    expect(baseFirstNote({ order: "Glass, Agar 0.5%, Agar 1%, Agar 1.5%" }, "Glass")).toBeNull();
    expect(baseFirstNote({ order: "Day 2, Day 7, Day 14" }, null)).toBeNull();
    expect(baseFirstNote({ order: "B, A" }, null)).toBeNull();
    expect(baseFirstNote({}, null)).toBeNull();
  });

  it("leaves extra fields out of every test unless the user takes the filter away", () => {
    const stats: Command = { ...figure, id: "stats", variants: [], params: [param("group", "column"), param("where", "filters", [])] };
    const withRoles: Table = { columns: ["group", "role", "area"], rows: [["A", "primary", 1], ["A", "aux", 2]], truncated: false };
    expect(rowFilterStart(stats, withRoles)).toEqual({ where: ["role=primary"] });
    expect(initialValues(stats, null, withRoles.columns, {}, [], rowFilterStart(stats, withRoles)).where).toEqual(["role=primary"]);
    // no extra field in the table, or a command without row filters: nothing to leave out
    expect(rowFilterStart(stats, { ...withRoles, rows: [["A", "primary", 1]] })).toEqual({});
    expect(rowFilterStart(figure, withRoles)).toEqual({});
    expect(rowFilterStart(stats, table)).toEqual({});
  });

  it("counts only the values the run accepted, as the board does: a side run on λ leaves rejected fits out", () => {
    const stats: Command = { ...figure, id: "stats", variants: [], params: [param("group", "column"), param("metrics", "metrics", []), param("where", "filters", [])] };
    const depth: Table = { columns: ["group", "role", "lambda_um", "lambda_fit_ok", "auc"], rows: [["A", "primary", 80, 1, 2], ["A", "aux", null, 0, 3]], truncated: false };
    expect(rowFilterStart(stats, depth, { metrics: ["lambda_um"] })).toEqual({ where: ["role=primary", "lambda_fit_ok=1"] });
    expect(rowFilterStart(stats, depth, { metrics: ["auc"] })).toEqual({ where: ["role=primary"] });
    // Agreement's two methods are its measures; a table without the validity column has nothing to filter by
    const agreement: Command = { ...stats, id: "agreement", params: [param("method_a", "column"), param("method_b", "column"), param("where", "filters", [])] };
    const primary = { ...depth, rows: [depth.rows[0]!] };
    expect(rowFilterStart(agreement, primary, { method_a: "auc", method_b: "lambda_um" })).toEqual({ where: ["lambda_fit_ok=1"] });
    expect(rowFilterStart(agreement, { ...primary, columns: ["group", "role", "lambda_um", "fit", "auc"] }, { method_a: "lambda_um" })).toEqual({});
    // choosing another measure moves the filter with it and keeps the user's own
    const before = { metrics: ["lambda_um"], where: ["role=primary", "lambda_fit_ok=1", "day=1"] };
    expect(followMeasures(stats, depth, before, { ...before, metrics: ["auc"] }).where).toEqual(["role=primary", "day=1"]);
    expect(followMeasures(stats, depth, { metrics: ["auc"], where: ["day=1"] }, { metrics: ["auc", "lambda_um"], where: ["day=1"] }).where).toEqual(["day=1", "lambda_fit_ok=1"]);
    expect(followMeasures(stats, depth, before, { ...before, group: "role" })).toEqual({ ...before, group: "role" });
    expect(followMeasures(figure, depth, before, { ...before, metrics: ["auc"] })).toEqual({ ...before, metrics: ["auc"] });
    // the dialog says what the filter leaves out, in the measure's own words
    expect(rejectedOut(before)).toEqual(["Rows where penetration constant λ has no accepted fit are left out, as in the run's own tests."]);
    expect(rejectedOut({ metrics: ["lambda_um"], where: [] })).toEqual([]);
  });

  it("filters a measure's rejected values for that measure alone when the command can, never the whole table", () => {
    const stats: Command = { ...figure, id: "stats", variants: [], params: [param("group", "column"), param("metrics", "metrics", []), param("where", "filters", []), param("measure_where", "measure_filters", [])] };
    const depth: Table = { columns: ["group", "role", "lambda_um", "lambda_fit_ok", "auc"], rows: [["A", "primary", 80, 1, 2], ["A", "aux", null, 0, 3]], truncated: false };
    expect(rowFilterStart(stats, depth, { metrics: ["lambda_um", "auc"] })).toEqual({ where: ["role=primary"], measure_where: ["lambda_um:lambda_fit_ok=1"] });
    expect(rowFilterStart(stats, depth, { metrics: ["auc"] })).toEqual({ where: ["role=primary"] });
    const before = { metrics: ["auc"], where: ["role=primary"], measure_where: [] };
    const after = followMeasures(stats, depth, before, { ...before, metrics: ["auc", "lambda_um"] });
    expect([after.where, after.measure_where]).toEqual([["role=primary"], ["lambda_um:lambda_fit_ok=1"]]);
    expect(followMeasures(stats, depth, after, { ...after, metrics: ["auc"] }).measure_where).toEqual([]);
    expect(rejectedOut(after)).toEqual(["Rows where penetration constant λ has no accepted fit are left out of its tests, as in the run's own; the other measures keep them."]);
  });

  it("names a score by what was scored, the run by its own name", () => {
    // the one name for scoring, the catalog's title, as the run's button and the palette say it
    const validate = { id: "validate" as const, title: "Score against ground truth" };
    expect(jobLabel(validate, "/work/jobs/1/output", null, {}, {}, "Nuclei watershed")).toBe("Score against ground truth: Nuclei watershed");
    expect(jobLabel(validate, "/d/labels/pred.tif")).toBe("Score against ground truth: pred.tif");
    // a trend of every measure is named by its series, as one of chosen measures is, never by the table's file
    const stats = { id: "stats" as const, title: "Compare conditions" };
    expect(jobLabel(stats, "/d/with_lumen.csv", null, { analyses: ["trend"], metrics: [], order: "A, B, C" })).toBe("Trend: every measure across A → C");
  });

  it("names a ranking of several methods by its reference and count, never by its first pair alone", () => {
    const agreement = { id: "agreement" as const, title: "Agreement of two methods" };
    const labels = { auto: "Auto count", manual: "Manual count", other: "Other count", third: "Third count" };
    expect(jobLabel(agreement, "/d/t.csv", null, { method_a: "auto", method_b: "manual" }, labels)).toBe("Agreement of two methods: Auto count and Manual count");
    expect(jobLabel(agreement, "/d/t.csv", null, { method_a: "auto", method_b: "manual", also: ["other", "third"] }, labels)).toBe("Methods ranked against Manual count (3 methods)");
    expect(jobLabel(agreement, "/d/t.csv", null, { method_a: "auto", method_b: "manual", also: [] }, labels)).toBe("Agreement of two methods: Auto count and Manual count");
  });

  it("names a side run by the table in words", () => {
    expect(jobLabel({ id: "stats", title: "Compare groups" }, "/d/run/domains_per_stack.csv", null, {}, {}, undefined, FILES)).toBe("Compare groups: Per stack");
  });

  it("names a side run after the question it asks", () => {
    const labels = { density_per_mm3: "Structures per mm³", a: "Auto count", b: "Manual count" };
    const trend = { analyses: ["trend"], metrics: ["density_per_mm3"], order: "Glass, Agar 0.5%, Agar 1.5%" };
    expect(jobLabel({ id: "stats", title: "Compare groups" }, "/d/run/domains_per_stack.csv", null, trend, labels)).toBe("Trend: Structures per mm³ across Glass → Agar 1.5%");
    const commaEnds = { ...trend, order: '"Gel, 10 % w／v", Day 3, "Gel, 20 %"' };
    expect(jobLabel({ id: "stats", title: "Compare groups" }, "/d/run/domains_per_stack.csv", null, commaEnds, labels)).toBe("Trend: Structures per mm³ across Gel, 10 % w／v → Gel, 20 %");
    expect(jobLabel({ id: "stats", title: "Compare groups" }, "/d/t.csv", null, { analyses: ["pairs"], metrics: ["density_per_mm3"] }, labels)).toBe("Compare groups: Structures per mm³");
    const stats = { id: "stats" as const, title: "Compare groups", summary: "Tests between groups." };
    expect(commandHeading(stats, { analyses: ["trend"] }).title).toBe(TOOLS.trend.name);
    // a finished trend run is called by the trend tool's one name wherever its kind is named, never "Compare groups"
    expect(sideRunKind("stats", { analyses: ["trend"] }, () => "Compare groups")).toBe(TOOLS.trend.name);
    expect(sideRunKind("stats", { analyses: ["pairs", "trend"] }, () => "Compare groups")).toBe("Compare groups");
    expect(sideRunKind("power", null, () => "Plan sample size")).toBe("Plan sample size");
    expect(commandHeading(stats, { analyses: ["pairs", "trend"] })).toEqual({ title: "Compare groups", summary: "Tests between groups." });
    const every = { analyses: ["trend"], metrics: ["density_per_mm3", "a", "b", "c"], order: "4 h, 12 h, 24 h, 72 h" };
    expect(jobLabel({ id: "stats", title: "Compare groups" }, "/d/run/auc_per_stack.csv", null, every, labels)).toBe("Trend: 4 measures across 4 h → 72 h");    expect(jobLabel({ id: "stats", title: "Compare groups" }, "/d/run/auc_per_stack.csv", null, { analyses: ["pairs"], metrics: ["a", "b"] }, labels, undefined, FILES)).toBe("Compare groups: Per stack");
    expect(jobLabel({ id: "agreement", title: "Agreement of two methods" }, "/d/t.csv", null, { method_a: "a", method_b: "b" }, labels)).toBe("Agreement of two methods: Auto count and Manual count");
    expect(jobLabel({ id: "agreement", title: "Agreement of two methods" }, "/d/t.csv", null, {}, labels)).toBe("Agreement of two methods: t.csv");
    expect(tableName("/d/run/domains_per_stack.csv", FILES)).toBe("the per stack table");
    expect(tableName("/d/counts.csv")).toBe("counts.csv");
    expect(leavesExtraOut({ where: ["role=primary"] }) && !leavesExtraOut({ where: [] })).toBe(true);
  });
});

describe("a trend's form", () => {
  it("never shows the Tests a trend dialog runs, and shows them to Compare groups", () => {
    // Regression (table-trend review): the trend dialog offered a Tests field beside the trend it was opened to run
    const params = [param("analyses", "text"), param("metrics", "text")];
    expect(formFields(params, { analyses: ["trend"] }).map((p) => p.name)).toEqual(["metrics"]);
    expect(formFields(params, { analyses: ["pairs", "trend"] }).map((p) => p.name)).toEqual(["analyses", "metrics"]);
  });
});

describe("figure columns", () => {
  const lollipop = { id: "lollipop", label: "Lollipop", help: "", takes: ["label", "value", "low"], defaults: { label: "label", value: "fold_change_median", low: "ci_low" }, required: ["label", "value"] };
  const fig: Command = { ...figure, params: [{ ...param("label", "column"), label: "Labels" }, { ...param("value", "column"), label: "Value" }, param("low", "column")], variants: [lollipop], column_defaults: { label: ["metric"] } };
  const pairwise = ["metric", "group_a", "group_b", "cliffs_delta"];

  it("prefills Labels with metric when the table has no label column", () => {
    expect(initialValues(fig, lollipop, pairwise).label).toBe("metric");
    expect(initialValues(fig, lollipop, ["label", "metric"]).label).toBe("label");
  });

  it("names the column a figure kind cannot draw without, before it runs", () => {
    const params = formParams(fig, lollipop);
    expect(missingColumns(params, { label: "metric", value: "cliffs_delta", low: null }, lollipop, pairwise)).toEqual([]);
    expect(missingColumns(params, { label: null, value: "cliffs_delta" }, lollipop, pairwise)).toEqual(["Choose labels: this table has no column “label”."]);
    expect(missingColumns(params, { label: "metric", value: "gone" }, lollipop, pairwise)).toEqual(["Choose value: this table has no column “gone”."]);
    expect(missingColumns(params, { label: "metric", value: null }, { ...lollipop, defaults: {} }, pairwise)).toEqual(["Choose value."]);
    expect(missingColumns(params, {}, null, pairwise)).toEqual([]);
  });

  it("holds a figure until it has a measure to plot, and names a measure the table lacks", () => {
    const strip = { id: "strip", label: "Strip", help: "", takes: ["group", "metric"], defaults: { group: "condition" }, required: ["group", "metric"] };
    const params = [param("group", "column"), { ...param("metric", "metrics", []), label: "Measures to plot" }];
    const columns = ["group", "area"];
    expect(missingColumns(params, { group: "group", metric: [] }, strip, columns)).toEqual(["Choose measures to plot."]);
    expect(missingColumns(params, { group: "group", metric: ["area", "gone"] }, strip, columns)).toEqual(["Choose measures to plot: this table has no column “gone”."]);
    expect(missingColumns(params, { group: "group", metric: ["area"] }, strip, columns)).toEqual([]);
  });
});

describe("a figure's colours from its run", () => {
  const paper = ["#111111", "#222222", "#333333", "#444444", "#555555", "#666666", "#777777"];
  const run = { order: ["Lab Gel", "Gel A", "Gel B"], control: "Lab Gel", chosen: {} };

  it("lists the table's groups in the run's order, each in its condition colour, the control in grey", () => {
    expect(runColorsStart(figure, ["Gel B", "Lab Gel", "Gel A"], run, paper)).toEqual({
      order: "Lab Gel, Gel A, Gel B",
      colors: "Lab Gel=#777777, Gel A=#111111, Gel B=#222222",
    });
    // a colour the user chose, the control's or another condition's, is kept
    expect(runColorsStart(figure, ["Gel A", "Lab Gel"], { ...run, chosen: { "Lab Gel": "#cc79a7", "Gel A": "#d55e00" } }, paper).colors).toBe("Lab Gel=#cc79a7, Gel A=#d55e00");
  });

  it("colours groups outside a run, or not the run's conditions, as the board would (never the library's own palette); none for other commands", () => {
    // Regression (M5): a figure started outside a run fell back on the library's palette
    expect(runColorsStart(figure, ["Gel A"], undefined, paper)).toEqual({ colors: "Gel A=#111111" });
    expect(runColorsStart(figure, ["s1", "s2"], run, paper)).toEqual({ colors: "s1=#111111, s2=#222222" });
    expect(runColorsStart(figure, [], run, paper)).toEqual({});
    expect(runColorsStart({ ...figure, id: "stats" }, ["Gel A"], run, paper)).toEqual({});
  });

  it("colours an ordered series along the paper ramp, as the board and the run's own figures do (the control in grey)", () => {
    const ramp = ["#000000", "#303030", "#606060", "#909090"];
    const course = { order: ["0 h", "4 h", "12 h", "24 h"], control: "0 h", chosen: {} };
    expect(runColorsStart(figure, ["24 h", "0 h", "4 h", "12 h"], course, paper, ramp).colors).toBe("0 h=#777777, 4 h=#000000, 12 h=#484848, 24 h=#909090");
    // a subset keeps each step's colour from the whole run
    expect(runColorsStart(figure, ["24 h"], course, paper, ramp).colors).toBe("24 h=#909090");
    // outside a run the groups alone form the series
    expect(runColorsStart(figure, ["1 day", "2 days", "3 days"], undefined, paper, ramp).colors).toBe("1 day=#000000, 2 days=#484848, 3 days=#909090");
  });

  it("colours a lollipop's labels, any other kind's groups", () => {
    const lollipop = { id: "lollipop", label: "", help: "", takes: ["label", "value", "colors"], defaults: { label: "metric" } };
    const strip = { ...lollipop, id: "strip", takes: ["group", "metric", "colors"] };
    const cmd = { ...figure, column_defaults: { group: ["group"], label: ["label"] } };
    expect(colourColumnOf(cmd, lollipop, {}, ["metric", "group"])).toBe("metric");
    expect(colourColumnOf(cmd, lollipop, { label: "name" }, ["metric", "group"])).toBe("name");
    expect(colourColumnOf(cmd, { ...lollipop, defaults: {} }, {}, ["label"])).toBe("label");
    expect(colourColumnOf(cmd, strip, {}, ["group"])).toBe("group");
    expect(colourColumnOf(cmd, null, {}, ["group"])).toBe("group");
  });
});

describe("join columns", () => {
  it("matches rows only on the columns both tables have, suggesting the sample's name", () => {
    const run = ["condition", "stack", "area", "count"];
    expect(sharedColumns(run, ["stack", "manual_count", "condition"])).toEqual(["condition", "stack"]);
    expect(joinKeys(["condition", "stack"])).toEqual(["stack"]);
    expect(joinKeys(["group", "sample"])).toEqual(["sample"]);
    expect(joinKeys(["day", "file"])).toEqual(["file"]);
    expect(joinKeys(["day"])).toEqual([]);
  });

  it("draws a figure of measures as the board does: primaries, the mean, shares in %, the measure's name on the axis", () => {
    const fig: Command = { ...figure, params: [...figure.params, param("where", "filters", [])] };
    const depth: Table = { columns: ["group", "role", "volume_fraction", "lambda_um", "lambda_fit_ok"], rows: [["A", "primary", 0.1, 80, 1], ["A", "aux", 0.2, null, 0]], truncated: false };
    expect(rowFilterStart(fig, depth, { metric: ["lambda_um"] })).toEqual({ where: ["role=primary", "lambda_fit_ok=1"] });
    expect(figureLook(fig, { metric: ["volume_fraction"] })).toEqual({ center: "mean", percent: true, ylabel: "Volume fraction (%)" });
    // Regression (walk S11, ud N11): the groups' axis is the group column's name in words, never a fixed "Condition"
    expect(groupAxis(fig, { group: "formulation", xlabel: "" }, { formulation: "Formulation" })).toMatchObject({ xlabel: "Formulation" });
    expect(groupAxis(fig, { group: "Gel type" }, {})).toMatchObject({ xlabel: "Gel type" });
    expect(groupAxis(fig, { group: "group", xlabel: "Dose (mM)" }, { group: "Condition" })).toMatchObject({ xlabel: "Dose (mM)" });
    expect(groupAxis({ id: "stats" }, { group: "group" }, { group: "Condition" })).toEqual({ group: "group" });
    // a table's own column names in words in the pickers and on the axis (ud N11: "formulation" raw)
    expect(shownLabels(["formulation", "gel_type", "pH", "group", "Ωmega"], { group: "Condition" })).toEqual({ formulation: "Formulation", gel_type: "Gel type", pH: "pH", group: "Condition", Ωmega: "Ωmega" });
    // the run's analysis names its measure as its board does
    expect(figureLook(fig, { metric: ["volume_fraction"] }, "domains")).toMatchObject({ ylabel: "Share of material volume (%)" });
    expect(followMeasures(fig, depth, { metric: [] }, { metric: ["volume_fraction"] }, "domains")).toMatchObject({ ylabel: "Share of material volume (%)" });
    expect(figureLook(fig, { metric: ["total_length_um"] })).toMatchObject({ percent: false, ylabel: "Network length (µm)" });
    expect(figureLook(fig, { metric: ["volume_fraction", "total_length_um"] })).toMatchObject({ percent: false, ylabel: "" });
    expect(figureLook(fig, { metric: [] })).toEqual({ center: "mean" });
    expect(figureLook({ ...fig, id: "stats" }, { metric: ["volume_fraction"] })).toEqual({});
    // choosing another measure moves the look and the validity filter with it
    const before = { metric: ["lambda_um"], where: ["role=primary", "lambda_fit_ok=1"] };
    expect(followMeasures(fig, depth, before, { ...before, metric: ["volume_fraction"] })).toMatchObject({ where: ["role=primary"], percent: true, ylabel: "Volume fraction (%)" });
  });
});

describe("an ordered series of conditions", () => {
  it("is a dose or time series: three or more conditions numbered apart, a base or control without a number first", () => {
    expect(orderedSeries(["24 h", "4 h", "72 h", "12 h"], null)).toEqual(["4 h", "12 h", "24 h", "72 h"]);
    expect(orderedSeries(["Agar 1%", "Glass", "Agar 0.5%", "Agar 1.5%"], null)).toEqual(["Glass", "Agar 0.5%", "Agar 1%", "Agar 1.5%"]);
    expect(orderedSeries(["Day 1", "Day 5"], null)).toBeNull(); // two: their comparison is the trend
    expect(orderedSeries(["Control", "Treated", "Other"], "Control")).toBeNull(); // no numbers
    expect(orderedSeries(["A 1", "B 1", "C 2"], null)).toBeNull(); // two share a number
    expect(orderedSeries(["Gel", "Base", "x 3"], null)).toBeNull(); // only one numbered
  });

  it("orders a folder series by the number that varies, past the numbers every name shares", () => {
    expect(orderedSeries(["Run024_c50", "Run024", "Run024_c75", "Run024_c25"], null)).toEqual(["Run024", "Run024_c25", "Run024_c50", "Run024_c75"]);
    expect(orderedSeries(["set c50", "set c00", "set c25", "set c75"], null)).toEqual(["set c00", "set c25", "set c50", "set c75"]);
    expect(seriesNumbers(["Day 1", "Day 12", "Day 2"])).toEqual([24, 288, 48]); // in hours
    expect(seriesNumbers(["A 7 %", "B 7 %"])).toEqual([7, 7]); // no number differs: the first
    expect(seriesNumbers(["A 7", "B 7"])).toEqual([null, null]); // an index after a word is a label
  });

  it("reads numbers with their units, so mixed units order by what they mean", () => {
    expect(orderedSeries(["3 days", "12 h", "1 day", "4 h"], null)).toEqual(["4 h", "12 h", "1 day", "3 days"]);
    expect(orderedSeries(["2 h", "30 min", "1 d", "1 wk"], null)).toEqual(["30 min", "2 h", "1 d", "1 wk"]);
    expect(orderedSeries(["37C", "-20C", "4C"], null)).toEqual(["-20C", "4C", "37C"]);
    expect(orderedSeries(["37 °C", "−5 °C", "4 °C"], null)).toEqual(["−5 °C", "4 °C", "37 °C"]);
    expect(orderedSeries(["10uM", "0nM", "1uM", "10nM"], null)).toEqual(["0nM", "10nM", "1uM", "10uM"]);
    expect(orderedSeries(["1 mM", "100 µM", "10 μM"], null)).toEqual(["10 μM", "100 µM", "1 mM"]);
    expect(orderedSeries(["1e-1 M", "1e-3 M", "1e-2 M"], null)).toEqual(["1e-3 M", "1e-2 M", "1e-1 M"]);
    expect(orderedSeries(["10% w/v", "0% w/v", "5% w/v"], null)).toEqual(["0% w/v", "5% w/v", "10% w/v"]);
    expect(orderedSeries(["t=48", "t=0", "t=24"], null)).toEqual(["t=0", "t=24", "t=48"]);
    expect(orderedSeries(["1,5 %", "0,5 %", "1 %"], null)).toEqual(["0,5 %", "1 %", "1,5 %"]); // decimal commas
    expect(orderedSeries(["Gel 14D", "Gel 1D", "Gel 7D"], null)).toEqual(["Gel 1D", "Gel 7D", "Gel 14D"]);
  });

  it("is no series when the numbers are labels, repeat, or measure different things", () => {
    expect(orderedSeries(["WT", "KO1", "KO2"], null)).toBeNull(); // clone numbers
    expect(orderedSeries(["line 1", "line 2", "line 3"], null)).toBeNull();
    expect(orderedSeries(["clone 3", "clone 1", "clone 2"], null)).toBeNull();
    expect(orderedSeries(["4 h", "10 nM", "1 %"], null)).toBeNull(); // no common unit
    expect(orderedSeries(["Gel A 1%", "Gel B 1%", "Gel C 1%"], null)).toBeNull();
    expect(orderedSeries(["Glass 1D", "Glass 7D", "Hollow 1D", "Hollow 7D"], null)).toBeNull();
    // the batch number is a label: the doses order the series
    expect(orderedSeries(["Batch 3 0.5%", "Batch 1 1%", "Batch 2 2%"], null)).toEqual(["Batch 3 0.5%", "Batch 1 1%", "Batch 2 2%"]);
    // a hyphen between numbers is no minus sign
    expect(seriesNumbers(["1-2", "1-5", "1-9"])).toEqual([2, 5, 9]);
  });
});

describe("groups a side run's filters leave empty", () => {
  // a saturated time course: 24 h and 72 h have no accepted λ fit, 4 h one rejected fit
  const lambda: Table = {
    columns: ["condition", "role", "lambda_um", "lambda_fit_ok"],
    rows: [
      ["4 h", "primary", 90, 1],
      ["4 h", "primary", 138, 0],
      ["12 h", "primary", 200, 1],
      ["24 h", "primary", 900, 0],
      ["24 h", "primary", null, 0],
      ["72 h", "primary", null, 0],
      ["72 h", "aux", 300, 1],
      ["Lab Gel", "primary", 50, 1],
    ],
    truncated: false,
  };
  const values = { group: "condition", metrics: ["lambda_um"], where: ["role=primary", "lambda_fit_ok=1"], analyses: ["trend"], order: "4 h, 12 h, 24 h, 72 h" };

  it("are the groups with no value left after the filters, never averaged from rejected rows", () => {
    expect(emptyGroups(lambda, values)).toEqual(["24 h", "72 h"]);
    expect(emptyGroups(lambda, { ...values, where: ["role!=aux"] })).toEqual(["72 h"]);
    expect(emptyGroups(lambda, { ...values, group: "missing" })).toEqual([]);
  });

  it("are dropped from the order sent", () => {
    expect(withoutGroups(values, ["24 h", "72 h"])).toEqual({ ...values, order: "4 h, 12 h" });
    expect(withoutGroups({ metrics: ["x"] }, ["24 h"])).toEqual({ metrics: ["x"] });
  });

  it("keep a name holding a comma or edge spaces whole in the order sent", () => {
    const odd = { order: '"Gel, 10 % w／v", "  leading spaces", Day 3' };
    expect(withoutGroups(odd, ["Day 3"])).toEqual({ order: '"Gel, 10 % w／v", "  leading spaces"' });
    expect(withoutGroups(odd, ["Gel, 10 % w／v"])).toEqual({ order: '"  leading spaces", Day 3' });
  });

  it("are said plainly, with the measure's reason, and a trend of fewer than three is not offered", () => {
    expect(emptyGroupsNote(["24 h", "72 h"], values, 2)).toEqual({
      note: "24 h and 72 h have no accepted fit of penetration constant λ and are left out of the trend.",
      problem: "A trend needs 3 or more groups with values; only 2 are left. Compare them on the board instead.",
    });
    expect(emptyGroupsNote(["72 h"], { ...values, analyses: ["kruskal"] }, 4)).toEqual({ note: "72 h has no accepted fit of penetration constant λ and is left out of the tests.", problem: null });
    expect(emptyGroupsNote([], values, 4)).toEqual({ note: null, problem: null });
  });
});

describe("listedMeasures", () => {
  const table = { columns: ["group", "viability_area", "channel_note", "n_live"], numeric: ["viability_area"], groups: ["A", "B"] };
  const params = [param("metrics", "metrics", [])];

  it("sends the measures the list offers when none is ticked, never every numeric column (r13 walk-3 R13-2)", () => {
    expect(listedMeasures(params, { metrics: [] }, table).metrics).toEqual(["viability_area"]);
  });

  it("keeps what is ticked, and a form with no Measures list as it is", () => {
    expect(listedMeasures(params, { metrics: ["viability_area"] }, table).metrics).toEqual(["viability_area"]);
    expect(listedMeasures([param("also", "metrics", [])], { also: [] }, table)).toEqual({ also: [] });
    expect(listedMeasures(params, { metrics: [] }, undefined)).toEqual({ metrics: [] });
  });
});
