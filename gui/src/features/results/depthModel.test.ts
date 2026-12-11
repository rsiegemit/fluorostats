import type { Table } from "@/api/types";
import { depthDrops, firstSliceWarnings, fitRows, fitVerdict, fitVerdictHelp, hasSurfaceDetail, stackCurves } from "./depthModel";
import { DASHES } from "./summaryModel";

describe("a depth run measured from the first slice of stacks that start above the sample", () => {
  // raw profiles: "late" peaks at its 6th slice, twice its first; "flat" falls from its first; an extra field peaks late too
  const rise = [100, 110, 130, 160, 190, 220, 200, 180, 160, 140];
  const fall = [220, 200, 180, 160, 140, 120, 100, 90, 80, 70];
  const rows = (group: string, stack: string, role: string, raw: number[]) => raw.map((v, i) => [group, stack, role, i * 4.8, v]);
  const profiles: Table = {
    columns: ["group", "stack", "role", "depth_um", "raw_mean"],
    rows: [...rows("A", "late", "primary", rise), ...rows("A", "flat", "primary", fall), ...rows("B", "field", "aux", rise)],
    truncated: false,
  };

  it("names the primaries whose brightest slice lies well below the first", () => {
    const [w, ...more] = firstSliceWarnings("first_slice", profiles);
    expect(more).toEqual([]);
    expect(w!.summary).toBe("1 stack seems to start above the sample, measured from the first slice");
    expect(w!.detail).toMatch(/^late \(A\): its brightest slice lies well below the first/);
  });

  it("says nothing with the surface detected, or before the profiles are read", () => {
    expect(firstSliceWarnings("detect", profiles)).toEqual([]);
    expect(firstSliceWarnings("first_slice", null)).toEqual([]);
  });
});

describe("stackCurves", () => {
  const long: Table = {
    columns: ["group", "stack", "role", "depth_um", "raw_mean", "bg_subtracted", "normalized"],
    rows: [
      ["Treated", "t1", "primary", 4.8, 900, 800, 0.8],
      ["Treated", "t1", "primary", 0, 1100, 1000, 1],
      ["Control", "c1", "primary", 0, 1100, 1000, 1],
      ["Control", "c1", "primary", 4.8, 1000, 900, null],
      ["Control", "c1b", "aux", 0, 1100, 1000, 1],
    ],
    truncated: false,
  };

  it("draws one line per stack, sorted by depth, coloured and patterned by condition in manifest order", () => {
    const curves = stackCurves(long, "normalized", ["Control", "Treated"]);
    expect(curves.map((c) => [c.name, c.series, c.dash])).toEqual([
      ["t1 (Treated)", 1, DASHES[1]],
      ["c1 (Control)", 0, DASHES[0]],
      ["c1b (Control, extra field)", 0, DASHES[0]],
    ]);
    expect(curves[0]!.points).toEqual([
      { depth: 0, mean: 1, sem: null },
      { depth: 4.8, mean: 0.8, sem: null },
    ]);
  });

  it("skips missing values and reads the other measure", () => {
    expect(stackCurves(long, "normalized")[1]!.points).toHaveLength(1);
    expect(stackCurves(long, "bg_subtracted")[1]!.points.map((p) => p.mean)).toEqual([1000, 900]);
  });

  it("gives nothing when the measure is not in the table", () => {
    expect(stackCurves({ ...long, columns: long.columns.slice(0, 4) }, "normalized")).toEqual([]);
  });
});

