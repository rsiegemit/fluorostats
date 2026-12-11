import { describe, expect, it } from "vitest";
import { labelWidth, noteLines } from "./DotChart";

describe("noteLines", () => {
  it("keeps a short note on one line", () => {
    expect(noteLines("MAE 0.0165", 40)).toEqual(["MAE 0.0165"]);
  });

  it("wraps a long note after its commas and semicolons onto up to three lines, never cutting the statistic at its end", () => {
    const note = "MAE 0.0165, bias 0.00430 (95% CI −0.00350 to 0.0121): no bias detected, p = 0.27 (Bonferroni α 0.00830)";
    const lines = noteLines(note, 52);
    expect(lines.length).toBeLessThanOrEqual(3);
    expect(lines.every((l) => l.length <= 52)).toBe(true);
    expect(lines.join(" ").replace(/\s+/g, " ")).toBe(note);
    expect(lines.join(" ")).not.toContain("…");
  });

  it("cuts only what no third line can hold", () => {
    const lines = noteLines("a, b, ".repeat(40), 10);
    expect(lines).toHaveLength(3);
    expect(lines[2]!.endsWith("…")).toBe(true);
  });
});

describe("labelWidth", () => {
  it("gives a long row label up to 40% of a wide chart, not a fixed 220 px", () => {
    const long = "Clustering at a scale (Ripley's L, 20 µm)";
    expect(labelWidth([long], 1000)).toBeGreaterThan(220);
    expect(labelWidth([long], 1000)).toBeLessThanOrEqual(400);
    expect(labelWidth(["A"], 1000)).toBe(80);
    // a narrow chart keeps its plot: never more than 220 px there
    expect(labelWidth([long], 400)).toBe(220);
  });
});
