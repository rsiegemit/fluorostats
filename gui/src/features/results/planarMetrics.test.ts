import { describe, expect, it } from "vitest";
import type { Table } from "@/api/types";
import { chartableMetrics } from "./summaryModel";

const table = (nz: number[]): Table => ({
  truncated: false,
  columns: ["group", "stack", "n_z", "live_cov_frac", "live_frac_3d", "overestimate_mip", "viability_mip"],
  rows: nz.map((z, i) => ["Day 1", `s${i}`, z, 0.1 + i / 100, 0.1, 1, 0.5]),
});
const columns = (t: Table) => chartableMetrics("viability", t).map((m) => m.column);

describe("a Live/Dead board of single planes", () => {
  it("lists no readout that compares a 3D segmentation with its 2D shortcuts", () => {
    const shown = columns(table([1, 1, 1]));
    expect(shown).toContain("live_cov_frac");
    expect(shown).not.toContain("live_frac_3d");
    expect(shown).not.toContain("overestimate_mip");
    expect(shown).not.toContain("viability_mip");
  });

  it("lists them when any sample is a z-stack", () => {
    expect(columns(table([1, 12, 1]))).toEqual(expect.arrayContaining(["live_frac_3d", "overestimate_mip", "viability_mip"]));
  });
});