describe("why a fit was not accepted", () => {
  const row = (lambda: number | null, r2: number | null, ok: boolean | null, lambdaOutOfRange = false) => ({ group: "g", stack: "s", aux: false, lambda, r2, ok, lambdaOutOfRange, surfaceOffset: null, censored: null });
  it("is read from the run's columns: a λ past the stack's depth, or an R² below the threshold", () => {
    expect(fitVerdict(row(82, 0.97, true), 0.85)).toBe("Yes");
    expect(fitVerdict(row(null, 1, false, true), 0.85)).toBe("No: λ outside the depths sampled");
    expect(fitVerdictHelp(row(null, 1, false, true))).toBe("λ is longer than the stack, or shorter than a step.");
    // M1: a table that says which side gets a verdict that says which
    // short enough for the table cell, never cut mid-word; the tooltip says it in full
    const above = { ...row(null, 0.98, false, true), lambdaBeyond: { side: "above" as const, bound: 92 } };
    expect(fitVerdict(above, 0.85)).toBe("No: λ > 92 µm (right-censored)");
    expect(fitVerdictHelp(above)).toMatch(/^λ is longer than the stack is deep: the signal falls too little/);
    expect(fitVerdict({ ...above, lambdaBeyond: { side: "above" as const, bound: null } }, 0.85)).toBe("No: λ > the stack (right-censored)");
    const below = { ...row(null, 0.9, false, true), lambdaBeyond: { side: "below" as const, bound: 2 } };
    expect(fitVerdict(below, 0.85)).toBe("No: λ < 2 µm (not resolved)");
    expect(fitVerdict({ ...below, lambdaBeyond: { side: "below" as const, bound: null } }, 0.85)).toBe("No: λ < a z-step (not resolved)");
    expect(fitVerdictHelp(below)).toBe("λ is shorter than one z-step, so the slices cannot resolve it.");
    expect(fitVerdictHelp(row(null, 0.815, false))).toBeUndefined();
    expect(fitVerdictHelp(row(82, 0.97, true))).toBeUndefined();
    expect(fitVerdict(row(null, 0.815, false), 0.85)).toBe("No: R² 0.815 below 0.85");
    expect(fitVerdict(row(null, 0.815, false), null)).toBe("No: R² too low");
    expect(fitVerdict(row(null, null, false), 0.85)).toBe("No: the fit did not converge");
    expect(fitVerdict(row(null, null, null), 0.85)).toBe("—");
    // a poor fit is rejected for its R², whatever λ it reached: never "λ outside the depths sampled", which
    // the Methods ("no stack's λ lay beyond the depths sampled") would contradict
    const poor = row(null, 0.151, false, true);
    expect(fitVerdict(poor, 0.85)).toBe("No: R² 0.151 below 0.85");
    expect(fitVerdictHelp(poor, 0.85)).toBeUndefined();
    expect(fitVerdict(poor, null)).toBe("No: λ outside the depths sampled"); // threshold unknown: the reason the table gives
  });
});

describe("fitRows", () => {
  const auc: Table = {
    columns: ["group", "stack", "role", "lambda_um", "lambda_r_squared", "lambda_fit_ok", "surface_offset_um", "surface_censored_fraction"],
    rows: [
      ["Treated", "t1", "primary", null, 0.6, 0, null, null],
      ["Control", "c1", "primary", 82.5, 0.97, 1, 3.2, 0.05],
    ],
    truncated: false,
  };

  it("reads each stack's fit, flags the ones not accepted, in condition order", () => {
    const rows = fitRows(auc, ["Control", "Treated"]);
    expect(rows.map((r) => [r.stack, r.lambda, r.r2, r.ok])).toEqual([
      ["c1", 82.5, 0.97, true],
      ["t1", null, 0.6, false],
    ]);
    expect(hasSurfaceDetail(rows)).toBe(true);
  });

  it("shows no λ for a fit not accepted, and says why it was not", () => {
    const rejected: Table = {
      columns: ["group", "stack", "lambda_um", "lambda_r_squared", "lambda_fit_ok"],
      rows: [
        ["A", "kept-r2", 96.2, 0.62, 0],
        ["A", "out-of-range", null, 0.91, 0],
        ["A", "no-fit", null, null, 0],
        ["A", "good", 81.9, 0.98, 1],
      ],
      truncated: false,
    };
    const rows = fitRows(rejected);
    // the CSV keeps an in-range λ whose R² is too low; it is never shown as if usable
    expect(rows.map((r) => r.lambda)).toEqual([null, null, null, 81.9]);
    expect(rows.map((r) => fitVerdict(r, 0.85))).toEqual([
      "No: R² 0.62 below 0.85",
      "No: λ outside the depths sampled",
      "No: the fit did not converge",
      "Yes",
    ]);
    expect(fitVerdict(rows[0]!, null)).toBe("No: R² too low");
    expect(fitVerdict({ ...rows[3]!, ok: null }, 0.85)).toBe("—");
  });

  it("says nothing about acceptance or the surface when the table does not", () => {
    const bare: Table = { columns: ["group", "stack", "lambda_um"], rows: [["A", "a1", 50]], truncated: false };
    const rows = fitRows(bare);
    expect(rows[0]).toMatchObject({ ok: null, surfaceOffset: null, aux: false });
    expect(hasSurfaceDetail(rows)).toBe(false);
  });
});

describe("where a condition's count drops with depth (r10 injection FA3)", () => {
  it("says the stacks left below the shallowest stack's last depth, and nothing when they all end together", () => {
    const curve = (name: string, series: number, end: number) => ({ name, series, n: 1, points: [{ depth: 0, mean: 1, sem: null }, { depth: end, mean: 0.5, sem: null }] });
    const curves = [curve("s1 (A)", 0, 139.2), curve("s2 (A)", 0, 475), curve("s3 (A)", 0, 470), curve("s4 (B)", 1, 300), curve("s5 (B)", 1, 300.5), curve("x (B, extra field)", 1, 50)];
    const drops = depthDrops(curves, ["A", "B"], [0, 1], "µm");
    expect(drops.get("A")).toBe("2 reach deeper than 139 µm");
    expect(drops.has("B")).toBe(false);
  });
});
