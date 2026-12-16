import { describe, expect, it } from "vitest";
import { render, screen } from "@testing-library/react";
import { createElement } from "react";
import type { Table } from "@/api/types";
import { forestLog, forestRows, heatmapGrid } from "./figurePreviewModel";
import { FigurePreview } from "./FigurePreview";

const boot: Table = {
  columns: ["label", "fold_change_median", "ci_low", "ci_high"],
  rows: [
    ["Area", 2.1, 1.4, 3.2],
    ["Count", 0.8, 0.5, 1.3],
    ["Size", null, 0.2, 0.9],
  ],
  truncated: false,
};
const forest = { label: "label", value: "fold_change_median", low: "ci_low", high: "ci_high" };

const strata: Table = {
  columns: ["metric", "stratum", "cliffs_delta", "sig_q05"],
  rows: [
    ["volume_fraction", "day 7", 0.9, true],
    ["volume_fraction", "day 14", -0.4, false],
    ["density_per_mm3", "day 7", 0.1, "False"],
    ["volume_fraction", "day 7", 0.2, false],
  ],
  truncated: false,
};
const heat = { rows: "metric", columns: "stratum", value: "cliffs_delta", sig: "sig_q05" };

describe("the forest plot's preview", () => {
  it("reads the command's rows: those with an estimate and both limits, lowest estimate first", () => {
    expect(forestRows(boot, forest)).toEqual([
      { label: "Count", center: 0.8, low: 0.5, high: 1.3 },
      { label: "Area", center: 2.1, low: 1.4, high: 3.2 },
    ]);
    expect(forestRows(boot, { ...forest, low: "missing" })).toBeNull();
  });

  it("draws on a log axis unless linear is on or a value is not above 0", () => {
    const rows = forestRows(boot, forest)!;
    expect(forestLog(forest, rows)).toBe(true);
    expect(forestLog({ ...forest, linear: true }, rows)).toBe(false);
    expect(forestLog(forest, [{ label: "x", center: 0.1, low: -0.2, high: 0.4 }])).toBe(false);
  });

  it("is drawn live, one bar per row, or says what is missing", () => {
    const { unmount } = render(createElement(FigurePreview, { kind: "forest", table: boot, values: forest }));
    expect(screen.getByRole("img", { name: /^Forest plot of fold_change_median: Count 0\.8 \(0\.5 to 1\.3\); Area/ })).toBeInTheDocument();
    unmount();
    render(createElement(FigurePreview, { kind: "forest", table: boot, values: { label: "label" } }));
    expect(screen.getByText(/^Choose the label, estimate and interval columns/)).toBeInTheDocument();
  });
});

describe("the heatmap's preview", () => {
  it("pivots to one cell per row and column, the first value of each, in the command's (code point) order, a star where significant", () => {
    expect(heatmapGrid(strata, heat)).toEqual({
      rows: ["density_per_mm3", "volume_fraction"],
      columns: ["day 14", "day 7"],
      cells: [
        [null, 0.1],
        [-0.4, 0.9],
      ],
      marked: [
        [false, false],
        [false, true],
      ],
    });
  });

  it("puts every row in one column when no column setting is given, and needs its rows and value", () => {
    expect(heatmapGrid(strata, { rows: "metric", value: "cliffs_delta" })!.columns).toEqual(["all"]);
    expect(heatmapGrid(strata, { rows: "metric" })).toBeNull();
  });

  it("is drawn live, each value written, a known measure by its name", () => {
    const { container } = render(createElement(FigurePreview, { kind: "heatmap", table: strata, values: heat }));
    expect(screen.getByRole("img", { name: "Heatmap of cliffs_delta by 2 rows and 2 columns" })).toBeInTheDocument();
    expect(screen.getByText("0.90*")).toBeInTheDocument();
    expect(screen.getByText("-0.40")).toBeInTheDocument();
    expect(container.textContent).toContain("Volume fraction");
  });
});
