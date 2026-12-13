import { render, screen, within } from "@testing-library/react";
import type { Table } from "@/api/types";
import { PlainTable } from "./CommandTables";

describe("a command's results table", () => {
  it("gives a long table's statistic cells their row's measure's scale, precision and unit, as Tables does", () => {
    const long: Table = {
      columns: ["group", "metric", "mean", "p"],
      rows: [
        ["Day 1", "volume_fraction", 0.5031, 0.00004],
        ["Day 1", "n_components", 8385.4, 0.0012],
      ],
      truncated: false,
    };
    render(<PlainTable table={long} caption="Per object" tool="quant3d" />);
    // named for a screen reader's list of tables (r13 a11y L10)
    const cells = within(screen.getByRole("table", { name: "Per object" })).getAllByRole("cell").map((c) => c.textContent);
    expect(cells).toContain("50.3 %");
    expect(cells).toContain("8,385");
    expect(cells).toContain("4.0×10⁻⁵");
    expect(cells).toContain("0.0012");
  });
});
