import { render } from "@testing-library/react";
import { DotChart, textLines } from "./DotChart";

describe("a dot chart's words", () => {
  it("break a note after a comma onto as many as three lines, its statistic never cut", () => {
    const note = "bias 0.012 (p = 0.27 against the Bonferroni level 0.0083), 95% CI −0.004 to 0.011";
    const lines = textLines(note, 30, 3);
    expect(lines.length).toBeLessThanOrEqual(3);
    expect(lines.join(" ").replace(/\s+/g, " ")).toBe(note);
    for (const l of lines) expect(l.length).toBeLessThanOrEqual(30);
  });
  it("cut only what three lines cannot hold, and keep a short note whole", () => {
    expect(textLines("q = 0.012", 30, 3)).toEqual(["q = 0.012"]);
    const long = Array.from({ length: 30 }, (_, i) => `word${i}`).join(" ");
    const lines = textLines(long, 20, 2);
    expect(lines).toHaveLength(2);
    expect(lines[1]!.endsWith("…")).toBe(true);
  });
  it("draws a long row label whole on two lines, and its note's lines with the space between them", () => {
    const label = "Clustering at a scale (Ripley's L, 10 µm)";
    const { container } = render(
      <div style={{ width: 800 }}>
        <DotChart ariaLabel="ranking" axis={{ title: "ρ", format: "number" }} rows={[{ key: "a", label, value: 0.5, note: "0.31 (p = 0.27 against the Bonferroni level), 95% CI −0.004 to 0.011" }]} />
      </div>,
    );
    const text = container.querySelector("svg")?.textContent ?? "";
    expect(text.replace(/\s+/g, " ")).toContain(label);
    expect(text).not.toMatch(/,\S/);
  });
});
