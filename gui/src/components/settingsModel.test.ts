import { describe, expect, it } from "vitest";
import type { Param } from "@/api/types";
import { columnLabel, columnOptions, limitsOf, needsMet, openOf, settingProblem, settingProblems, shownParams, splitFilter, testUnfit, valuesToSend } from "./settingsModel";

describe("testUnfit (r13 walk-3 L-h)", () => {
  const oneFactor = { columns: ["group", "area"], numeric: ["area"], groups: ["A", "B"], groupable: ["group"] };
  it("greys the tests a one-factor, two-group table cannot run, with why", () => {
    expect(testUnfit("omnibus", oneFactor, "group")).toBe("needs 3 or more groups; this table has 2");
    expect(testUnfit("trend", oneFactor, "group")).toBe("needs 3 or more groups; this table has 2");
    expect(testUnfit("stratified", oneFactor, "group")).toBe("needs a second column that groups the samples; this table has none");
    expect(testUnfit("srh", oneFactor, "group")).toBe("needs a second column that groups the samples; this table has none");
    expect(testUnfit("pairs", oneFactor, "group")).toBeNull();
  });
  it("offers them when the table has the groups and columns they need, or before it is read", () => {
    const two = { ...oneFactor, groups: ["A", "B", "C"], groupable: ["group", "day"] };
    for (const test of ["omnibus", "trend", "stratified", "srh"]) expect(testUnfit(test, two, "group")).toBeNull();
    expect(testUnfit("srh", undefined, "group")).toBeNull();
  });
});

describe("the columns a column setting offers", () => {
  const table = {
    columns: ["condition", "stack_index", "day", "volume_fraction", "regime_snr", "manual_count", "px_um", "saturated"],
    numeric: ["stack_index", "day", "volume_fraction", "regime_snr", "manual_count", "px_um"],
    groups: [],
    values: { condition: ["A", "B"], saturated: ["True", "False"] },
    continuous: ["volume_fraction", "regime_snr", "manual_count", "px_um"],
    ids: ["stack_index"],
  };
  const p = (name: string, kind: "column" | "metric" | "metrics") => ({ name, kind }) as unknown as Param;

  it("offers Agreement's methods only measures of the sample: no image check (signal-to-noise), id or record of the run", () => {
    expect(columnOptions(p("method_a", "metric"), table)).toEqual(["day", "volume_fraction", "manual_count"]);
    expect(columnOptions(p("also", "metrics"), table)).toEqual(["day", "volume_fraction", "manual_count"]);
  });

  it("offers a grouping only columns that can group: never a continuous measure, an id or a yes/no flag", () => {
    expect(columnOptions(p("by", "column"), table)).toEqual(["condition", "day"]);
    expect(columnOptions(p("group", "column"), table)).toEqual(["condition", "day"]);
  });

  it("offers a grouping the table's own grouping columns when it names them (tableContext's groupable), strata too", () => {
    const named = { ...table, groupable: ["condition", "day", "batch"], columns: [...table.columns, "batch"] };
    for (const name of ["group", "by", "factor"]) expect(columnOptions(p(name, "column"), named)).toEqual(["condition", "day", "batch"]);
    expect(columnOptions({ name: "strata", kind: "columns" } as unknown as Param, named)).toEqual(["condition", "day", "batch"]);
    expect(columnOptions({ name: "strata", kind: "columns" } as unknown as Param, table)).toEqual(["condition", "day"]);
  });

  it("never offers the group column itself as a stratum or second factor (r14 walk-3 L-h)", () => {
    const named = { ...table, groupable: ["condition", "day", "batch"], columns: [...table.columns, "batch"] };
    expect(columnOptions({ name: "strata", kind: "columns" } as unknown as Param, named, { group: "condition" })).toEqual(["day", "batch"]);
    expect(columnOptions(p("factor", "column"), table, { group: "condition" })).toEqual(["day"]);
    expect(columnOptions(p("group", "column"), table, { group: "condition" })).toEqual(["condition", "day"]);
  });

  it("leaves the two methods already chosen out of Also rank", () => {
    expect(columnOptions(p("also", "metrics"), table, { method_a: "day", method_b: "manual_count" })).toEqual(["volume_fraction"]);
    expect(columnOptions(p("method_a", "metric"), table, { method_a: "day", method_b: "manual_count" })).toEqual(["day", "volume_fraction", "manual_count"]);
  });

  it("keeps every measure for a figure or a test, and every column for a figure's value or bound", () => {
    expect(columnOptions(p("metrics", "metrics"), table)).toEqual(["stack_index", "day", "volume_fraction", "regime_snr", "manual_count"]);
    expect(columnOptions(p("value", "column"), table)).toEqual(["condition", "stack_index", "day", "volume_fraction", "regime_snr", "manual_count", "saturated"]);
  });
});

const param = (name: string, needs: string | null = null): Param => ({
  name,
  label: name,
  help: "",
  kind: "text",
  default: null,
  min: null,
  max: null,
  step: null,
  unit: null,
  choices: null,
  choice_labels: null,
  advanced: false,
  invert: false,
  needs,
});

