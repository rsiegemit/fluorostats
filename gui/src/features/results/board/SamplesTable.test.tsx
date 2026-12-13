import { render, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import type { MetricSpec, StripGroup } from "../summaryModel";
import { OneSampleTable } from "./SamplesTable";

const g = (name: string, value: number): StripGroup => ({ name, series: 0, points: [{ label: `${name} 1`, value, aux: false }], mean: value, n: 1, nPrimary: 1, nAux: 0, missing: 0 });
const pieces: MetricSpec = { column: "n_components", label: "Separate pieces", unit: "", format: "number", help: "" };
const euler: MetricSpec = { column: "euler_number", label: "Euler number", unit: "", format: "number", help: "" };

describe("each condition's one sample (paper supp 3)", () => {
  it("writes a count as the whole number it is, never 3.00", () => {
    const values: Record<string, number[]> = { n_components: [3, 1], euler_number: [-2, 0] };
    render(<OneSampleTable metrics={[pieces, euler]} groupsOf={(c) => [g("Shape A", values[c]![0]!), g("Shape B", values[c]![1]!)]} />);
    const row = screen.getByRole("row", { name: /Shape A/ });
    expect(within(row).getAllByRole("cell").map((c) => c.textContent)).toEqual(["Shape A 1", "3", "−2"]);
  });

  it("gives a fit's R² its two decimals in every row, 0.00 for a fit of no use, never −0.0000000536 beside 0.307 (r15 ood L7)", () => {
    const r2: MetricSpec = { column: "lambda_r_squared", label: "Fit quality (R²)", unit: "", format: "number", help: "", digits: 2 };
    const values = [0.307, -0.0000000536];
    render(<OneSampleTable metrics={[r2]} groupsOf={() => [g("Alpha", values[0]!), g("Beta", values[1]!)]} />);
    const cells = ["Alpha", "Beta"].map((name) => within(screen.getByRole("row", { name: new RegExp(name) })).getAllByRole("cell")[1]!.textContent);
    expect(cells).toEqual(["0.31", "0.00"]);
  });
});
