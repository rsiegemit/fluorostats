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

describe("a dot chart in the board's notation (r14 walk-6 N4)", () => {
  it("writes its ticks as the board does, \"100 k\", never \"100,000\"", () => {
    const { container } = render(
      <DotChart
        ariaLabel="means"
        axis={{ title: "AUC", format: "number", numbers: { div: 1e3, suffix: "k", decimals: -1 } }}
        rows={[
          { key: "a", label: "1. A", value: 120_000 },
          { key: "b", label: "2. B", value: 480_000 },
        ]}
      />,
    );
    const ticks = [...container.querySelectorAll("text")].map((t) => t.textContent ?? "");
    expect(ticks).toContain("200 k");
    expect(ticks.join(" ")).not.toMatch(/\d{3},\d{3}/);
  });
});
