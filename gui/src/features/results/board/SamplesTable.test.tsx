import { render, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import type { MetricSpec, StripGroup } from "../summaryModel";
import { OneSampleTable } from "./SamplesTable";
import { panelId } from "./WidePanel";

const g = (name: string, value: number): StripGroup => ({ name, series: 0, points: [{ label: `${name} 1`, value, aux: false }], mean: value, n: 1, nPrimary: 1, nAux: 0, missing: 0 });
const pieces: MetricSpec = { column: "n_components", label: "Separate pieces", unit: "", format: "number", help: "" };
const euler: MetricSpec = { column: "euler_number", label: "Euler number", unit: "", format: "number", help: "" };
const share: MetricSpec = { column: "volume_fraction", label: "Volume fraction", unit: "", format: "percent", help: "" };

describe("each condition's one sample (paper supp 3)", () => {
  it("lists one row per measure and one column per condition, its sample named above its values; a count whole, never 3.00", () => {
    const values: Record<string, number[]> = { n_components: [3, 1], euler_number: [-2, 0] };
    render(<OneSampleTable metrics={[pieces, euler]} groupsOf={(c) => [g("Shape A", values[c]![0]!), g("Shape B", values[c]![1]!)]} />);
    expect(screen.getAllByRole("columnheader").map((c) => c.textContent)).toEqual(["Measure", "Shape A", "Shape B"]);
    expect(within(screen.getByRole("row", { name: /^Sample/ })).getAllByRole("cell").map((c) => c.textContent)).toEqual(["Shape A 1", "Shape B 1"]);
    expect(within(screen.getByRole("row", { name: /Separate pieces/ })).getAllByRole("cell").map((c) => c.textContent)).toEqual(["3", "1"]);
    expect(within(screen.getByRole("row", { name: /Euler number/ })).getAllByRole("cell").map((c) => c.textContent)).toEqual(["−2", "0"]);
  });

  it("gives a fit's R² its two decimals in every column, 0.00 for a fit of no use, never −0.0000000536 beside 0.307 (r15 ood L7)", () => {
    const r2: MetricSpec = { column: "lambda_r_squared", label: "Fit quality (R²)", unit: "", format: "number", help: "", digits: 2 };
    const values = [0.307, -0.0000000536];
    render(<OneSampleTable metrics={[r2]} groupsOf={() => [g("Alpha", values[0]!), g("Beta", values[1]!)]} />);
    expect(within(screen.getByRole("row", { name: /Fit quality/ })).getAllByRole("cell").map((c) => c.textContent)).toEqual(["0.31", "0.00"]);
  });

  it("is the whole result of one condition's one sample, each measure's row where the results list takes it (design r3 R3-5)", () => {
    const { container } = render(<OneSampleTable metrics={[share, pieces]} groupsOf={(c) => [g("HT29", c === share.column ? 0.115 : 1565)]} anchors />);
    expect(screen.getByRole("heading", { name: "The sample’s values" })).toBeInTheDocument();
    expect(screen.getByText(/One sample, so nothing can be tested: these/)).toBeInTheDocument();
    expect(within(screen.getByRole("row", { name: /Volume fraction/ })).getByRole("cell")).toHaveTextContent(/^11\.5\s%$/);
    expect(container.querySelector(`#${panelId(pieces.column)}`)).toHaveTextContent("1,565");
  });
});
