import { render } from "@testing-library/react";
import type { MetricSpec, StripGroup } from "../summaryModel";
import { JournalDots } from "./JournalDots";

const metric = { column: "density_per_mm3", label: "Structures per mm³", unit: "", format: "number", help: "" } as MetricSpec;
const group = (name: string, series: number, values: number[]): StripGroup => ({
  name,
  series,
  points: values.map((value, i) => ({ label: `${name} ${i + 1}`, value, aux: false })) as StripGroup["points"],
  mean: values.reduce((a, b) => a + b, 0) / values.length,
  n: values.length,
  nPrimary: values.length,
  nAux: 0,
  missing: 0,
});
const groups = [group("GelMA", 0, [10, 12, 14]), group("ALMA 1%", 1, [400, 480, 520])];
const names = (c: HTMLElement) => [...c.querySelectorAll("text")].map((t) => t.textContent).filter((t) => t === "●GelMA" || t === "GelMA");

describe("the journal dot chart's condition names", () => {
  it("carry a colour dot on screen", () => {
    const { container } = render(<JournalDots metric={metric} groups={groups} control={null} height={300} width={400} />);
    expect(names(container)).toEqual(["●GelMA"]);
  });

  it("are plain on an exported figure, where the column's place says the condition", () => {
    const { container } = render(<JournalDots metric={metric} groups={groups} control={null} height={300} width={400} figure={{ axisTitle: "Structures per mm³", fontPx: 9 }} />);
    expect(names(container)).toEqual(["GelMA"]);
  });
});
