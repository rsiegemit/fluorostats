import { describe, expect, it } from "vitest";
import type { Run, Table } from "@/api/types";
import { tableContext } from "@/features/commands/commandModel";
import { plainWarning, uniqueWarnings } from "@/features/analyze/labels";
import { uniqueTitle } from "@/lib/runName";
import { metricInfo } from "@/lib/metrics";
import { blankUse } from "./board/runFacts";
import { formatCell, numeratorFirst, orientTable, typeColumns } from "./tableModel";
import { projectionNote } from "./viabilityModel";

const table = (columns: string[], rows: Table["rows"]): Table => ({ columns, rows, truncated: false });

describe("a table of tests reads as the board reads it", () => {
  const contrasts = table(
    ["metric", "group_a", "group_b", "n_a", "n_b", "U", "cliffs_delta", "median_a", "median_b"],
    [
      ["live_cov_frac", "Day 1", "Day 5", 7, 6, 0, -1, 0.06, 0.35],
      ["viability_area", "Day 5", "Day 1", 6, 7, 40, 0.9, 0.88, 0.5],
    ],
  );

  it("puts the control second, swapping the pair's columns and the sign of δ; U is the smaller of the two", () => {
    const { table: out, swapped } = orientTable(contrasts, ["Day 1", "Day 5"], "Day 1");
    expect(swapped).toBe(1);
    expect(out.rows).toEqual([
      ["live_cov_frac", "Day 5", "Day 1", 6, 7, 0, 1, 0.35, 0.06],
      ["viability_area", "Day 5", "Day 1", 6, 7, 2, 0.9, 0.88, 0.5],
    ]);
  });

  it("reads the quant tables' condition_a/b and leaves any other table as it is", () => {
    const quant = table(["metric", "condition_a", "condition_b", "n_a", "n_b", "cliffs_delta"], [["volume_fraction", "Day 1", "Day 5", 7, 6, -1]]);
    expect(orientTable(quant, ["Day 1", "Day 5"], null).table.rows[0]).toEqual(["volume_fraction", "Day 5", "Day 1", 6, 7, 1]);
    const perStack = table(["group", "stack"], [["Day 1", "a"]]);
    expect(orientTable(perStack, [], null)).toEqual({ table: perStack, swapped: 0 });
  });

  it("reads a fold-change table as its fold divides, numerator first, never swapped (r11 paper 9)", () => {
    // median(b) ÷ median(a): 3 ÷ 1 = 2.25 sat beside "First condition 1, Second condition 3"
    const fold = table(["metric", "group_a", "group_b", "n_a", "n_b", "fold_change_median"], [["sprouts", "1", "3", 4, 4, 2.25]]);
    expect(orientTable(fold, ["1", "3"], "1")).toEqual({ table: fold, swapped: 0 });
    expect(numeratorFirst(typeColumns(fold)).map((c) => [c.name, c.label])).toEqual([
      ["metric", undefined],
      ["group_b", "Numerator"],
      ["group_a", "Denominator"],
      ["n_b", "n (numerator)"],
      ["n_a", "n (denominator)"],
      ["fold_change_median", undefined],
    ]);
    expect(numeratorFirst(typeColumns(contrasts)).map((c) => c.name)).toEqual(contrasts.columns);
  });

  it("groups a count from 10,000 up, as every other number", () => {
    expect([formatCell(7403, { type: "number", integer: true }), formatCell(45818, { type: "number", integer: true })]).toEqual(["7403", "45,818"]);
  });
});

describe("the two projected viabilities", () => {
  it("says why the headline and the projected 3D masks differ, with each condition's two means", () => {
    const t = table(
      ["group", "viability_area", "viability_mip"],
      [
        ["Day 5", 0.88, 0.9],
        ["Day 1", 0.5, 0.7],
        ["Day 1", 0.506, 0.712],
      ],
    );
    expect(projectionNote(t, ["Day 1", "Day 5"])).toBe(
      "Viability (by area) segments the maximum projection itself; “3D masks projected” segments the stack in 3D and then flattens the masks, so the two differ: Day 1 50.3 % against 70.6 %, Day 5 88.0 % against 90.0 %.",
    );
    expect(projectionNote(table(["group", "viability_area"], [["Day 1", 0.5]]))).toBe("");
    expect(projectionNote(table(["group", "viability_area", "viability_mip"], [["Day 1", null, 0.5]]))).toBe("");
  });
});

describe("words for what the library says", () => {
  it("names a Live/Dead channel taken by position in the app's words, and keeps any other warning", () => {
    const raw = "no channel name identifies the dead channel among ['DAPI', 'Alexa Fluor 647']; using channel 1 by position. Set dead_channel in the manifest if that is wrong.";
    expect(plainWarning(raw)).toBe(
      "No channel name shows a dead dye (DAPI, Alexa Fluor 647), so the dead channel was taken by position: channel 2, named “Alexa Fluor 647”. It may be the wrong stain: choose the dead channel in the settings if it is.",
    );
    expect(plainWarning("no channel name identifies the live channel among ['A']; using channel 3 by position")).toMatch(/taken by position: channel 4\./);
    // any names, a quote inside one, or none at all
    expect(plainWarning(`no channel name identifies the live channel among ["Hoechst's", 'カルセイン']; using channel 1 by position`)).toMatch(
      /^No channel name shows a live dye \(Hoechst's, カルセイン\), so the live channel was taken by position: channel 2, named “カルセイン”\./,
    );
    expect(plainWarning("no channel name identifies the dead channel among ['', '']; using channel 1 by position")).toMatch(
      /^The stack names no channels, so the dead channel was taken by position: channel 2\./,
    );
    expect(plainWarning("Stack s: AUC window 0–100 µm reaches past the stack's 53 µm; only 53 µm of it is covered (see window_covered_um).")).toBe(
      "Stack s: AUC window 0–100 µm reaches past the stack's 53 µm; only 53 µm of it is covered, and the run records how much of each window every stack covers.",
    );
    expect(uniqueWarnings([raw], [raw, "other"])).toHaveLength(2);
  });
});

describe("one name, one measure", () => {
  it("gives a repeated run name the next free number", () => {
    expect(uniqueTitle("Live Dead — live/dead", [])).toBe("Live Dead — live/dead");
    expect(uniqueTitle("Live Dead — live/dead", ["Live Dead — live/dead", "Live Dead — live/dead 2"])).toBe("Live Dead — live/dead 3");
  });

  it("never offers a note as a measure, even a column of notes no stack needed", () => {
    const t = table(["group", "viability_area", "channel_note"], [["Day 1", 0.5, null], ["Day 5", 0.8, null]]);
    // the column reads as missing numbers, but no number is in it: never offered as a measure; the dictionary says it is a note
    expect(tableContext(t, "group").numeric).toEqual(["viability_area"]);
    expect(metricInfo("channel_note").bookkeeping).toBe(true);
  });

  it("says whether a run subtracted a blank from all, some or none of its conditions", () => {
    const config = (groups: object[]) => ({ manifest: { groups } }) as unknown as Run["config"];
    expect(blankUse(config([{ name: "a" }, { name: "b", background: [] }]))).toBe("none");
    expect(blankUse(config([{ name: "a", background: "/b.tif" }, { name: "b" }]))).toBe("some");
    expect(blankUse(config([{ name: "a", background: ["/b.tif"] }]))).toBe("all");
  });
});
