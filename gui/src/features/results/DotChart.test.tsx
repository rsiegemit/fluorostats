import { render } from "@testing-library/react";
import { DotChart, noteLines } from "./DotChart";

describe("a dot chart's notes", () => {
  it("break after a comma onto at most three lines, the statistic at the end whole", () => {
    const note = "bias 0.012 (p = 0.27 against the Bonferroni level 0.0083), 95% CI −0.004 to 0.011";
    const lines = noteLines(note, 60);
    expect(lines.length).toBeLessThanOrEqual(3);
    expect(lines.at(-1)).toBe("95% CI −0.004 to 0.011");
  });
  it("read with a space between their lines, never \"0.004,95% CI\"", () => {
    const { container } = render(
      <DotChart
        ariaLabel="ranking"
        axis={{ title: "ρ", format: "number" }}
        rows={[{ key: "a", label: "Clustering", value: 0.5, note: "0.31 (p = 0.27 against the Bonferroni level), 95% CI −0.004 to 0.011" }]}
      />,
    );
    expect(container.querySelector("svg")?.textContent ?? "").not.toMatch(/,\S/);
  });
});