describe("needsMet", () => {
  it("holds without a need, for a list holding the value, and for a value equal to it", () => {
    expect(needsMet(param("a"), {})).toBe(true);
    expect(needsMet(param("strata", "analyses=stratified"), { analyses: ["pairs", "stratified"] })).toBe(true);
    expect(needsMet(param("strata", "analyses=stratified"), { analyses: ["pairs"] })).toBe(false);
    expect(needsMet(param("threshold", "overlay=true"), { overlay: true })).toBe(true);
    expect(needsMet(param("threshold", "overlay=true"), { overlay: false })).toBe(false);
  });
});

describe("valuesToSend", () => {
  it("sends the set values of the settings shown, leaving unset ones to the command", () => {
    const params = [param("group"), param("metrics"), param("strata", "analyses=stratified"), param("analyses"), param("seed")];
    const values = { group: null, metrics: [], strata: ["day"], analyses: ["pairs"], seed: 0 };
    expect(shownParams(params, values).map((p) => p.name)).toEqual(["group", "metrics", "analyses", "seed"]);
    expect(valuesToSend(params, values)).toEqual({ analyses: ["pairs"], seed: 0 });
    expect(valuesToSend(params, { ...values, analyses: ["stratified"], group: "" })).toEqual({ strata: ["day"], analyses: ["stratified"], seed: 0 });
  });
});

describe("limitsOf", () => {
  it("takes the command's own limits, not the slider's range, and the range only when none are stated", () => {
    const slider = { min: 0, max: 30 };
    expect(limitsOf({ ...slider, lowest: 0, highest: null })).toEqual([0, null]);
    expect(limitsOf({ ...slider, lowest: null, highest: 1 })).toEqual([null, 1]);
    expect(limitsOf(slider)).toEqual([0, 30]);
  });
});

describe("splitFilter", () => {
  it("reads a row filter as its column and value, at the first =", () => {
    expect(splitFilter("role=primary")).toEqual({ column: "role", value: "primary" });
    expect(splitFilter("note=a=b")).toEqual({ column: "note", value: "a=b" });
    expect(splitFilter("role")).toEqual({ column: "role", value: "" });
  });
});

describe("openOf", () => {
  it("reads the open ends, closed when the catalog does not say", () => {
    expect(openOf({ lowest_open: true })).toEqual([true, false]);
    expect(openOf({ highest_open: true, lowest_open: false })).toEqual([false, true]);
    expect(openOf({})).toEqual([false, false]);
  });
});

describe("settingProblem", () => {
  const workers = { ...param("workers"), label: "Stacks at once" };
  const grid = { ...param("tile_grid"), label: "Tiles for coverage uniformity" };

  it("leaves the stacks at once to its choice: it is never typed", () => {
    for (const v of ["auto", "1", "0", "", null]) expect(settingProblem(workers, v)).toBeNull();
  });

  it("takes two whole numbers of 1 or more for the tiles, as the command does", () => {
    for (const ok of ["5,5", "4, 6", "", null]) expect(settingProblem(grid, ok)).toBeNull();
    for (const bad of ["5", "5,0", "a,b", "5,5,5", "5;5"]) expect(settingProblem(grid, bad)).toBe("Tiles for coverage uniformity: give rows and columns as two whole numbers of 1 or more, e.g. 5 and 5.");
  });

  it("checks only the free-text settings shown, and lists their problems", () => {
    expect(settingProblem(param("title"), "anything")).toBeNull();
    const hidden = { ...grid, needs: "uniformity=true" };
    expect(settingProblems([grid, hidden], { tile_grid: "5", uniformity: false })).toEqual(["Tiles for coverage uniformity: give rows and columns as two whole numbers of 1 or more, e.g. 5 and 5."]);
    expect(settingProblems([workers, hidden], { workers: "0", tile_grid: "x", uniformity: false })).toEqual([]);
  });
});

describe("required settings", () => {
  const strata = { ...param("strata", "analyses=stratified"), label: "Compare within each", kind: "columns" as const, required: true };
  const reference = { ...param("reference"), label: "Compare against", kind: "group" as const, needed_above_groups: 2 };
  const truth = { ...param("truth"), label: "Ground truth", kind: "file" as const, required: true };

  it("holds Run until a required setting that is shown is set, and says which in words", () => {
    expect(settingProblems([strata], { analyses: ["stratified"], strata: [] })).toEqual(["Choose “Compare within each” before running."]);
    expect(settingProblems([strata], { analyses: ["stratified"], strata: ["day"] })).toEqual([]);
    expect(settingProblems([strata], { analyses: ["pairs"] })).toEqual([]);
    expect(settingProblems([truth], {})).toEqual(["Choose “Ground truth” before running."]);
  });

  it("asks for a reference group only when the table has more groups than it can do without", () => {
    expect(settingProblems([reference], { reference: "" }, { groups: 3 })).toEqual(["Choose “Compare against”: with 3 groups, name the one each other group is compared with."]);
    expect(settingProblems([reference], { reference: "" }, { groups: 2 })).toEqual([]);
    expect(settingProblems([reference], { reference: "A" }, { groups: 3 })).toEqual([]);
  });
});

describe("column names", () => {
  it("reads a column as the table context names it, else as it is", () => {
    const table = { columns: ["group", "n"], numeric: ["n"], groups: [], columnLabels: { group: "Condition" } };
    expect(columnLabel(table, "group")).toBe("Condition");
    expect(columnLabel(table, "n")).toBe("n");
    expect(columnLabel(undefined, "n")).toBe("n");
  });
});
