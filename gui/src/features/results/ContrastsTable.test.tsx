import { render, screen, within } from "@testing-library/react";
import type { Table } from "@/api/types";
import { ContrastsTable } from "./ContrastsTable";
import { parseContrasts } from "./summaryModel";

// contrasts.csv of a viability run with three conditions: every pair, BH across the metric × pair grid.
const contrasts: Table = {
  columns: ["metric", "window", "group_a", "group_b", "n_a", "n_b", "p", "q", "cliffs_delta", "test", "correction", "reason"],
  rows: [
    ["viability_area", "", "Day 1", "Day 3", 4, 4, 0.03, 0.09, 0.75, "Mann-Whitney U, two-sided", "BH-FDR", ""],
    ["viability_area", "", "Day 1", "Day 7", 4, 4, 0.03, 0.09, 1, "Mann-Whitney U, two-sided", "BH-FDR", ""],
    ["viability_area", "", "Day 3", "Day 7", 4, 3, 0.4, 0.6, 0.25, "Mann-Whitney U, two-sided", "BH-FDR", ""],
    ["live_cov_frac", "", "Day 3", "Day 7", 4, 1, null, null, null, "Mann-Whitney U, two-sided", "BH-FDR", "n<2"],
  ],
  truncated: false,
};

describe("ContrastsTable with more than two conditions", () => {
  it("names the pair of every row and says every pair was tested", () => {
    const tests = parseContrasts(contrasts);
    expect(tests.map((t) => `${t.a}|${t.b}`)).toEqual(["Day 1|Day 3", "Day 1|Day 7", "Day 3|Day 7", "Day 3|Day 7"]);
    render(<ContrastsTable tests={tests} metrics={[]} />);
    const table = screen.getByRole("table");
    expect(within(table).getByRole("columnheader", { name: "Conditions" })).toBeInTheDocument();
    const viability = within(table)
      .getAllByRole("row")
      .filter((r) => within(r).queryByRole("rowheader", { name: "Viability (by area)" }));
    expect(viability.map((r) => within(r).getAllByRole("cell")[0]!.textContent)).toEqual(["Day 1 vs Day 3", "Day 1 vs Day 7", "Day 3 vs Day 7"]);
    expect(screen.getByText("Every pair of conditions, one row per measure and pair, Mann-Whitney U, two-sided.")).toBeInTheDocument();
    expect(screen.getByText(/several measures and pairs were tested at once \(BH-FDR\)/)).toBeInTheDocument();
    expect(screen.getByText("not tested: a condition has fewer than two samples with a value")).toBeInTheDocument();
  });
});

describe("the smallest-p limit", () => {
  const small = (test: string): Table => ({
    columns: ["metric", "group_a", "group_b", "n_a", "n_b", "p", "q", "cliffs_delta", "test"],
    rows: [["viability_area", "Day 1", "Day 5", 2, 2, 0.0004, 0.0004, 1, test]],
    truncated: false,
  });

  it("belongs to the rank test, which has it: never under a Welch t-test's own p", () => {
    const { unmount } = render(<ContrastsTable tests={parseContrasts(small("Mann-Whitney U, two-sided"))} metrics={[]} />);
    expect(screen.getByText(/smallest p this test can give is 0.33/)).toBeInTheDocument();
    unmount();
    render(<ContrastsTable tests={parseContrasts(small("Welch t-test, two-sided (parametric, requested)"))} metrics={[]} />);
    expect(screen.queryByText(/smallest p this test can give/)).not.toBeInTheDocument();
  });
});
