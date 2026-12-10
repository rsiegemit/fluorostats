import type { Table } from "@/api/types";
import { fitRows, fitVerdict, hasSurfaceDetail, stackCurves } from "./depthModel";
import { DASHES } from "./summaryModel";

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
  const row = (lambda: number | null, r2: number | null, ok: boolean | null) => ({ group: "g", stack: "s", aux: false, lambda, r2, ok, surfaceOffset: null, censored: null });
  it("is read from the run's columns: a λ past the stack's depth, or an R² below the threshold", () => {
    expect(fitVerdict(row(82, 0.97, true), 0.85)).toBe("Yes");
    expect(fitVerdict(row(null, 1, false), 0.85)).toBe("No: too flat to fit within the stack (λ longer than its depth, or shorter than a step)");
    expect(fitVerdict(row(138, 0.815, false), 0.85)).toBe("No: R² 0.815 below 0.85 (λ 138 not used)");
    expect(fitVerdict(row(138, 0.815, false), null)).toBe("No: R² too low (λ 138 not used)");
    expect(fitVerdict(row(null, null, false), 0.85)).toBe("No: the fit did not converge");
    expect(fitVerdict(row(null, null, null), 0.85)).toBe("—");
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

  it("says nothing about acceptance or the surface when the table does not", () => {
    const bare: Table = { columns: ["group", "stack", "lambda_um"], rows: [["A", "a1", 50]], truncated: false };
    const rows = fitRows(bare);
    expect(rows[0]).toMatchObject({ ok: null, surfaceOffset: null, aux: false });
    expect(hasSurfaceDetail(rows)).toBe(false);
  });
});
